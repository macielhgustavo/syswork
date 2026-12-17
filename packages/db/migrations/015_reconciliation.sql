-- Aplicar o mesmo critério financeiro da central. Empates ficam sem denominador.
create or replace view bi_fuel with (security_invoker=true) as
with ordered as (
 select id,vehicle,observed,km,full_tank,ml,cents,supplier,state,
 count(*) over(partition by vehicle,observed) duplicate_time,
 lag(km) over w prior_km
 from fuel_logs window w as (partition by vehicle order by observed,id)
), grouped as (
 select *,state='conciliado' and duplicate_time=1 valid,
 count(*) filter(where full_tank or state<>'conciliado' or duplicate_time>1)
 over(partition by vehicle order by observed,id rows between unbounded preceding and 1 preceding) cycle
 from ordered
), spans as (
 select *,sum(ml::bigint) over w volume,sum(cents::bigint) over w amount,
 bool_and(valid and km>prior_km) over w clean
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

-- Estorno integral de lançamento avulso. O livro original permanece imutável.
create table stock_reversals(
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 actor uuid not null default current_setting('app.actor')::uuid,
 id uuid primary key default gen_random_uuid(),at timestamptz not null default clock_timestamp(),
 original uuid not null unique, correction uuid not null unique, reason text not null check(length(trim(reason)) between 5 and 300),
 check(original<>correction),
 foreign key(tenant,branch,actor) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,original) references stock_entries(tenant,branch,id),
 foreign key(tenant,branch,correction) references stock_entries(tenant,branch,id)
);
alter table stock_reversals enable row level security;
alter table stock_reversals force row level security;
create policy visible on stock_reversals for select using(op_role(tenant,branch) in ('gestor_frota','admin','financeiro'));
create policy creation on stock_reversals for insert with check(op_role(tenant,branch) in ('gestor_frota','admin') and actor=current_setting('app.actor')::uuid);
grant select,insert on stock_reversals to syswork_runtime;
