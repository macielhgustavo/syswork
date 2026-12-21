-- Competência de caixa dos eventos de pneus: a virada local fecha o mês.
-- Materializar a competência evita reclassificar o passado após mudança de fuso.
create function fleet_month(org uuid,unit_id uuid,instant timestamptz) returns text
language sql stable set search_path from current as $$
 select to_char(instant at time zone coalesce(p.timezone,o.timezone),'YYYY-MM')
 from organizations o left join policies p on p.tenant=o.id and p.branch=unit_id where o.id=org
$$;
revoke all on function fleet_month(uuid,uuid,timestamptz) from public;
grant execute on function fleet_month(uuid,uuid,timestamptz) to syswork_runtime;

do $$ declare tbl text; begin
 foreach tbl in array array['tire_cost_decisions','tire_cost_reversals','fleet_adjustment_reviews'] loop
   execute format('alter table %I add column period text',tbl);
   execute format('update %I set period=fleet_month(tenant,branch,at)',tbl);
   execute format('alter table %I alter column period set not null',tbl);
   execute format('create index on %I(tenant,branch,period)',tbl);
 end loop;
end $$;

create function stamp_fleet_period() returns trigger language plpgsql set search_path from current as $$
declare origin text;
begin
 -- O runtime não escolhe o instante de lançamento nem a competência.
 if current_user='syswork_runtime' then new.at:=clock_timestamp(); end if;
 new.period:=fleet_month(new.tenant,new.branch,new.at);
 if tg_table_name='tire_cost_reversals' then
   select period into origin from tire_cost_decisions where id=new.decision;
   if origin is distinct from new.period then
     raise exception 'Competência encerrada. Use compensação.' using errcode='23514';
   end if;
 elsif tg_table_name='fleet_adjustment_reviews' then
   if new.accepted and current_user='syswork_runtime' and not exists(
     select from fleet_adjustments p where p.id=new.adjustment and p.impact->>'period'=new.period
     and (p.reading is null or exists(select from odometer_readings o where o.id=p.reading
       and fleet_month(o.tenant,o.branch,o.at)=new.period
       and fleet_month(o.tenant,o.branch,coalesce(o.observed_at,o.at))=new.period))
   ) then
     raise exception 'Competência da prévia encerrada.' using errcode='23514';
   end if;
 end if;
 return new;
end $$;
revoke all on function stamp_fleet_period() from public;
create trigger stamp_period before insert on tire_cost_decisions for each row execute function stamp_fleet_period();
create trigger stamp_period before insert on tire_cost_reversals for each row execute function stamp_fleet_period();
create trigger stamp_period before insert on fleet_adjustment_reviews for each row execute function stamp_fleet_period();

-- Nunca filtrar por decisão vigente aqui: o estorno é um lançamento de sinal oposto.
create view fleet_postings with (security_invoker=true) as
 select d.id,d.tenant,d.branch,d.period,d.at,d.id decision,d.movement,'aprovacao' kind,m.cost_cents cents
 from tire_cost_decisions d join tire_movements m on m.id=d.movement where d.decision='aprovado'
 union all
 select r.id,r.tenant,r.branch,r.period,r.at,d.id,d.movement,'compensacao',p.proposed-p.original
 from fleet_adjustment_reviews r join fleet_adjustments p on p.id=r.adjustment
 join tire_cost_decisions d on d.id=p.decision where r.accepted and d.decision='aprovado'
 union all
 select x.id,x.tenant,x.branch,x.period,x.at,d.id,x.movement,'estorno',-coalesce(a.proposed,m.cost_cents)
 from tire_cost_reversals x join tire_cost_decisions d on d.id=x.decision
 join tire_movements m on m.id=x.movement left join fleet_adjusted a on a.decision=d.id
 where d.decision='aprovado';
grant select on fleet_postings to syswork_runtime;

-- Bases imutáveis para reproduzir o CPK por vida. Sem inferir km históricos
-- que não foram capturados antes desta versão.
create table fleet_cpk_history(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null,branch uuid not null,tire uuid not null,life int not null,
 at timestamptz not null, actor uuid not null references accounts,
 event uuid not null,kind text not null,km_before int not null,km_after int not null,
 cost_before int not null,cost_after int not null,
 unique(tire,life,event),
 -- Uma leitura já detém o veículo. Não tomar KEY SHARE na carcaça,
 -- que pode estar bloqueada por um rodízio aguardando o mesmo veículo.
 foreign key(tenant,branch) references branches(tenant,id),
 foreign key(tenant,tire,life) references tire_lives(tenant,tire,life)
);
alter table fleet_cpk_history enable row level security;
alter table fleet_cpk_history force row level security;
create policy history_read on fleet_cpk_history for select using(fleet_branch(tenant,branch)
 and op_role(tenant,branch) in ('gestor_frota','admin','financeiro'));
create index on fleet_cpk_history(tenant,branch,tire,at desc);
grant select on fleet_cpk_history to syswork_runtime;

create function record_fleet_cpk() returns trigger
language plpgsql security definer set search_path from current as $$
declare movement_id uuid; delta int; label text; p fleet_adjustments;
begin
 if tg_table_name='fleet_adjustment_reviews' then
   if not new.accepted then return new; end if;
   select * into p from fleet_adjustments where id=new.adjustment;
   insert into fleet_cpk_history(tenant,branch,tire,life,at,actor,event,kind,km_before,km_after,cost_before,cost_after)
   select new.tenant,new.branch,(e->>'tire')::uuid,(e->>'life')::int,new.at,new.actor,new.id,
     case when p.reading is null then 'compensacao' else 'correcao_km' end,
     (e->>'distance')::int,(e->>'nextKm')::int,(e->>'cost')::int,(e->>'nextCost')::int
   from jsonb_array_elements(p.impact->'effects') e
   join tires t on t.id=(e->>'tire')::uuid and t.tenant=new.tenant and t.branch=new.branch;
   return new;
 elsif tg_table_name='odometer_readings' then
   insert into fleet_cpk_history(tenant,branch,tire,life,at,actor,event,kind,km_before,km_after,cost_before,cost_after)
   select new.tenant,new.branch,t.id,t.life,new.at,new.actor,new.id,'leitura',
     l.km+prev.km-t.mounted_km,l.km+new.km-t.mounted_km,l.approved,l.approved
   from tires t join fleet_life_totals l on l.tire=t.id and l.life=t.life
   cross join lateral (select km from effective_readings where vehicle=new.vehicle and id<>new.id
     order by at desc,id desc limit 1) prev
   where t.vehicle=new.vehicle and t.position not in ('E1','E2') and not l.unverified
     and t.branch=new.branch and t.tenant=new.tenant
     and prev.km<>new.km and prev.km>=t.mounted_km and new.km>=t.mounted_km;
   return new;
 end if;
 movement_id:=new.movement;
 if tg_table_name='tire_cost_decisions' then
   if new.decision<>'aprovado' then return new; end if;
   label:='aprovacao';
   select cost_cents into delta from tire_movements where id=movement_id;
 else
   label:='estorno';
   select -coalesce(a.proposed,m.cost_cents) into delta from tire_cost_decisions d
   join tire_movements m on m.id=d.movement left join fleet_adjusted a on a.decision=d.id
   where d.id=new.decision and d.decision='aprovado';
 end if;
 if delta is null then return new; end if;
 insert into fleet_cpk_history(tenant,branch,tire,life,at,actor,event,kind,km_before,km_after,cost_before,cost_after)
 select new.tenant,new.branch,t.id,l.life,new.at,new.actor,new.id,label,k.distance,k.distance,l.approved-delta,l.approved
 from tire_movements m join tires t on t.id=m.tire
 join fleet_life_totals l on l.tire=t.id and l.life=m.life left join vehicles v on v.id=t.vehicle
 cross join lateral (select l.km+case when l.life=t.life and t.position not in ('E1','E2')
   then v.odometer_km-t.mounted_km else 0 end distance) k
 where m.id=movement_id and not l.unverified;
 return new;
end $$;
revoke all on function record_fleet_cpk() from public;
create trigger cpk_event after insert on tire_cost_decisions for each row execute function record_fleet_cpk();
create trigger cpk_event after insert on tire_cost_reversals for each row execute function record_fleet_cpk();
create trigger cpk_event after insert on fleet_adjustment_reviews for each row execute function record_fleet_cpk();
create trigger cpk_event after insert on odometer_readings for each row execute function record_fleet_cpk();
