-- Leitura sempre como o chamador. Nenhum acesso administrativo da aplicação.
create index bi_tire_period on tire_movements(tire,life,at,id);
create index bi_tread on tire_inspections(tire,life,(coalesce(observed_at,at)) desc,id desc);
create index bi_km on odometer_readings(vehicle,at,km);
create index bi_cost on maintenance_orders(tenant,branch,finished);
create index bi_fuel_time on fuel_logs(vehicle,observed,id);

-- Somente fronteiras de tanque cheio. Qualquer registro duvidoso quebra a cadeia.
create view bi_fuel with (security_invoker=true) as
with ordered as (
 select id,vehicle,observed,km,full_tank,ml,cents,supplier,state,
 count(*) over(partition by vehicle,observed) duplicate_time,
 lag(km) over w prior_km
 from fuel_logs window w as (partition by vehicle order by observed,id)
), grouped as (
 select *,state in ('aprovado','conciliado') and duplicate_time=1 valid,
 count(*) filter(where full_tank or state not in ('aprovado','conciliado') or duplicate_time>1)
 over(partition by vehicle order by observed,id rows between unbounded preceding and 1 preceding) cycle
 from ordered
), spans as (
 select *,sum(ml::bigint) over w volume,sum(cents::bigint) over w amount,
 bool_and(valid and km>=prior_km) over w clean
 from grouped window w as (partition by vehicle,cycle)
), bounds as (
 select *,lag(case when valid and full_tank then km end) over w baseline,
 lag(observed) over w first_at
 from spans where full_tank or not valid window w as (partition by vehicle order by observed,id)
), intervals as (
 select id,vehicle,observed,first_at,km-baseline distance,volume,amount
 from bounds where clean and full_tank and km>baseline
)
select *,sum(distance) over w past_km,sum(volume) over w past_ml,count(*) over w samples
from intervals window w as (partition by vehicle order by observed rows between 5 preceding and 1 preceding);

-- A rotação entre posições de rodagem não encerra o período de montagem.
create view bi_segments with (security_invoker=true) as
with boundaries as (
 select tire,life,vehicle,at,id,km_run,odometer_km,from_position,
 count(*) over(partition by tire,life,at) ties,
 lag(type) over w prior_type,
 lag(vehicle) over w prev_vehicle, lag(odometer_km) over w prev_km,
 lag(to_position) over w origin, lag(at) over w first_at
 from tire_movements where type in ('montagem','retirada') or (type='rodizio' and (from_position in ('E1','E2'))<>(to_position in ('E1','E2')))
 window w as (partition by tire,life order by at,id)
)
select *,coalesce(ties=1 and prior_type in ('montagem','rodizio') and vehicle=prev_vehicle and origin not in ('E1','E2') and from_position not in ('E1','E2')
 and odometer_km-prev_km=km_run and first_at<at,false) proven from boundaries where km_run>0;

create view bi_lives with (security_invoker=true) as
with costs as (
 select m.tire,m.life,sum(m.cost_cents) filter(where d.decision='aprovado') approved,
 bool_or((m.cost_cents>0 and (m.submitted_at is null or d.id is null))
 or (m.type='retirada' and m.km_run is null)
 or (m.type='rodizio' and (m.from_position in ('E1','E2'))<>(m.to_position in ('E1','E2')) and m.km_run is null)) pending,
 bool_or(m.type in ('cadastro','retorno_recapagem') and m.cost_cents>0 and d.decision='aprovado') initial_cost,
 max(d.at) decided
 from tire_movements m left join tire_cost_decisions d on d.movement=m.id group by m.tire,m.life
), usage as (
 select tire,life,sum(km_run) distance,bool_and(proven) verified from bi_segments group by tire,life
)
select l.tire,l.life,l.km,l.started_at,l.ended_at,l.retreader,c.approved,c.decided,
 coalesce(l.cost_cents=0 and l.km>0 and l.km=u.distance and u.verified and c.initial_cost and not c.pending
 and l.ended_at is not null,false) eligible
from tire_lives l left join costs c using(tire,life) left join usage u using(tire,life);

-- Maiores restos com desempate pelo UUID. Conservar exatamente os centavos por vida.
create view bi_allocation with (security_invoker=true) as
with shares as (
 select s.id,s.vehicle,s.at,s.first_at,s.km_run,s.tire,s.life,l.approved,l.ended_at,
 div(s.km_run::numeric*l.approved,l.km) base,mod(s.km_run::numeric*l.approved,l.km) remainder
 from bi_segments s join bi_lives l using(tire,life) where l.eligible
)
select *,base+case when row_number() over(partition by tire,life order by remainder desc,id)
 <= approved-sum(base) over(partition by tire,life) then 1 else 0 end allocated from shares;
grant select on bi_lives,bi_segments,bi_allocation,bi_fuel to syswork_runtime;

create table bi_rules(
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 actor uuid not null default current_setting('app.actor')::uuid,
 config jsonb not null,primary key(tenant,branch,actor),
 foreign key(tenant,branch,actor) references memberships(tenant,branch,actor)
);
create table bi_inbox(
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 actor uuid not null default current_setting('app.actor')::uuid,
 id uuid primary key default gen_random_uuid(), code text not null, resource text not null,
 title text not null,route text not null,priority integer not null, created timestamptz not null default clock_timestamp(),
 seen timestamptz, resolved timestamptz,
 foreign key(tenant,branch,actor) references memberships(tenant,branch,actor)
);
create unique index bi_active on bi_inbox(tenant,branch,actor,code,resource) where resolved is null;
create index bi_history on bi_inbox(tenant,branch,actor,created desc,id desc);
do $$ declare t text;begin
 foreach t in array array['bi_rules','bi_inbox'] loop
 execute format('alter table %I enable row level security',t);
 execute format('alter table %I force row level security',t);
 execute format('create policy personal on %I using (actor=nullif(current_setting(''app.actor'',true),'''')::uuid and op_role(tenant,branch) in (''admin'',''gestor_frota''))',t);
 end loop;
end $$;
grant select,insert,update(config) on bi_rules to syswork_runtime;
grant select,insert,update(seen,resolved,title,priority,route) on bi_inbox to syswork_runtime;
