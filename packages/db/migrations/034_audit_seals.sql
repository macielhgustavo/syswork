-- An independently readable, append-only digest ledger. Retention deletions
-- append tombstones; the ledger deliberately contains no event details.
do $$ begin
 if not exists(select from pg_roles where rolname='syswork_audit_reader') then
  create role syswork_audit_reader nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
 end if;
 if exists(select from pg_roles where rolname='syswork_audit_reader' and
 (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication)) then
  raise exception 'unsafe audit reader role';
 end if;
 execute format('grant usage on schema %I to syswork_audit_reader',current_schema());
end $$;
create table audit_heads(
 tenant uuid not null, branch uuid not null, seq bigint not null check(seq>=0),
 head_hash text not null check(head_hash ~ '^[a-f0-9]{64}$'), primary key(tenant,branch)
);
create table audit_seals(
 tenant uuid not null,branch uuid not null,seq bigint not null,event_id uuid not null,
 operation text not null check(operation in ('I','D')), row_hash text not null,previous_hash text not null,
 seal_hash text not null, primary key(tenant,branch,seq),
 check(row_hash ~ '^[a-f0-9]{64}$' and previous_hash ~ '^[a-f0-9]{64}$' and seal_hash ~ '^[a-f0-9]{64}$'),
 unique(tenant,branch,event_id,operation)
);
create function security_audit_row_hash(p audit) returns text language sql stable set timezone='UTC'
as $$ select encode(sha256(convert_to(to_jsonb(p)::text,'UTF8')),'hex') $$;
create function security_audit_hash(p_tenant uuid,p_branch uuid,p_seq bigint,p_event uuid,p_op text,p_row text,p_previous text)
returns text language sql immutable as $$
 select encode(sha256(convert_to(concat_ws('|','SW-AUDIT-1',p_tenant,p_branch,p_seq,p_event,p_op,p_row,p_previous),'UTF8')),'hex')
$$;
create function security_audit_append(p audit,p_op text) returns void
language plpgsql security definer set search_path from current as $$
declare h audit_heads%rowtype; rh text; sh text;
begin
 insert into audit_heads values(p.tenant,p.branch,0,repeat('0',64)) on conflict do nothing;
 select * into h from audit_heads where tenant=p.tenant and branch=p.branch for update;
 rh:=security_audit_row_hash(p);
 sh:=security_audit_hash(p.tenant,p.branch,h.seq+1,p.id,p_op,rh,h.head_hash);
 insert into audit_seals values(p.tenant,p.branch,h.seq+1,p.id,p_op,rh,h.head_hash,sh);
 update audit_heads set seq=h.seq+1,head_hash=sh where tenant=p.tenant and branch=p.branch;
end $$;
create function security_audit_trigger() returns trigger language plpgsql security definer set search_path from current as $$
begin
 if tg_op='INSERT' then perform security_audit_append(new,'I'); return new; end if;
 if tg_op='DELETE' then perform security_audit_append(old,'D'); return old; end if;
 raise exception 'audit history is immutable' using errcode='42501';
end $$;
-- Owner only, for a one-time migration backfill and the integrity verifier.
create policy audit_integrity_owner on audit to current_user using(true) with check(true);
do $$ declare t text; begin
 foreach t in array array['audit_heads','audit_seals'] loop
  execute format('alter table %I enable row level security',t);
  execute format('alter table %I force row level security',t);
  execute format('create policy seal_owner on %I to current_user using(true) with check(true)',t);
  execute format('create policy seal_reader on %I for select to syswork_audit_reader using(true)',t);
  execute format('revoke all on %I from public,syswork_runtime',t);
  execute format('grant select on %I to syswork_audit_reader',t);
 end loop;
end $$;
-- Deterministic baseline of events retained at migration time. Earlier
-- deletions are not reconstructible; they are outside the chain's guarantee.
do $$ declare r audit%rowtype; begin
 for r in select * from audit order by tenant,branch,at,id loop
  perform security_audit_append(r,'I');
 end loop;
end $$;
create trigger audit_integrity after insert or update or delete on audit
for each row execute function security_audit_trigger();
create function security_audit_verify()
returns table(tenant uuid,branch uuid,events bigint,head_hash text,issues bigint)
language sql security definer set search_path from current as $$
 with links as (
  select s.*,row_number() over(partition by s.tenant,s.branch order by s.seq) expected,
   coalesce(lag(s.seal_hash) over(partition by s.tenant,s.branch order by s.seq),repeat('0',64)) prior
  from audit_seals s
 ), counts as (
  select l.tenant,l.branch,count(*) total,count(*) filter(where l.seq<>l.expected or l.previous_hash<>l.prior
   or l.seal_hash<>security_audit_hash(l.tenant,l.branch,l.seq,l.event_id,l.operation,l.row_hash,l.previous_hash)) bad,
   (array_agg(l.seal_hash order by l.seq desc))[1] last_hash
  from links l group by l.tenant,l.branch
 ), records as (
  select coalesce(i.tenant,a.tenant) tenant,coalesce(i.branch,a.branch) branch,
   count(*) filter(where i.event_id is null or
    (d.event_id is null and (a.id is null or i.row_hash<>security_audit_row_hash(a))) or
    (d.event_id is not null and (a.id is not null or d.row_hash<>i.row_hash or d.seq<=i.seq))) bad
  from (select * from audit_seals where operation='I') i
  full join audit a on (a.tenant,a.branch,a.id)=(i.tenant,i.branch,i.event_id)
  left join audit_seals d on (d.tenant,d.branch,d.event_id)=(i.tenant,i.branch,i.event_id) and d.operation='D'
  group by 1,2
 ), orphan_deletes as (
  select d.tenant,d.branch,count(*) bad from audit_seals d where d.operation='D'
   and not exists(select 1 from audit_seals i where (i.tenant,i.branch,i.event_id)=(d.tenant,d.branch,d.event_id) and i.operation='I') group by 1,2
 ), scopes as (
  select h.tenant,h.branch from audit_heads h union select c.tenant,c.branch from counts c union select r.tenant,r.branch from records r
 )
 select s.tenant,s.branch,coalesce(c.total,0),coalesce(h.head_hash,''),coalesce(c.bad,0)+coalesce(r.bad,0)+coalesce(d.bad,0)+
 case when h.seq is null or h.seq<>coalesce(c.total,0) or h.head_hash<>coalesce(c.last_hash,repeat('0',64)) then 1 else 0 end
 from scopes s left join audit_heads h using(tenant,branch) left join counts c using(tenant,branch)
 left join records r using(tenant,branch) left join orphan_deletes d using(tenant,branch)
$$;
do $$
declare s text:=current_schema(); f record;
begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p
 join pg_namespace n on n.oid=p.pronamespace where n.nspname=s and p.proname like 'security_audit_%'
 loop
 execute format('alter function %I.%I(%s) set search_path to pg_catalog,%I,pg_temp',s,f.proname,f.args,s);
 execute format('revoke all on function %I.%I(%s) from public,syswork_runtime,syswork_audit_reader',s,f.proname,f.args);
 end loop;
end $$;
grant execute on function security_audit_verify() to syswork_audit_reader;
