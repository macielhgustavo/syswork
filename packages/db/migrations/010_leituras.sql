alter table tire_inspections add column observed_at timestamptz;
alter table odometer_readings add column observed_at timestamptz;
create table fleet_conflicts(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 actor uuid not null references accounts,
 reading jsonb not null,
 issue text not null,
 at timestamptz not null default clock_timestamp(),
 resolution jsonb, reviewer uuid references accounts, resolved_at timestamptz,
 foreign key(tenant,branch) references branches(tenant,id),
 check ((resolution is null)=(reviewer is null) and (reviewer is null)=(resolved_at is null))
);
alter table fleet_conflicts enable row level security;
alter table fleet_conflicts force row level security;
create policy conflict_read on fleet_conflicts for select using (fleet_branch(tenant,branch));
create policy conflict_insert on fleet_conflicts for insert with check (
 fleet_branch(tenant,branch) and actor=nullif(current_setting('app.actor',true),'')::uuid
 and resolution is null);
create policy conflict_review on fleet_conflicts for update
 using (fleet_branch(tenant,branch) and resolution is null)
 with check (fleet_branch(tenant,branch) and reviewer=nullif(current_setting('app.actor',true),'')::uuid
   and exists(select 1 from memberships m where m.actor=reviewer and m.tenant=fleet_conflicts.tenant
    and m.branch=fleet_conflicts.branch and m.active and m.role='gestor_frota'));
grant select, insert, update(resolution,reviewer,resolved_at) on fleet_conflicts to syswork_runtime;
