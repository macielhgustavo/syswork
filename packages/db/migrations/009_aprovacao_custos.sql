-- NULL nos movimentos anteriores à implantação indica ausência de evidência.
-- Movimentos e decisões continuam imutáveis para a role de aplicação.
alter table tire_movements add column submitted_at timestamptz,
 add unique(tenant,branch,id);
alter table tire_movements alter column submitted_at set default clock_timestamp();

create table tire_cost_decisions(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 movement uuid not null unique,
 decision text not null check(decision in ('aprovado','rejeitado')),
 note text not null check(length(trim(note)) between 1 and 500),
 actor uuid not null references accounts,
 at timestamptz not null default clock_timestamp(),
 foreign key(tenant,branch,movement) references tire_movements(tenant,branch,id)
);
alter table tire_cost_decisions enable row level security;
alter table tire_cost_decisions force row level security;
create policy decision_read on tire_cost_decisions for select using (fleet_branch(tenant,branch));
create policy decision_write on tire_cost_decisions for insert with check (
 fleet_branch(tenant,branch) and actor=nullif(current_setting('app.actor',true),'')::uuid
 and exists (select 1 from memberships m where m.actor=tire_cost_decisions.actor
    and m.tenant=tire_cost_decisions.tenant and m.branch=tire_cost_decisions.branch
    and m.active and m.role in ('gestor_frota','financeiro'))
 and exists (select 1 from tire_movements x where x.id=movement and x.cost_cents>0
    and x.submitted_at is not null and x.type in ('cadastro','conserto','retorno_recapagem'))
);
grant select,insert on tire_cost_decisions to syswork_runtime;

-- Não reescrever o saldo da 006. A projeção nova soma uma vez por movimento.
create view fleet_life_totals with (security_invoker=true) as
 select l.*,s.approved,s.unknown or l.cost_cents<>0 as unverified
 from tire_lives l cross join lateral (
   select coalesce(sum(m.cost_cents) filter(where d.decision='aprovado'),0)::int approved,
     coalesce(bool_or(m.submitted_at is null),false) as unknown
   from tire_movements m left join tire_cost_decisions d on d.movement=m.id
   where m.tire=l.tire and m.life=l.life and m.cost_cents>0
 ) s;
grant select on fleet_life_totals to syswork_runtime;
