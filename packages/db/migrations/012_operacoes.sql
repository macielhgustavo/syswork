-- O perfil é derivado do vínculo ativo no contexto transacional.
create function op_role(org uuid,unit_id uuid) returns text language sql stable security invoker set search_path from current as $$
 select m.role::text from memberships m join accounts u on u.id=m.actor and u.active
 join organizations o on o.id=m.tenant and o.active and o.segment='transportadora'
 join branches b on b.id=m.branch and b.tenant=m.tenant and b.active
 where m.active and m.tenant=org and m.branch=unit_id
 and org=nullif(current_setting('app.tenant',true),'')::uuid
 and unit_id=nullif(current_setting('app.branch',true),'')::uuid
 and m.actor=nullif(current_setting('app.actor',true),'')::uuid
$$;
revoke all on function op_role(uuid,uuid) from public;
grant execute on function op_role(uuid,uuid) to syswork_runtime;

create table fleet_drivers(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id), foreign key(tenant,branch) references branches(tenant,id),
 name text not null, operator uuid, license bytea not null, suffix text not null, fingerprint text not null,
 category text not null, expires date not null, availability text not null check(availability in ('disponivel','afastado','inativo')),
 version int not null default 1, unique(tenant,branch,fingerprint),unique(tenant,branch,operator),
 foreign key(tenant,branch,operator) references memberships(tenant,branch,actor)
);
alter table fleet_drivers enable row level security;
alter table fleet_drivers force row level security;
create policy visible on fleet_drivers for select using (op_role(tenant,branch) in ('admin','gestor_frota'));
create policy creation on fleet_drivers for insert with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant select,insert on fleet_drivers to syswork_runtime;
create policy changes on fleet_drivers for update using (op_role(tenant,branch) in ('admin','gestor_frota')) with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant update(name,operator,license,suffix,fingerprint,category,expires,availability,version) on fleet_drivers to syswork_runtime;

create table fleet_shifts(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id), foreign key(tenant,branch) references branches(tenant,id),
 driver uuid not null, operator uuid, driver_name text not null, vehicle uuid not null, plate text not null,
 ended timestamptz,check(ended is null or ended>=at),
 foreign key(tenant,branch,driver) references fleet_drivers(tenant,branch,id),
 foreign key(tenant,branch,vehicle) references vehicles(tenant,branch,id),
 foreign key(tenant,branch,operator) references memberships(tenant,branch,actor)
);
alter table fleet_shifts enable row level security;
alter table fleet_shifts force row level security;
create policy visible on fleet_shifts for select using (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='motorista' and operator=nullif(current_setting('app.actor',true),'')::uuid));
create policy creation on fleet_shifts for insert with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant select,insert on fleet_shifts to syswork_runtime;
create policy changes on fleet_shifts for update using (op_role(tenant,branch) in ('admin','gestor_frota')) with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant update(ended) on fleet_shifts to syswork_runtime;

create unique index shift_driver on fleet_shifts(tenant,branch,driver) where ended is null;
create unique index shift_vehicle on fleet_shifts(tenant,branch,vehicle) where ended is null;
create table check_templates(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id), foreign key(tenant,branch) references branches(tenant,id),
 series uuid not null, version int not null, name text not null, phase text not null check(phase in ('pre','pos')),
 questions jsonb not null, unique(tenant,branch,series,version)
);
alter table check_templates enable row level security;
alter table check_templates force row level security;
create policy visible on check_templates for select using (op_role(tenant,branch) in ('admin','gestor_frota') or op_role(tenant,branch)='motorista');
create policy creation on check_templates for insert with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant select,insert on check_templates to syswork_runtime;

create table fleet_checks(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id), foreign key(tenant,branch) references branches(tenant,id),
 shift uuid not null, series uuid not null, template uuid not null, operator uuid not null, observed timestamptz not null,
 answers jsonb not null, issue text not null, severity text not null, photo bytea,
 decision text check(decision in ('aprovada','rejeitada')),reviewer uuid, reviewed timestamptz, note text,
 unique(tenant,branch,shift,series),
 foreign key(tenant,branch,shift) references fleet_shifts(tenant,branch,id),
 foreign key(tenant,branch,template) references check_templates(tenant,branch,id),
 foreign key(tenant,branch,operator) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,reviewer) references memberships(tenant,branch,actor)
);
alter table fleet_checks enable row level security;
alter table fleet_checks force row level security;
create policy visible on fleet_checks for select using (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='motorista' and operator=nullif(current_setting('app.actor',true),'')::uuid));
create policy creation on fleet_checks for insert with check (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='motorista' and operator=nullif(current_setting('app.actor',true),'')::uuid));
grant select,insert on fleet_checks to syswork_runtime;
create policy changes on fleet_checks for update using (op_role(tenant,branch) in ('admin','gestor_frota')) with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant update(decision,reviewer,reviewed,note) on fleet_checks to syswork_runtime;

create table maintenance_services(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id), foreign key(tenant,branch) references branches(tenant,id),
 name text not null, unique(tenant,branch,name)
);
alter table maintenance_services enable row level security;
alter table maintenance_services force row level security;
create policy visible on maintenance_services for select using (op_role(tenant,branch) in ('admin','gestor_frota'));
create policy creation on maintenance_services for insert with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant select,insert on maintenance_services to syswork_runtime;

create table maintenance_plans(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id), foreign key(tenant,branch) references branches(tenant,id),
 vehicle uuid not null, service uuid not null, interval_km int, interval_days int,
 due_km int, due_date date,cycle int not null default 1,check(due_km is not null or due_date is not null),
 unique(tenant,branch,vehicle,service),
 foreign key(tenant,branch,vehicle) references vehicles(tenant,branch,id),
 foreign key(tenant,branch,service) references maintenance_services(tenant,branch,id)
);
alter table maintenance_plans enable row level security;
alter table maintenance_plans force row level security;
create policy visible on maintenance_plans for select using (op_role(tenant,branch) in ('admin','gestor_frota'));
create policy creation on maintenance_plans for insert with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant select,insert on maintenance_plans to syswork_runtime;
create policy changes on maintenance_plans for update using (op_role(tenant,branch) in ('admin','gestor_frota')) with check (op_role(tenant,branch) in ('admin','gestor_frota'));
grant update(due_km,due_date,cycle) on maintenance_plans to syswork_runtime;

create table maintenance_orders(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id), foreign key(tenant,branch) references branches(tenant,id),
 vehicle uuid not null,plate text not null,title text not null, severity text not null check(severity in ('baixa','media','critica')),
 inspection uuid unique, operator uuid, plan uuid, cycle int, scheduled date not null,
 assignee uuid, status text not null default 'aberta' check(status in ('aberta','entrada','execucao','revisao','concluida')),
 version int not null default 1, entered timestamptz, started timestamptz, finished timestamptz, report text,
 lines jsonb not null default '[]', cost bigint not null default 0 check(cost>=0),
 unique(tenant,branch,plan,cycle),check((plan is null)=(cycle is null)),
 foreign key(tenant,branch,vehicle) references vehicles(tenant,branch,id),
 foreign key(tenant,branch,inspection) references fleet_checks(tenant,branch,id),
 foreign key(tenant,branch,operator) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,plan) references maintenance_plans(tenant,branch,id),
 foreign key(tenant,branch,assignee) references memberships(tenant,branch,actor)
);
alter table maintenance_orders enable row level security;
alter table maintenance_orders force row level security;
create policy visible on maintenance_orders for select using (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='motorista' and operator=nullif(current_setting('app.actor',true),'')::uuid) or (op_role(tenant,branch)='tecnico_frota' and assignee=nullif(current_setting('app.actor',true),'')::uuid) or op_role(tenant,branch)='financeiro');
create policy creation on maintenance_orders for insert with check (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='motorista' and operator=nullif(current_setting('app.actor',true),'')::uuid) and inspection is not null);
grant select,insert on maintenance_orders to syswork_runtime;
create policy changes on maintenance_orders for update using (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='tecnico_frota' and assignee=nullif(current_setting('app.actor',true),'')::uuid)) with check (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='tecnico_frota' and assignee=nullif(current_setting('app.actor',true),'')::uuid));
grant update(assignee,status,version,entered,started,finished,report,lines,cost) on maintenance_orders to syswork_runtime;

create index orders_waiting on maintenance_orders(tenant,branch,vehicle) where status<>'concluida';
