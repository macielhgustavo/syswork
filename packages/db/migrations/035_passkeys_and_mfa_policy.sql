-- Public keys only. Private keys never reach Syswork. Challenges are short-lived,
-- bound to purpose, account, password version, exact RP/origin and (enrollment) session.
create table account_passkeys (
 credential_id text primary key check(length(credential_id) between 16 and 1400 and credential_id ~ '^[A-Za-z0-9_-]+$'),
 actor uuid not null references accounts(id) on delete cascade,
 public_key bytea not null check(octet_length(public_key) between 16 and 4096),
 counter bigint not null check(counter between 0 and 4294967295),
 transports text[] not null default '{}',
 label text not null check(length(label) between 1 and 80),
 backed_up boolean not null default false,
 created_at timestamptz not null default now(),
 last_used_at timestamptz
);
create index on account_passkeys(actor);
create table passkey_challenges (
 id uuid primary key, actor uuid not null references accounts(id) on delete cascade,
 purpose text not null check(purpose in ('register','login')),
 challenge text not null check(challenge ~ '^[A-Za-z0-9_-]{32,128}$'),
 origin text not null, rp_id text not null, label text not null,
 password_version text not null check(password_version ~ '^[a-f0-9]{64}$'),
 session_digest text, expires_at timestamptz not null,
 unique(actor,purpose),
 check((purpose='register' and session_digest is not null) or (purpose='login' and session_digest is null))
);
alter table account_passkeys enable row level security;
alter table account_passkeys force row level security;
create policy account_passkeys_owner on account_passkeys to current_user using(true) with check(true);
alter table passkey_challenges enable row level security;
alter table passkey_challenges force row level security;
create policy passkey_challenges_owner on passkey_challenges to current_user using(true) with check(true);
revoke all on account_passkeys,passkey_challenges from public,syswork_runtime;

create function web_mfa_actor_enrolled(p_actor uuid) returns boolean
language sql stable security definer set search_path from current as $$
 select exists(select 1 from account_mfa f join accounts a on a.id=f.actor where f.actor=p_actor and f.enabled_at is not null and a.active)
$$;
create function web_mfa_actor_critical(p_actor uuid) returns boolean
language sql stable security definer set search_path from current as $$
 select exists(select 1 from memberships m join organizations o on o.id=m.tenant
 join branches b on b.id=m.branch and b.tenant=m.tenant
 join accounts a on a.id=m.actor
 where m.actor=p_actor and m.active and a.active and o.active and b.active and eligible(o.id)
 and m.role::text in ('admin','gestor','gestor_frota','financeiro','comprador'))
$$;

create function web_passkey_list(p_token text)
returns table(credential_id text,label text,created_at timestamptz,last_used_at timestamptz,backed_up boolean)
language sql stable security definer set search_path from current as $$
 select k.credential_id,k.label,k.created_at,k.last_used_at,k.backed_up
 from account_passkeys k where k.actor=web_mfa_context(p_token) order by k.created_at
$$;
create function web_passkey_credentials(p_actor uuid,p_hash text)
returns table(credential_id text,transports text[])
language sql stable security definer set search_path from current as $$
 select k.credential_id,k.transports from account_passkeys k join accounts a on a.id=k.actor
 where k.actor=p_actor and a.active and a.password=p_hash and web_mfa_actor_enrolled(p_actor)
$$;
create function web_passkey_challenge_begin(p_actor uuid,p_token text,p_hash text,p_id uuid,
 p_purpose text,p_challenge text,p_origin text,p_rp text,p_label text) returns boolean
language plpgsql security definer set search_path from current as $$
begin
 perform 1 from accounts where id=p_actor and active and password=p_hash for share;
 if not found or not web_mfa_actor_enrolled(p_actor) then return false; end if;
 if p_purpose='register' then
  if web_mfa_context(p_token) is distinct from p_actor then return false; end if;
 elsif p_purpose='login' then
  if p_token is not null or not exists(select from account_passkeys where actor=p_actor) then return false; end if;
 else return false;
 end if;
 -- Only one short-lived challenge per purpose/account. Replace an older one.
 insert into passkey_challenges(id,actor,purpose,challenge,origin,rp_id,label,password_version,session_digest,expires_at)
 values(p_id,p_actor,p_purpose,p_challenge,p_origin,p_rp,p_label,
 encode(sha256(convert_to(p_hash,'UTF8')),'hex'),p_token,clock_timestamp()+interval '3 minutes')
 on conflict(actor,purpose) do update set id=excluded.id,challenge=excluded.challenge,origin=excluded.origin,
 rp_id=excluded.rp_id,label=excluded.label,password_version=excluded.password_version,
 session_digest=excluded.session_digest,expires_at=excluded.expires_at;
 return true;
end $$;
create function web_passkey_registration_pending(p_token text,p_challenge uuid)
returns table(actor uuid,challenge text,origin text,rp_id text)
language sql security definer set search_path from current as $$
 select c.actor,c.challenge,c.origin,c.rp_id from passkey_challenges c join accounts a on a.id=c.actor
 where c.id=p_challenge and c.purpose='register' and c.expires_at>clock_timestamp()
 and c.session_digest=p_token and c.actor=web_mfa_context(p_token) and a.active
 and c.password_version=encode(sha256(convert_to(a.password,'UTF8')),'hex')
 and web_mfa_actor_enrolled(c.actor)
$$;
create function web_passkey_register_finish(p_token text,p_challenge uuid,p_credential text,
 p_public bytea,p_counter bigint,p_transports text[],p_backed_up boolean) returns boolean
language plpgsql security definer set search_path from current as $$
declare who uuid:=web_mfa_context(p_token); name text;
begin
 perform 1 from accounts where id=who and active for update;
 if not found or web_mfa_context(p_token) is distinct from who or not web_mfa_actor_enrolled(who) then return false; end if;
 if (select count(*) from account_passkeys where actor=who)>=8 then return false; end if;
 delete from passkey_challenges c using accounts a where c.id=p_challenge and c.actor=who
 and a.id=who and c.password_version=encode(sha256(convert_to(a.password,'UTF8')),'hex')
 and c.purpose='register' and c.session_digest=p_token and c.expires_at>clock_timestamp()
 returning c.label into name;
 if not found then return false; end if;
 insert into account_passkeys(credential_id,actor,public_key,counter,transports,label,backed_up)
 values(p_credential,who,p_public,p_counter,p_transports,name,p_backed_up);
 return true;
end $$;
create function web_passkey_login_record(p_challenge uuid,p_credential text)
returns table(actor uuid,challenge text,origin text,rp_id text,public_key bytea,counter bigint,transports text[])
language sql security definer set search_path from current as $$
 select c.actor,c.challenge,c.origin,c.rp_id,k.public_key,k.counter,k.transports
 from passkey_challenges c join accounts a on a.id=c.actor
 join account_passkeys k on k.actor=c.actor and k.credential_id=p_credential
 where c.id=p_challenge and c.purpose='login' and c.expires_at>clock_timestamp() and a.active
 and c.password_version=encode(sha256(convert_to(a.password,'UTF8')),'hex')
 and web_mfa_actor_enrolled(c.actor) for share of a
$$;
create function web_passkey_login_finish(p_challenge uuid,p_credential text,p_old bigint,p_new bigint,p_backed_up boolean)
returns uuid language plpgsql security definer set search_path from current as $$
declare who uuid;
begin
 -- Authenticate only a live challenge for this credential/account/password version.
 select r.actor into who from web_passkey_login_record(p_challenge,p_credential) r;
 if who is null then return null; end if;
 delete from passkey_challenges c where c.id=p_challenge and c.actor=who and c.purpose='login' and c.expires_at>clock_timestamp();
 if not found then return null; end if;
 update account_passkeys k set counter=p_new,backed_up=p_backed_up,last_used_at=clock_timestamp()
 where k.actor=who and k.credential_id=p_credential and k.counter=p_old
 and (p_new>p_old or (p_old=0 and p_new=0));
 if not found then return null; end if;
 return who;
end $$;
create function web_passkey_revoke(p_token text,p_credential text) returns boolean
language plpgsql security definer set search_path from current as $$
declare who uuid:=web_mfa_context(p_token);
begin
 if who is null or not web_mfa_actor_enrolled(who) then return false; end if;
 delete from account_passkeys where actor=who and credential_id=p_credential;
 if not found then return false; end if;
 delete from passkey_challenges where actor=who;
 delete from sessions using memberships m where member=m.id and m.actor=who;
 return true;
end $$;

-- Every new privileged function inherits the same pinned path and explicit ACL.
do $$
declare s text:=current_schema(); f record;
begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname=s and p.prosecdef and (p.proname like 'web_passkey_%' or p.proname in ('web_mfa_actor_enrolled','web_mfa_actor_critical'))
 loop
  execute format('alter function %I.%I(%s) set search_path to pg_catalog, %I, pg_temp',s,f.proname,f.args,s);
  execute format('revoke all on function %I.%I(%s) from public,syswork_runtime',s,f.proname,f.args);
 end loop;
end $$;
grant execute on function web_mfa_actor_enrolled(uuid),web_mfa_actor_critical(uuid),
 web_passkey_list(text),web_passkey_credentials(uuid,text),
 web_passkey_challenge_begin(uuid,text,text,uuid,text,text,text,text,text),
 web_passkey_registration_pending(text,uuid),web_passkey_register_finish(text,uuid,text,bytea,bigint,text[],boolean),
 web_passkey_login_record(uuid,text),web_passkey_login_finish(uuid,text,bigint,bigint,boolean),web_passkey_revoke(text,text)
 to syswork_identity;

-- Nenhum dos dois pools pode consultar o contexto anterior sem a política MFA.
alter function session_context(text) rename to identity_context_internal;
revoke all on function identity_context_internal(text) from public,syswork_runtime,syswork_identity;
create function session_context(p_token text,require_critical boolean) returns table(
 member uuid,tenant uuid,branch uuid,actor uuid,role text,name text,org text,unit text,
 timezone text,segment text,expires_at timestamptz)
language sql security definer set search_path from current as $$
 select c.* from identity_context_internal(p_token) c
 join sessions s on s.token=p_token and s.member=c.member
 where web_mfa_session_valid(p_token) and
   (not require_critical or s.mfa_verified_at is not null or not web_mfa_actor_critical(c.actor))
$$;
do $$ begin
 execute format('alter function %I.session_context(text,boolean) set search_path to pg_catalog, %I, pg_temp',
   current_schema(),current_schema());
end $$;
revoke all on function session_context(text,boolean) from public;
grant execute on function session_context(text,boolean) to syswork_runtime,syswork_identity;
