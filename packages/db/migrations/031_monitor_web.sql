-- Último ciclo de cada executor, sem payload, IDs de clientes ou mensagens de erro.
create table operation_pulse(
 id text primary key check(id in ('worker','cron')),
 checked_at timestamptz not null,
 last_success timestamptz,
 failures integer not null check(failures>=0)
);
alter table operation_pulse enable row level security;
revoke all on operation_pulse from public,syswork_runtime,syswork_identity;
create function record_operation(p_source text,p_ok boolean) returns void
language sql security definer set search_path from current as $$
 insert into operation_pulse(id,checked_at,last_success,failures)
 values(p_source,now(),case when p_ok then now() end,case when p_ok then 0 else 1 end)
 on conflict(id) do update set checked_at=excluded.checked_at,
   last_success=coalesce(excluded.last_success,operation_pulse.last_success),
   failures=case when p_ok then 0 else operation_pulse.failures+1 end
 where operation_pulse.checked_at<=excluded.checked_at
$$;
create function operation_status(p_source text) returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 period interval:=case when p_source='worker' then interval '5 minutes' else interval '26 hours' end;
 pulse operation_pulse;
 last_run retention_runs;
 active retention_policies;
begin
 if not internal_session() or p_source not in ('worker','cron') then
   raise exception 'Console interno obrigatório' using errcode='42501';
 end if;
 select * into pulse from operation_pulse where id=p_source;
 select * into active from retention_policies where state='aprovada';
 select * into last_run from retention_runs where mode='execucao' and policy=active.id
 order by started_at desc limit 1;
 return jsonb_build_object(
   'source',p_source,'checked',now(),'success',pulse.last_success,'failures',coalesce(pulse.failures,0),
   'late',pulse.last_success is null or pulse.last_success<now()-period,
   'outboxFailed',(select count(*) from outbox where status='falha'),
   'outboxLate',(select count(*) from outbox where status in ('pendente','processando') and available_at<now()-period),
   'alertsFailed',(select count(*) from bi_jobs where failures>0),
   'alertsLate',(select count(*) from bi_jobs j join memberships m using(tenant,branch,actor)
      join organizations o on o.id=m.tenant join branches b on b.id=m.branch
      join accounts a on a.id=m.actor where m.active and o.active and a.active and b.active
      and m.role in ('admin','gestor_frota') and eligible(m.tenant) and j.due<now()-period),
   'retention',case when active.id is null then 'rascunho'
     when last_run.state='falha' then 'falha'
     when coalesce(last_run.started_at,active.approved_at)<now()-interval '26 hours' then 'atrasada'
     when last_run.id is null then 'aguardando' else last_run.state end);
end $$;
revoke all on function record_operation(text,boolean),operation_status(text) from public;
grant execute on function record_operation(text,boolean),operation_status(text) to syswork_runtime;
