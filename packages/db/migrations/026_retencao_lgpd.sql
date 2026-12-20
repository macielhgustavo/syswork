-- Motor de retenção LGPD. A política nasce em rascunho e nenhum dado é
-- expurgado enquanto não houver uma versão aprovada no console interno.
-- O runtime só lê metadados sob sessão interna; toda escrita e o expurgo
-- passam por funções SECURITY DEFINER com search_path fixo, bloqueios por
-- empresa/classe e trilha de execução sem dados pessoais.
alter table attachments add column redacted_at timestamptz;

create table retention_class_definitions(
 data_class text primary key,
 action text not null check(action in ('excluir','anonimizar','limpar_binario','revisar')),
 label text not null,
 description text not null
);
insert into retention_class_definitions(data_class,action,label,description) values
 ('leads','anonimizar','Leads comerciais','Anonimiza contato, empresa e e-mail após o prazo, preservando impressão digital, versão do aceite e instante.'),
 ('sessions','excluir','Sessões do cliente','Exclui sessões expiradas do aplicativo e do portal.'),
 ('platform_sessions','excluir','Sessões internas','Exclui sessões expiradas do console da plataforma.'),
 ('login_limits','excluir','Limites de tentativas','Exclui contadores de taxa já fora da janela de uso.'),
 ('invitations','excluir','Convites','Exclui convites expirados, cancelados ou já resgatados após o prazo.'),
 ('platform_codes','excluir','Códigos internos usados','Exclui códigos de uso único já consumidos; códigos não usados permanecem.'),
 ('recovery_keys','excluir','Chaves de recuperação','Exclui chaves de recuperação expiradas.'),
 ('audit','excluir','Auditoria operacional','Exclui eventos de auditoria após o prazo de guarda, sem grant de exclusão ao runtime.'),
 ('platform_events','excluir','Eventos internos','Exclui eventos administrativos internos após o prazo de guarda.'),
 ('fleet_alerts','excluir','Alertas operacionais','Exclui alertas já resolvidos após o prazo.'),
 ('attachments','limpar_binario','Fotos de ordens','Elimina os bytes da foto após o encerramento da ordem, mantendo o registro e o resumo.'),
 ('fleet_check_photos','limpar_binario','Fotos de inspeção','Elimina a foto da inspeção após o prazo, mantendo o checklist.'),
 ('fuel_log_photos','limpar_binario','Fotos de abastecimento','Elimina a foto do abastecimento após o prazo, mantendo o lançamento.'),
 ('fleet_drivers','anonimizar','Dados de motorista','Anonimiza nome, CNH e derivados após saída confirmada e último registro operacional antigo, preservando o histórico.'),
 ('financeiro','revisar','Custos e comprovantes','Sinaliza registros financeiros antigos para revisão jurídica e contábil; não exclui automaticamente.');

create table retention_policies(
 id uuid primary key default gen_random_uuid(),
 version int not null unique check(version>0),
 state text not null default 'rascunho' check(state in ('rascunho','aprovada','substituida')),
 notes text not null default '' check(length(notes)<=500),
 created_by uuid references platform_users,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 approved_by uuid references platform_users,
 approved_at timestamptz,
 approval_reason text,
 check((approval_reason is null or length(trim(approval_reason)) between 8 and 500)
   and (state not in ('aprovada','substituida')
        or (approved_by is not null and approved_at is not null and approval_reason is not null)))
);
create unique index retention_policy_one_draft on retention_policies ((1)) where state='rascunho';
create unique index retention_policy_one_approved on retention_policies ((1)) where state='aprovada';

create table retention_policy_items(
 policy uuid not null references retention_policies on delete cascade,
 data_class text not null references retention_class_definitions(data_class),
 retention_days int not null check(retention_days between 0 and 36500),
 notes text not null default '' check(length(notes)<=240),
 primary key(policy,data_class)
);

create table retention_holds(
 id uuid primary key default gen_random_uuid(),
 tenant uuid references organizations,
 data_class text references retention_class_definitions(data_class),
 reason text not null check(length(trim(reason)) between 8 and 240),
 authority text not null default '' check(length(authority)<=160),
 reference text not null default '' check(length(reference)<=160),
 created_by uuid not null references platform_users,
 created_at timestamptz not null default clock_timestamp(),
 released_by uuid references platform_users,
 released_at timestamptz,
 release_reason text check(release_reason is null or length(trim(release_reason)) between 8 and 240),
 check((released_at is null and released_by is null and release_reason is null)
   or (released_at is not null and released_by is not null and release_reason is not null))
);
create index retention_active_holds on retention_holds(tenant,data_class) where released_at is null;
create index retention_holds_recent on retention_holds(created_at desc,id desc);

create table retention_runs(
 id uuid primary key default gen_random_uuid(),
 mode text not null check(mode in ('simulacao','execucao')),
 policy uuid not null references retention_policies,
 policy_version int not null check(policy_version>0),
 policy_state text not null check(policy_state in ('rascunho','aprovada','substituida')),
 state text not null default 'em_execucao' check(state in ('em_execucao','concluida','falha')),
 actor uuid references platform_users,
 started_at timestamptz not null default clock_timestamp(),
 finished_at timestamptz,
 error_code text check(error_code is null or error_code ~ '^[0-9A-Z]{5}$')
);
create index retention_runs_recent on retention_runs(started_at desc,id desc);

create table retention_run_items(
 run_id uuid not null references retention_runs on delete restrict,
 data_class text not null references retention_class_definitions(data_class),
 action text not null check(action in ('excluir','anonimizar','limpar_binario','revisar')),
 retention_days int not null check(retention_days between 0 and 36500),
 candidates bigint not null check(candidates>=0),
 affected bigint not null check(affected>=0),
 held bigint not null check(held>=0),
 status text not null check(status in ('simulada','aplicada','revisao_pendente')),
 detail jsonb not null default '{}',
 primary key(run_id,data_class)
);

-- A minuta inicial fica explícita e sujeita à aprovação no console. Nenhum
-- prazo é aplicado por esta inserção; só a aprovação posterior libera execução.
insert into retention_policies(id,version,state,notes,created_at,updated_at)
values ('3f2a7c1e-5b4d-4a8e-9c6f-2d1b0e9a7026'::uuid,1,'rascunho',
 'Minuta inicial da matriz de retenção. Exige revisão jurídica e aprovação interna explícita antes de qualquer expurgo.',
 clock_timestamp(),clock_timestamp());
insert into retention_policy_items(policy,data_class,retention_days,notes)
select '3f2a7c1e-5b4d-4a8e-9c6f-2d1b0e9a7026'::uuid,data_class,
 case data_class
  when 'leads' then 90
  when 'sessions' then 0
  when 'platform_sessions' then 0
  when 'login_limits' then 1
  when 'invitations' then 30
  when 'platform_codes' then 30
  when 'recovery_keys' then 30
  when 'audit' then 1825
  when 'platform_events' then 1825
  when 'fleet_alerts' then 365
  when 'attachments' then 730
  when 'fleet_check_photos' then 730
  when 'fuel_log_photos' then 730
  when 'fleet_drivers' then 90
  when 'financeiro' then 1825
 end,
 case data_class
  when 'financeiro' then 'Revisão manual obrigatória antes de qualquer eliminação.'
  when 'fleet_drivers' then 'Após saída confirmada e último registro operacional com mais de 90 dias.'
  when 'attachments' then 'Após encerramento da ordem, limpando apenas os bytes da foto.'
  else ''
 end
from retention_class_definitions;

create function retention_policy_guard() returns trigger
language plpgsql set search_path from current as $$
declare
 v_items int;
 v_defs int;
begin
 if tg_op='DELETE' then
   raise exception 'Política de retenção não pode ser excluída.' using errcode='55000';
 end if;
 if tg_op='INSERT' then
   if new.state<>'rascunho' then
     raise exception 'Política de retenção deve iniciar em rascunho.' using errcode='23514';
   end if;
   if new.approved_by is not null or new.approved_at is not null or new.approval_reason is not null then
     raise exception 'Rascunho não pode conter decisão de aprovação.' using errcode='23514';
   end if;
   return new;
 end if;
 if old.state='rascunho' then
   if new.id<>old.id or new.version<>old.version or new.created_by is distinct from old.created_by or new.created_at<>old.created_at then
     raise exception 'Identificação da política de retenção é imutável.' using errcode='55000';
   end if;
   new.updated_at := clock_timestamp();
   if new.state='rascunho' then
     if new.approved_by is not null or new.approved_at is not null or new.approval_reason is not null then
       raise exception 'Rascunho não pode conter decisão de aprovação.' using errcode='23514';
     end if;
     return new;
   elsif new.state='aprovada' then
     if new.approved_by is null or new.approved_at is null or length(trim(coalesce(new.approval_reason,'')))<8 then
       raise exception 'Aprovação exige responsável, instante e justificativa.' using errcode='23514';
     end if;
     if not exists(select 1 from platform_users where id=new.approved_by and active) then
       raise exception 'Aprovador interno inativo ou inexistente.' using errcode='23503';
     end if;
     select count(*) into v_items from retention_policy_items where policy=old.id;
     select count(*) into v_defs from retention_class_definitions;
     if v_items<>v_defs then
       raise exception 'A política precisa cobrir todas as classes de retenção.' using errcode='23514';
     end if;
     return new;
   else
     raise exception 'Transição de política de retenção inválida.' using errcode='23514';
   end if;
 elsif old.state='aprovada' and new.state='substituida' then
   if new.id<>old.id or new.version<>old.version or new.created_by is distinct from old.created_by
      or new.created_at<>old.created_at or new.notes<>old.notes
      or new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at
      or new.approval_reason is distinct from old.approval_reason then
     raise exception 'Política aprovada é imutável.' using errcode='55000';
   end if;
   new.updated_at := clock_timestamp();
   return new;
 else
   raise exception 'Política de retenção já decidida é imutável.' using errcode='55000';
 end if;
end $$;
revoke all on function retention_policy_guard() from public;
create trigger retention_policy_guard before insert or update or delete on retention_policies
 for each row execute function retention_policy_guard();

create function retention_policy_item_guard() returns trigger
language plpgsql set search_path from current as $$
declare
 v_policy uuid;
 v_state text;
begin
 if tg_op='DELETE' then v_policy:=old.policy; else v_policy:=new.policy; end if;
 select state into v_state from retention_policies where id=v_policy;
 if v_state is distinct from 'rascunho' then
   raise exception 'Itens de política só podem mudar em rascunho.' using errcode='55000';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function retention_policy_item_guard() from public;
create trigger retention_policy_item_guard before insert or update or delete on retention_policy_items
 for each row execute function retention_policy_item_guard();

create function retention_hold_guard() returns trigger
language plpgsql set search_path from current as $$
begin
 if tg_op='DELETE' then
   raise exception 'Bloqueio de retenção não pode ser excluído.' using errcode='55000';
 end if;
 if tg_op='INSERT' then
   if new.released_at is not null or new.released_by is not null or new.release_reason is not null then
     raise exception 'Bloqueio deve iniciar ativo.' using errcode='23514';
   end if;
   return new;
 end if;
 if old.released_at is not null then
   raise exception 'Bloqueio de retenção já encerrado.' using errcode='55000';
 end if;
 if new.tenant is distinct from old.tenant or new.data_class is distinct from old.data_class
    or new.reason<>old.reason or new.authority<>old.authority or new.reference<>old.reference
    or new.created_by<>old.created_by or new.created_at<>old.created_at
    or new.released_by is null or new.released_at is null or new.release_reason is null then
   raise exception 'Encerramento do bloqueio só pode preencher a liberação.' using errcode='55000';
 end if;
 return new;
end $$;
revoke all on function retention_hold_guard() from public;
create trigger retention_hold_guard before insert or update or delete on retention_holds
 for each row execute function retention_hold_guard();

create function retention_run_guard() returns trigger
language plpgsql set search_path from current as $$
begin
 if tg_op='DELETE' then
   raise exception 'Evidência de execução não pode ser excluída.' using errcode='55000';
 end if;
 if tg_op='INSERT' then
   if new.state<>'em_execucao' or new.finished_at is not null or new.error_code is not null then
     raise exception 'Execução deve iniciar em andamento.' using errcode='23514';
   end if;
   return new;
 end if;
 if old.state<>'em_execucao' then
   raise exception 'Evidência de execução já encerrada é imutável.' using errcode='55000';
 end if;
 if new.id<>old.id or new.mode<>old.mode or new.policy<>old.policy
    or new.policy_version<>old.policy_version or new.policy_state<>old.policy_state
    or new.actor is distinct from old.actor or new.started_at<>old.started_at
    or new.state not in ('concluida','falha') or new.finished_at is null
    or (new.state='concluida' and new.error_code is not null)
    or (new.state='falha' and new.error_code is null) then
   raise exception 'Encerramento da execução é imutável.' using errcode='55000';
 end if;
 return new;
end $$;
revoke all on function retention_run_guard() from public;
create trigger retention_run_guard before insert or update or delete on retention_runs
 for each row execute function retention_run_guard();

create function retention_run_item_guard() returns trigger
language plpgsql set search_path from current as $$
begin
 if tg_op<>'INSERT' then
   raise exception 'Evidência de execução é imutável.' using errcode='55000';
 end if;
 if not exists(select 1 from retention_runs where id=new.run_id and state='em_execucao') then
   raise exception 'Item de evidência exige execução em andamento.' using errcode='55000';
 end if;
 return new;
end $$;
revoke all on function retention_run_item_guard() from public;
create trigger retention_run_item_guard before insert or update or delete on retention_run_items
 for each row execute function retention_run_item_guard();

alter table retention_class_definitions enable row level security;
alter table retention_policies enable row level security;
alter table retention_policy_items enable row level security;
alter table retention_holds enable row level security;
alter table retention_runs enable row level security;
alter table retention_run_items enable row level security;

create policy retention_internal_read on retention_class_definitions for select using(internal_session());
create policy retention_internal_read on retention_policies for select using(internal_session());
create policy retention_internal_read on retention_policy_items for select using(internal_session());
create policy retention_internal_read on retention_holds for select using(internal_session());
create policy retention_internal_read on retention_runs for select using(internal_session());
create policy retention_internal_read on retention_run_items for select using(internal_session());

revoke all on retention_class_definitions,retention_policies,retention_policy_items,retention_holds,retention_runs,retention_run_items from public;
revoke all on retention_class_definitions,retention_policies,retention_policy_items,retention_holds,retention_runs,retention_run_items from syswork_runtime;
grant select on retention_class_definitions,retention_policies,retention_policy_items,retention_holds,retention_runs,retention_run_items to syswork_runtime;

-- Índices de apoio ao expurgo por prazo.
create index sessions_retention on sessions(expires_at);
create index platform_sessions_retention on platform_sessions(expires_at);
create index platform_codes_retention on platform_codes(used_at) where used_at is not null;
create index invitations_retention on invitations(coalesce(redeemed_at,expires_at));
create index recovery_keys_retention on recovery_keys(expires_at);
create index login_limits_retention on login_limits(started_at);
create index audit_retention on audit(at);
create index platform_events_retention on platform_events(at);

create function retention_held_internal(p_tenant uuid,p_class text) returns boolean
language sql stable security definer set search_path from current as $$
 select exists(
   select 1 from retention_holds h
   where h.released_at is null
     and (h.data_class is null or h.data_class=p_class)
     and (h.tenant is null or (p_tenant is not null and h.tenant=p_tenant))
 )
$$;
revoke all on function retention_held_internal(uuid,text) from public;

create function retention_execute(p_mode text,p_policy uuid,p_actor uuid) returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 v_policy retention_policies%rowtype;
 v_run uuid;
 v_item record;
 v_now timestamptz:=clock_timestamp();
 v_cutoff timestamptz;
 v_candidates bigint;
 v_affected bigint;
 v_held bigint;
 v_detail jsonb;
 v_status text;
 v_code text;
 v_shifts bigint;
 v_result jsonb;
begin
 if p_mode is null or p_mode not in ('simulacao','execucao') then
   raise exception 'Modo de retenção inválido.' using errcode='22023';
 end if;
 if p_mode='execucao' then
   perform pg_advisory_xact_lock(hashtextextended('retention-execution',55));
   select * into v_policy from retention_policies where id=p_policy and state='aprovada' for share;
   if not found then
     raise exception 'Política de retenção aprovada indisponível.' using errcode='P0002';
   end if;
 else
   select * into v_policy from retention_policies where id=p_policy for share;
   if not found then
     raise exception 'Política de retenção indisponível.' using errcode='P0002';
   end if;
 end if;

 insert into retention_runs(mode,policy,policy_version,policy_state,actor,started_at,state)
 values(p_mode,v_policy.id,v_policy.version,v_policy.state,p_actor,v_now,'em_execucao')
 returning id into v_run;

 begin
  for v_item in
    select i.data_class,i.retention_days,d.action
    from retention_policy_items i join retention_class_definitions d using(data_class)
    where i.policy=v_policy.id
    order by i.data_class
  loop
   v_cutoff:=v_now-make_interval(days=>v_item.retention_days);
   v_candidates:=0; v_affected:=0; v_held:=0; v_detail:='{}'::jsonb;

   if v_item.data_class='leads' then
     select count(*) into v_candidates from demo_requests t
      where t.received_at<v_cutoff and (t.contact<>'' or t.company<>'' or t.email<>'');
     select count(*) into v_held from demo_requests t
      where t.received_at<v_cutoff and (t.contact<>'' or t.company<>'' or t.email<>'')
        and retention_held_internal(null,'leads');
     if p_mode='execucao' and not retention_held_internal(null,'leads') then
       update demo_requests t set contact='',company='',email=''
        where t.received_at<v_cutoff and (t.contact<>'' or t.company<>'' or t.email<>'');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='sessions' then
     select count(*) into v_candidates from sessions s join memberships m on m.id=s.member
      where s.expires_at<v_cutoff;
     select count(*) into v_held from sessions s join memberships m on m.id=s.member
      where s.expires_at<v_cutoff and retention_held_internal(m.tenant,'sessions');
     if p_mode='execucao' then
       delete from sessions s using memberships m
        where m.id=s.member and s.expires_at<v_cutoff
          and not retention_held_internal(m.tenant,'sessions');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='platform_sessions' then
     select count(*) into v_candidates from platform_sessions t where t.expires_at<v_cutoff;
     select count(*) into v_held from platform_sessions t
      where t.expires_at<v_cutoff and retention_held_internal(null,'platform_sessions');
     if p_mode='execucao' and not retention_held_internal(null,'platform_sessions') then
       delete from platform_sessions t where t.expires_at<v_cutoff;
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='login_limits' then
     select count(*) into v_candidates from login_limits t where t.started_at<v_cutoff;
     select count(*) into v_held from login_limits t
      where t.started_at<v_cutoff and retention_held_internal(null,'login_limits');
     if p_mode='execucao' and not retention_held_internal(null,'login_limits') then
       delete from login_limits t where t.started_at<v_cutoff;
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='invitations' then
     select count(*) into v_candidates from invitations t
      where coalesce(t.redeemed_at,t.expires_at)<v_cutoff;
     select count(*) into v_held from invitations t
      where coalesce(t.redeemed_at,t.expires_at)<v_cutoff
        and retention_held_internal(t.tenant,'invitations');
     if p_mode='execucao' then
       delete from invitations t
        where coalesce(t.redeemed_at,t.expires_at)<v_cutoff
          and not retention_held_internal(t.tenant,'invitations');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='platform_codes' then
     select count(*) into v_candidates from platform_codes t
      where t.used_at is not null and t.used_at<v_cutoff;
     select count(*) into v_held from platform_codes t
      where t.used_at is not null and t.used_at<v_cutoff
        and retention_held_internal(null,'platform_codes');
     if p_mode='execucao' and not retention_held_internal(null,'platform_codes') then
       delete from platform_codes t where t.used_at is not null and t.used_at<v_cutoff;
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='recovery_keys' then
     select count(*) into v_candidates from recovery_keys t where t.expires_at<v_cutoff;
     select count(*) into v_held from recovery_keys t
      where t.expires_at<v_cutoff and retention_held_internal(null,'recovery_keys');
     if p_mode='execucao' and not retention_held_internal(null,'recovery_keys') then
       delete from recovery_keys t where t.expires_at<v_cutoff;
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='audit' then
     select count(*) into v_candidates from audit t where t.at<v_cutoff;
     select count(*) into v_held from audit t
      where t.at<v_cutoff and retention_held_internal(t.tenant,'audit');
     if p_mode='execucao' then
       delete from audit t
        where t.at<v_cutoff and not retention_held_internal(t.tenant,'audit');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='platform_events' then
     select count(*) into v_candidates from platform_events t where t.at<v_cutoff;
     select count(*) into v_held from platform_events t
      where t.at<v_cutoff and retention_held_internal(t.tenant,'platform_events');
     if p_mode='execucao' then
       delete from platform_events t
        where t.at<v_cutoff and not retention_held_internal(t.tenant,'platform_events');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='fleet_alerts' then
     select count(*) into v_candidates from bi_inbox t
      where t.resolved is not null and t.resolved<v_cutoff;
     select count(*) into v_held from bi_inbox t
      where t.resolved is not null and t.resolved<v_cutoff
        and retention_held_internal(t.tenant,'fleet_alerts');
     if p_mode='execucao' then
       delete from bi_inbox t
        where t.resolved is not null and t.resolved<v_cutoff
          and not retention_held_internal(t.tenant,'fleet_alerts');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='attachments' then
     select count(*) into v_candidates
       from attachments a join orders o
         on o.tenant=a.tenant and o.branch=a.branch and o.id=a.order_id
      where a.redacted_at is null and octet_length(a.bytes)>0
        and o.status in ('concluida','cancelada')
        and coalesce(o.completed_at,o.updated_at)<v_cutoff;
     select count(*) into v_held
       from attachments a join orders o
         on o.tenant=a.tenant and o.branch=a.branch and o.id=a.order_id
      where a.redacted_at is null and octet_length(a.bytes)>0
        and o.status in ('concluida','cancelada')
        and coalesce(o.completed_at,o.updated_at)<v_cutoff
        and retention_held_internal(a.tenant,'attachments');
     if p_mode='execucao' then
       update attachments a set bytes=''::bytea,redacted_at=v_now
         from orders o
        where o.tenant=a.tenant and o.branch=a.branch and o.id=a.order_id
          and a.redacted_at is null and octet_length(a.bytes)>0
          and o.status in ('concluida','cancelada')
          and coalesce(o.completed_at,o.updated_at)<v_cutoff
          and not retention_held_internal(a.tenant,'attachments');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='fleet_check_photos' then
     select count(*) into v_candidates from fleet_checks t
      where t.photo is not null and t.observed<v_cutoff;
     select count(*) into v_held from fleet_checks t
      where t.photo is not null and t.observed<v_cutoff
        and retention_held_internal(t.tenant,'fleet_check_photos');
     if p_mode='execucao' then
       update fleet_checks t set photo=null
        where t.photo is not null and t.observed<v_cutoff
          and not retention_held_internal(t.tenant,'fleet_check_photos');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='fuel_log_photos' then
     select count(*) into v_candidates from fuel_logs t
      where t.photo is not null and t.observed<v_cutoff;
     select count(*) into v_held from fuel_logs t
      where t.photo is not null and t.observed<v_cutoff
        and retention_held_internal(t.tenant,'fuel_log_photos');
     if p_mode='execucao' then
       update fuel_logs t set photo=null
        where t.photo is not null and t.observed<v_cutoff
          and not retention_held_internal(t.tenant,'fuel_log_photos');
       get diagnostics v_affected=row_count;
     end if;

   elsif v_item.data_class='fleet_drivers' then
     select count(*) into v_candidates from fleet_drivers d
      where d.availability='inativo'
        and (d.name<>'Motorista anonimizado' or octet_length(d.license)>0
             or d.suffix<>'' or d.category<>'' or d.expires<>date '1970-01-01'
             or d.fingerprint<>'anon:'||d.id::text)
        and not exists(select 1 from fleet_shifts s
          where s.tenant=d.tenant and s.branch=d.branch and s.driver=d.id and s.ended is null)
        and coalesce((select max(s.ended) from fleet_shifts s
          where s.tenant=d.tenant and s.branch=d.branch and s.driver=d.id),d.at)<v_cutoff;
     select count(*) into v_held from fleet_drivers d
      where d.availability='inativo'
        and (d.name<>'Motorista anonimizado' or octet_length(d.license)>0
             or d.suffix<>'' or d.category<>'' or d.expires<>date '1970-01-01'
             or d.fingerprint<>'anon:'||d.id::text)
        and not exists(select 1 from fleet_shifts s
          where s.tenant=d.tenant and s.branch=d.branch and s.driver=d.id and s.ended is null)
        and coalesce((select max(s.ended) from fleet_shifts s
          where s.tenant=d.tenant and s.branch=d.branch and s.driver=d.id),d.at)<v_cutoff
        and retention_held_internal(d.tenant,'fleet_drivers');
     v_shifts:=0;
     if p_mode='execucao' then
       update fleet_drivers d
          set name='Motorista anonimizado',license=''::bytea,suffix='',
              fingerprint='anon:'||d.id::text,category='',expires=date '1970-01-01',
              version=d.version+1
        where d.availability='inativo'
          and (d.name<>'Motorista anonimizado' or octet_length(d.license)>0
               or d.suffix<>'' or d.category<>'' or d.expires<>date '1970-01-01'
               or d.fingerprint<>'anon:'||d.id::text)
          and not exists(select 1 from fleet_shifts s
            where s.tenant=d.tenant and s.branch=d.branch and s.driver=d.id and s.ended is null)
          and coalesce((select max(s.ended) from fleet_shifts s
            where s.tenant=d.tenant and s.branch=d.branch and s.driver=d.id),d.at)<v_cutoff
          and not retention_held_internal(d.tenant,'fleet_drivers');
       get diagnostics v_affected=row_count;
       update fleet_shifts s set driver_name='Motorista anonimizado'
         from fleet_drivers d
        where d.tenant=s.tenant and d.branch=s.branch and d.id=s.driver
          and d.name='Motorista anonimizado' and s.driver_name<>'Motorista anonimizado';
       get diagnostics v_shifts=row_count;
       v_detail:=jsonb_build_object('escalas_anonimizadas',v_shifts);
     end if;

   elsif v_item.data_class='financeiro' then
     v_detail:=jsonb_build_object(
       'decisoes_custo',(select count(*) from tire_cost_decisions t where t.at<v_cutoff),
       'estornos_custo',(select count(*) from tire_cost_reversals t where t.at<v_cutoff),
       'abastecimentos',(select count(*) from fuel_logs t where t.cents>0 and t.at<v_cutoff),
       'pagamentos',(select count(*) from payments t where t.at<v_cutoff),
       'recibos',(select count(*) from receipts t where t.at<v_cutoff)
     );
     select coalesce(sum(value::bigint),0) into v_candidates from jsonb_each_text(v_detail);
     v_affected:=0; v_held:=0;

   else
     raise exception 'Classe de retenção sem implementação.' using errcode='22023';
   end if;

   if v_item.data_class='financeiro' then
     v_status:='revisao_pendente';
   elsif p_mode='simulacao' then
     v_status:='simulada';
   else
     v_status:='aplicada';
   end if;

   insert into retention_run_items(run_id,data_class,action,retention_days,candidates,affected,held,status,detail)
   values(v_run,v_item.data_class,v_item.action,v_item.retention_days,v_candidates,v_affected,v_held,v_status,v_detail);
  end loop;

  update retention_runs set state='concluida',finished_at=clock_timestamp() where id=v_run;
 exception when others then
  v_code:=sqlstate;
  update retention_runs set state='falha',finished_at=clock_timestamp(),error_code=v_code where id=v_run;
  return jsonb_build_object('run',v_run,'state','falha','mode',p_mode,'policy',v_policy.id,
    'version',v_policy.version,'errorCode',v_code);
 end;

 select jsonb_build_object(
   'run',v_run,'state','concluida','mode',p_mode,'policy',v_policy.id,'version',v_policy.version,
   'items',coalesce(jsonb_agg(jsonb_build_object(
     'dataClass',i.data_class,'action',i.action,'retentionDays',i.retention_days,
     'candidates',i.candidates,'affected',i.affected,'held',i.held,
     'status',i.status,'detail',i.detail
   ) order by i.data_class),'[]'::jsonb)
 ) into v_result
 from retention_run_items i where i.run_id=v_run;
 return v_result;
end $$;
revoke all on function retention_execute(text,uuid,uuid) from public;

create function retention_new_draft(p_notes text,p_actor uuid) returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 v_base uuid;
 v_version int;
 v_id uuid;
begin
 if not internal_session() then
   raise exception 'Acesso interno necessário.' using errcode='42501';
 end if;
 if p_actor is null or not exists(select 1 from platform_users where id=p_actor and active) then
   raise exception 'Operador interno inválido.' using errcode='42501';
 end if;
 if length(coalesce(p_notes,''))>500 then
   raise exception 'Notas do rascunho inválidas.' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('retention-policy',55));
 if exists(select 1 from retention_policies where state='rascunho') then
   raise exception 'Já existe rascunho em edição.' using errcode='P0002';
 end if;
 select id into v_base from retention_policies where state in ('aprovada','substituida') order by version desc limit 1;
 if v_base is null then
   raise exception 'Nenhuma política anterior para revisar.' using errcode='P0002';
 end if;
 select coalesce(max(version),0)+1 into v_version from retention_policies;
 insert into retention_policies(version,state,notes,created_by)
 values(v_version,'rascunho',coalesce(p_notes,''),p_actor) returning id into v_id;
 insert into retention_policy_items(policy,data_class,retention_days,notes)
 select v_id,data_class,retention_days,notes from retention_policy_items where policy=v_base;
 return jsonb_build_object('id',v_id,'version',v_version);
end $$;
revoke all on function retention_new_draft(text,uuid) from public;
grant execute on function retention_new_draft(text,uuid) to syswork_runtime;

create function retention_save_draft(p_policy uuid,p_notes text,p_items jsonb,p_actor uuid) returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 v_state text;
 v_required int;
 v_given int;
 v_distinct int;
 v_valid int;
begin
 if not internal_session() then
   raise exception 'Acesso interno necessário.' using errcode='42501';
 end if;
 if p_actor is null or not exists(select 1 from platform_users where id=p_actor and active) then
   raise exception 'Operador interno inválido.' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('retention-policy',55));
 select state into v_state from retention_policies where id=p_policy for update;
 if v_state is distinct from 'rascunho' then
   raise exception 'Rascunho indisponível.' using errcode='P0002';
 end if;
 if p_items is null or jsonb_typeof(p_items)<>'array'
    or coalesce(length(p_notes),0)>500 then
   raise exception 'Dados do rascunho inválidos.' using errcode='22023';
 end if;
 select count(*) into v_required from retention_class_definitions;
 select count(*),count(distinct e->>'dataClass'),
        count(*) filter(where e->>'dataClass' in (select data_class from retention_class_definitions)
          and e ? 'retentionDays' and (e->>'retentionDays') ~ '^[0-9]{1,5}$'
          and (e->>'retentionDays')::int between 0 and 36500
          and coalesce(length(e->>'notes'),0)<=240)
   into v_given, v_distinct, v_valid
 from jsonb_array_elements(p_items) e;
 if v_given<>v_required or v_distinct<>v_required or v_valid<>v_required then
   raise exception 'O rascunho deve incluir todas as classes de retenção sem repetição.' using errcode='P0002';
 end if;
 delete from retention_policy_items where policy=p_policy;
 insert into retention_policy_items(policy,data_class,retention_days,notes)
 select p_policy,e->>'dataClass',(e->>'retentionDays')::int,coalesce(e->>'notes','')
 from jsonb_array_elements(p_items) e;
 update retention_policies set notes=coalesce(p_notes,'') where id=p_policy;
 return jsonb_build_object('id',p_policy);
end $$;
revoke all on function retention_save_draft(uuid,text,jsonb,uuid) from public;
grant execute on function retention_save_draft(uuid,text,jsonb,uuid) to syswork_runtime;

create function retention_approve(p_policy uuid,p_reason text,p_actor uuid) returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 v_state text;
 v_version int;
 v_items int;
 v_defs int;
begin
 if not internal_session() then
   raise exception 'Acesso interno necessário.' using errcode='42501';
 end if;
 if p_actor is null or not exists(select 1 from platform_users where id=p_actor and active) then
   raise exception 'Operador interno inválido.' using errcode='42501';
 end if;
 if p_reason is null or length(trim(p_reason)) not between 8 and 240 then
   raise exception 'Justificativa de aprovação inválida.' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('retention-policy',55));
 select state,version into v_state,v_version from retention_policies where id=p_policy for update;
 if not found then
   raise exception 'Política indisponível.' using errcode='P0002';
 end if;
 if v_state<>'rascunho' then
   raise exception 'Somente rascunho pode ser aprovado.' using errcode='P0002';
 end if;
 select count(*) into v_items from retention_policy_items where policy=p_policy;
 select count(*) into v_defs from retention_class_definitions;
 if v_items<>v_defs then
   raise exception 'A política precisa cobrir todas as classes de retenção.' using errcode='P0002';
 end if;
 update retention_policies set state='substituida' where state='aprovada';
 update retention_policies set state='aprovada',approved_by=p_actor,approved_at=clock_timestamp(),approval_reason=trim(p_reason)
  where id=p_policy and state='rascunho';
 return jsonb_build_object('id',p_policy,'version',v_version);
end $$;
revoke all on function retention_approve(uuid,text,uuid) from public;
grant execute on function retention_approve(uuid,text,uuid) to syswork_runtime;

create function retention_hold(p_tenant uuid,p_class text,p_reason text,p_authority text,p_reference text,p_actor uuid) returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 v_id uuid;
begin
 if not internal_session() then
   raise exception 'Acesso interno necessário.' using errcode='42501';
 end if;
 if p_actor is null or not exists(select 1 from platform_users where id=p_actor and active) then
   raise exception 'Operador interno inválido.' using errcode='42501';
 end if;
 if p_reason is null or length(trim(p_reason)) not between 8 and 240
    or length(coalesce(p_authority,''))>160 or length(coalesce(p_reference,''))>160 then
   raise exception 'Dados do bloqueio inválidos.' using errcode='22023';
 end if;
 insert into retention_holds(tenant,data_class,reason,authority,reference,created_by)
 values(p_tenant,p_class,trim(coalesce(p_reason,'')),coalesce(p_authority,''),coalesce(p_reference,''),p_actor)
 returning id into v_id;
 return jsonb_build_object('id',v_id);
end $$;
revoke all on function retention_hold(uuid,text,text,text,text,uuid) from public;
grant execute on function retention_hold(uuid,text,text,text,text,uuid) to syswork_runtime;

create function retention_release(p_id uuid,p_reason text,p_actor uuid) returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 v_id uuid;
begin
 if not internal_session() then
   raise exception 'Acesso interno necessário.' using errcode='42501';
 end if;
 if p_actor is null or not exists(select 1 from platform_users where id=p_actor and active) then
   raise exception 'Operador interno inválido.' using errcode='42501';
 end if;
 if p_reason is null or length(trim(p_reason)) not between 8 and 240 then
   raise exception 'Motivo de liberação inválido.' using errcode='22023';
 end if;
 update retention_holds set released_at=clock_timestamp(),released_by=p_actor,release_reason=trim(p_reason)
  where id=p_id and released_at is null returning id into v_id;
 if v_id is null then return null; end if;
 return jsonb_build_object('id',v_id);
end $$;
revoke all on function retention_release(uuid,text,uuid) from public;
grant execute on function retention_release(uuid,text,uuid) to syswork_runtime;

create function retention_run_internal(p_mode text,p_policy uuid,p_actor uuid) returns jsonb
language plpgsql security definer set search_path from current as $$
begin
 if not internal_session() then
   raise exception 'Acesso interno necessário.' using errcode='42501';
 end if;
 if p_actor is null or not exists(select 1 from platform_users where id=p_actor and active) then
   raise exception 'Operador interno inválido.' using errcode='42501';
 end if;
 return retention_execute(p_mode,p_policy,p_actor);
end $$;
revoke all on function retention_run_internal(text,uuid,uuid) from public;
grant execute on function retention_run_internal(text,uuid,uuid) to syswork_runtime;

create function retention_tick() returns jsonb
language plpgsql security definer set search_path from current as $$
declare
 v_policy uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('retention-execution',55));
 select id into v_policy from retention_policies where state='aprovada';
 if v_policy is null then
   return jsonb_build_object('skipped','sem_politica_aprovada');
 end if;
 if exists(select 1 from retention_runs
   where mode='execucao' and started_at>clock_timestamp()-interval '23 hours') then
   return jsonb_build_object('skipped','ja_executado_nas_ultimas_23h');
 end if;
 return retention_execute('execucao',v_policy,null);
end $$;
revoke all on function retention_tick() from public;
grant execute on function retention_tick() to syswork_runtime;
