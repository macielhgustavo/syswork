-- Decisões continuam imutáveis. O estorno é uma linha compensatória com motivo
-- que devolve o custo à pendência e permite nova decisão sem apagar o histórico.
alter table tire_cost_decisions
 add unique(tenant,branch,id),
 drop constraint tire_cost_decisions_movement_key;

create table tire_cost_reversals(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 movement uuid not null,
 decision uuid not null unique,
 reason text not null check(length(trim(reason)) between 5 and 300),
 actor uuid not null references accounts,
 at timestamptz not null default clock_timestamp(),
 foreign key(tenant,branch,decision) references tire_cost_decisions(tenant,branch,id),
 foreign key(tenant,branch,movement) references tire_movements(tenant,branch,id)
);
alter table tire_cost_reversals enable row level security;
alter table tire_cost_reversals force row level security;
create policy reversal_read on tire_cost_reversals for select using (fleet_branch(tenant,branch));
create policy reversal_write on tire_cost_reversals for insert with check (
 fleet_branch(tenant,branch)
 and tire_cost_reversals.actor=nullif(current_setting('app.actor',true),'')::uuid
 and exists (select 1 from memberships m where m.actor=tire_cost_reversals.actor
    and m.tenant=tire_cost_reversals.tenant and m.branch=tire_cost_reversals.branch
    and m.active and m.role in ('gestor_frota','financeiro'))
 and exists (select 1 from tire_cost_decisions d where d.id=tire_cost_reversals.decision
    and d.tenant=tire_cost_reversals.tenant and d.branch=tire_cost_reversals.branch
    and d.movement=tire_cost_reversals.movement)
 and exists (select 1 from tire_movements x where x.id=tire_cost_reversals.movement
    and (x.actor<>tire_cost_reversals.actor or not exists (
      select 1 from memberships o where o.tenant=x.tenant and o.branch=x.branch
        and o.active and o.role in ('gestor_frota','financeiro') and o.actor<>x.actor)))
);
create index on tire_cost_reversals(tenant,branch,movement);
grant select,insert on tire_cost_reversals to syswork_runtime;

-- Impede duas decisões ativas no mesmo movimento. A função roda como o chamador
-- e, portanto, respeita a RLS da filial.
create function tire_cost_decision_single_active() returns trigger
language plpgsql set search_path from current as $$
begin
 if exists (
  select 1 from tire_cost_decisions d
  where d.movement=new.movement
    and not exists (select 1 from tire_cost_reversals r where r.decision=d.id)
 ) then
  raise exception 'Este custo já tem uma decisão ativa.'
   using errcode='23505', constraint='tire_cost_decision_active';
 end if;
 return new;
end $$;
revoke all on function tire_cost_decision_single_active() from public;
grant execute on function tire_cost_decision_single_active() to syswork_runtime;
create trigger tire_cost_decision_single_active before insert on tire_cost_decisions
 for each row execute function tire_cost_decision_single_active();

create view tire_cost_current with (security_invoker=true) as
 select d.id,d.tenant,d.branch,d.movement,d.decision,d.note,d.actor,d.at
 from tire_cost_decisions d
 where not exists (select 1 from tire_cost_reversals r where r.decision=d.id);
grant select on tire_cost_current to syswork_runtime;

create or replace view fleet_life_totals with (security_invoker=true) as
 select l.*,s.approved,s.unknown or l.cost_cents<>0 as unverified
 from tire_lives l cross join lateral (
   select coalesce(sum(m.cost_cents) filter(where d.decision='aprovado'),0)::int approved,
     coalesce(bool_or(m.submitted_at is null),false) as unknown
   from tire_movements m left join tire_cost_current d on d.movement=m.id
   where m.tire=l.tire and m.life=l.life and m.cost_cents>0
 ) s;

create or replace view bi_lives with (security_invoker=true) as
with costs as (
 select m.tire,m.life,sum(m.cost_cents) filter(where d.decision='aprovado') approved,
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
