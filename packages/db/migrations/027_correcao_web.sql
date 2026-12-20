-- O lançamento original e os dois eventos de conferência permanecem imutáveis.
alter table odometer_readings add unique(tenant,branch,id);
create table fleet_adjustments(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 actor uuid not null default current_setting('app.actor')::uuid,
 reading uuid, decision uuid,
 target uuid generated always as (coalesce(reading,decision)) stored,
 unique(id,target),
 original int not null, proposed int not null check(proposed<>original),
 reason text not null check(length(trim(reason)) between 8 and 300),
 impact jsonb not null,
 at timestamptz not null default clock_timestamp(),
 check(num_nonnulls(reading,decision)=1),
 check(case when reading is null then proposed between 1 and 100000000 else proposed between 0 and 10000000 end),
 unique(tenant,branch,id),
 foreign key(tenant,branch,actor) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,reading) references odometer_readings(tenant,branch,id),
 foreign key(tenant,branch,decision) references tire_cost_decisions(tenant,branch,id)
);
create index on fleet_adjustments(tenant,branch,decision);
create index on fleet_adjustments(tenant,branch,reading);
create table fleet_adjustment_reviews(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 actor uuid not null default current_setting('app.actor')::uuid,
 adjustment uuid not null unique,
 target uuid not null,
 foreign key(adjustment,target) references fleet_adjustments(id,target),
 accepted boolean not null,
 reason text not null check(length(trim(reason)) between 8 and 300),
 at timestamptz not null default clock_timestamp(),
 foreign key(tenant,branch,actor) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,adjustment) references fleet_adjustments(tenant,branch,id)
);
create unique index adjustment_once on fleet_adjustment_reviews(target) where accepted;
alter table fleet_adjustments enable row level security;
alter table fleet_adjustments force row level security;
alter table fleet_adjustment_reviews enable row level security;
alter table fleet_adjustment_reviews force row level security;
create policy scoped on fleet_adjustments for select using(fleet_branch(tenant,branch));
create policy scoped on fleet_adjustment_reviews for select using(fleet_branch(tenant,branch));
create policy propose on fleet_adjustments for insert with check(
 fleet_branch(tenant,branch) and actor=current_setting('app.actor')::uuid
 and op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
create policy review on fleet_adjustment_reviews for insert with check(
 fleet_branch(tenant,branch) and actor=current_setting('app.actor')::uuid
 and exists(select from fleet_adjustments a where a.id=adjustment
 and a.actor<>fleet_adjustment_reviews.actor
 and op_role(a.tenant,a.branch)::text=case when a.reading is null then 'financeiro' else 'gestor_frota' end));
grant select,insert on fleet_adjustments,fleet_adjustment_reviews to syswork_runtime;

create view fleet_adjusted with (security_invoker=true) as
 select a.* from fleet_adjustments a join fleet_adjustment_reviews r on r.adjustment=a.id and r.accepted;
create view effective_readings with (security_invoker=true) as
 select o.id,o.tenant,o.branch,o.vehicle,coalesce(a.proposed,o.km) km,o.source,o.actor,o.at,o.observed_at
 from odometer_readings o left join fleet_adjusted a on a.reading=o.id;
grant select on fleet_adjusted,effective_readings to syswork_runtime;

-- Uma compensação pertence à decisão vigente. Estornar essa decisão também
-- desativa a compensação, sem transferi-la para uma aprovação futura.
create or replace view tire_cost_current with (security_invoker=true) as
 select d.id,d.tenant,d.branch,d.movement,d.decision,d.note,d.actor,d.at,a.proposed adjusted
 from tire_cost_decisions d left join fleet_adjusted a on a.decision=d.id
 where not exists (select 1 from tire_cost_reversals r where r.decision=d.id);
create or replace view fleet_life_totals with (security_invoker=true) as
 select l.*,s.approved,s.unknown or l.cost_cents<>0 as unverified
 from tire_lives l cross join lateral (
   select coalesce(sum(coalesce(d.adjusted,m.cost_cents)) filter(where d.decision='aprovado'),0)::int approved,
     coalesce(bool_or(m.submitted_at is null),false) as unknown
   from tire_movements m left join tire_cost_current d on d.movement=m.id
   where m.tire=l.tire and m.life=l.life and m.cost_cents>0
 ) s;
create or replace view bi_lives with (security_invoker=true) as
with costs as (
 select m.tire,m.life,sum(coalesce(d.adjusted,m.cost_cents)) filter(where d.decision='aprovado') approved,
 bool_or((m.cost_cents>0 and (m.submitted_at is null or d.id is null))
 or (m.type='retirada' and m.km_run is null)
 or (m.type='rodizio' and (m.from_position in ('E1','E2'))<>(m.to_position in ('E1','E2')) and m.km_run is null)) pending,
 bool_or(m.type in ('cadastro','retorno_recapagem') and m.cost_cents>0 and d.decision='aprovado') initial_cost,
 max(d.at) decided
 from tire_movements m left join tire_cost_current d on d.movement=m.id group by m.tire,m.life
), usage as (
 select tire,life,sum(km_run) distance,bool_and(proven) verified from bi_segments group by tire,life
)
select l.tire,l.life,l.km,l.started_at,l.ended_at,l.retreader,c.approved,c.decided,
 coalesce(l.cost_cents=0 and l.km>0 and l.km=u.distance and u.verified and c.initial_cost and not c.pending
 and l.ended_at is not null,false) eligible
from tire_lives l left join costs c using(tire,life) left join usage u using(tire,life);
