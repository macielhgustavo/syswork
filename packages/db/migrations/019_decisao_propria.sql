-- Quem registrou o custo não decide quando há outro aprovador ativo na mesma filial.
-- Empresa com um único gestor ou financeiro continua podendo decidir o próprio lançamento.
drop policy decision_write on tire_cost_decisions;
create policy decision_write on tire_cost_decisions for insert with check (
 fleet_branch(tenant,branch) and actor=nullif(current_setting('app.actor',true),'')::uuid
 and exists (select 1 from memberships m where m.actor=tire_cost_decisions.actor
    and m.tenant=tire_cost_decisions.tenant and m.branch=tire_cost_decisions.branch
    and m.active and m.role in ('gestor_frota','financeiro'))
 and exists (select 1 from tire_movements x where x.id=movement and x.cost_cents>0
    and x.submitted_at is not null and x.type in ('cadastro','conserto','retorno_recapagem')
    and (x.actor<>tire_cost_decisions.actor or not exists (
      select 1 from memberships o where o.tenant=x.tenant and o.branch=x.branch
        and o.active and o.role in ('gestor_frota','financeiro') and o.actor<>x.actor)))
);
