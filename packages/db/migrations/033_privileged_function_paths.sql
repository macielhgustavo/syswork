-- Integração web: manter a sequência já aplicada até 032_fechamento_filial.
alter table operation_pulse force row level security;
create policy pulse_owner on operation_pulse to current_user using(true) with check(true);
-- Não confiar no search_path da sessão de migração para funções com privilégio elevado.
-- pg_temp deve ser explícito e por último: caso contrário PostgreSQL procura nele antes
-- do schema da aplicação para relações/tipos. Mantém o schema real da instalação.
do $$
declare
  s text := current_schema();
  f record;
begin
  if s is null or s in ('pg_catalog', 'information_schema') or s like 'pg_temp_%' then
    raise exception 'Schema de aplicação inválido';
  end if;
  for f in
    select p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname=s and p.prosecdef and p.prokind='f'
      and not exists (select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
  loop
    execute format('alter function %I.%I(%s) set search_path to pg_catalog, %I, pg_temp', s, f.proname, f.args, s);
    execute format('revoke execute on function %I.%I(%s) from public', s, f.proname, f.args);
  end loop;
end $$;
