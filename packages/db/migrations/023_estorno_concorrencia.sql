-- Fecha a corrida entre decisões diretas concorrentes no banco. O lock
-- transacional do movimento é agregado ao trigger existente: a segunda
-- inserção só verifica decisões ativas depois do commit da primeira.
create or replace function tire_cost_decision_single_active() returns trigger
language plpgsql set search_path from current as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(
    new.tenant::text || ':' || new.branch::text || ':' || new.movement::text, 0));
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
