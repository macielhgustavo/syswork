
create table fuel_logs(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 author uuid not null default nullif(current_setting('app.actor',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id),
 foreign key(tenant,branch,author) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,shift) references fleet_shifts(tenant,branch,id),
 foreign key(tenant,branch,vehicle) references vehicles(tenant,branch,id),
 shift uuid not null,vehicle uuid not null,plate text not null,observed timestamptz not null,
 km integer not null check(km>=0),ml integer not null check(ml>0),cents integer not null check(cents>0),
 supplier text not null,receipt text not null,photo bytea,full_tank boolean not null,
 state text not null default 'pendente' check(state in ('pendente','aprovado','rejeitado','conciliado'))
);
alter table fuel_logs enable row level security;
alter table fuel_logs force row level security;
create policy visible on fuel_logs for select using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro') or (op_role(tenant,branch)='motorista' and author=nullif(current_setting('app.actor',true),'')::uuid));
create policy creation on fuel_logs for insert with check(author=nullif(current_setting('app.actor',true),'')::uuid and (op_role(tenant,branch) in ('admin','gestor_frota') or (op_role(tenant,branch)='motorista' and author=nullif(current_setting('app.actor',true),'')::uuid)));
grant select,insert on fuel_logs to syswork_runtime;
create unique index fuel_document on fuel_logs(tenant,branch,lower(supplier),lower(receipt)) where state<>'rejeitado';
create index fuel_time on fuel_logs(tenant,branch,vehicle,observed);
create policy decision on fuel_logs for update using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
grant update(state) on fuel_logs to syswork_runtime;

create table vendors(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 author uuid not null default nullif(current_setting('app.actor',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id),
 foreign key(tenant,branch,author) references memberships(tenant,branch,actor),
 name text not null, unique(tenant,branch,name)
);
alter table vendors enable row level security;
alter table vendors force row level security;
create policy visible on vendors for select using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
create policy creation on vendors for insert with check(author=nullif(current_setting('app.actor',true),'')::uuid and (op_role(tenant,branch) in ('admin','gestor_frota')));
grant select,insert on vendors to syswork_runtime;

create table depots(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 author uuid not null default nullif(current_setting('app.actor',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id),
 foreign key(tenant,branch,author) references memberships(tenant,branch,actor),
 name text not null, unique(tenant,branch,name)
);
alter table depots enable row level security;
alter table depots force row level security;
create policy visible on depots for select using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
create policy creation on depots for insert with check(author=nullif(current_setting('app.actor',true),'')::uuid and (op_role(tenant,branch) in ('admin','gestor_frota')));
grant select,insert on depots to syswork_runtime;

create table materials(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 author uuid not null default nullif(current_setting('app.actor',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id),
 foreign key(tenant,branch,author) references memberships(tenant,branch,actor),
 name text not null, unique(tenant,branch,name), category text not null check(category in ('peca','insumo','produto')),minimum integer not null check(minimum>=0)
);
alter table materials enable row level security;
alter table materials force row level security;
create policy visible on materials for select using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
create policy creation on materials for insert with check(author=nullif(current_setting('app.actor',true),'')::uuid and (op_role(tenant,branch) in ('admin','gestor_frota')));
grant select,insert on materials to syswork_runtime;

create table purchases(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 author uuid not null default nullif(current_setting('app.actor',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id),
 foreign key(tenant,branch,author) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,item) references materials(tenant,branch,id),
 foreign key(tenant,branch,depot) references depots(tenant,branch,id),
 foreign key(tenant,branch,vendor) references vendors(tenant,branch,id),
 item uuid not null,depot uuid not null,vendor uuid not null,qty integer not null check(qty>0),
 cents integer not null check(cents>0),approved boolean not null default false,
 received integer not null default 0 check(received between 0 and qty and (approved or received=0))
);
alter table purchases enable row level security;
alter table purchases force row level security;
create policy visible on purchases for select using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
create policy creation on purchases for insert with check(author=nullif(current_setting('app.actor',true),'')::uuid and (op_role(tenant,branch) in ('admin','gestor_frota')));
grant select,insert on purchases to syswork_runtime;
create policy decision on purchases for update using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
grant update(approved,received) on purchases to syswork_runtime;

create table stock_entries(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 author uuid not null default nullif(current_setting('app.actor',true),'')::uuid,
 at timestamptz not null default clock_timestamp(),
 unique(tenant,branch,id),
 foreign key(tenant,branch,author) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,item) references materials(tenant,branch,id),
 foreign key(tenant,branch,depot) references depots(tenant,branch,id),
 foreign key(tenant,branch,purchase) references purchases(tenant,branch,id),
 foreign key(tenant,branch,work) references maintenance_orders(tenant,branch,id),
 item uuid not null,depot uuid not null,purchase uuid,work uuid,
 kind text not null check(kind in ('in','receive','out','reserve','consume','release')),
 qty integer not null,held integer not null,cents integer,
 check((kind in ('in','receive') and qty>0 and held=0) or
       (kind='out' and qty<0 and held=0) or
       (kind='reserve' and qty=0 and held>0 and work is not null) or
       (kind='release' and qty=0 and held<0 and work is not null) or
       (kind='consume' and work is not null and held=qty and qty<0)),
 check((kind='receive')=(purchase is not null)),
 check((qty=0)=(cents is null) and cents>0)
);
alter table stock_entries enable row level security;
alter table stock_entries force row level security;
create policy visible on stock_entries for select using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
create policy creation on stock_entries for insert with check(author=nullif(current_setting('app.actor',true),'')::uuid and (op_role(tenant,branch) in ('admin','gestor_frota')));
grant select,insert on stock_entries to syswork_runtime;
create index stock_balance on stock_entries(tenant,branch,item,depot,work);
