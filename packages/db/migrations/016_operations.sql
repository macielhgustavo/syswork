alter type member_role add value 'comprador';
alter type member_role add value 'almoxarife';

create table bi_routes(
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 id uuid primary key default gen_random_uuid(), code text not null,
 destination text not null check(destination in ('todos','admin','gestor_frota','individual')),
 recipient uuid, check((destination='individual')=(recipient is not null)),
 unique(tenant,branch,code), foreign key(tenant,branch) references branches(tenant,id),
 foreign key(tenant,branch,recipient) references memberships(tenant,branch,actor)
);
alter table bi_routes enable row level security;
alter table bi_routes force row level security;
create policy visible on bi_routes for select using(op_role(tenant,branch) in ('admin','gestor_frota'));
create policy routing on bi_routes for all using(op_role(tenant,branch)='admin');
grant select,insert,update(destination,recipient) on bi_routes to syswork_runtime;

create table bi_jobs(
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 actor uuid not null default current_setting('app.actor')::uuid,
 id uuid primary key default gen_random_uuid(), due timestamptz not null default now(),
 failures integer not null default 0, last_success timestamptz, unique(tenant,branch,actor),
 foreign key(tenant,branch,actor) references memberships(tenant,branch,actor)
);
alter table bi_jobs enable row level security;
alter table bi_jobs force row level security;
create policy personal on bi_jobs using(actor=current_setting('app.actor')::uuid and op_role(tenant,branch) in ('admin','gestor_frota'));
grant select,insert,update(due,failures,last_success) on bi_jobs to syswork_runtime;
create index bi_feed on bi_inbox(tenant,branch,actor,(resolved is not null),priority,created desc,id desc);
create index bi_stock_feed on stock_entries(tenant,branch,item,depot,at desc,id desc);
create index bi_recent on audit(tenant,branch,actor,at desc) where action like 'intelligence.%';

alter table fuel_logs drop constraint fuel_logs_state_check;
alter table fuel_logs add constraint fuel_logs_state_check check(state in ('pendente','aprovado','rejeitado','conciliado','estornado'));
drop index fuel_document;
create unique index fuel_document on fuel_logs(tenant,branch,lower(supplier),lower(receipt)) where state not in ('rejeitado','estornado');
create table fuel_reversals(
 tenant uuid not null default current_setting('app.tenant')::uuid,
 branch uuid not null default current_setting('app.branch')::uuid,
 actor uuid not null default current_setting('app.actor')::uuid,
 id uuid primary key default gen_random_uuid(), at timestamptz not null default clock_timestamp(),
 original uuid not null unique, cents integer not null check(cents<0), ml integer not null check(ml<0),
 reason text not null check(length(trim(reason)) between 5 and 300),
 foreign key(tenant,branch,actor) references memberships(tenant,branch,actor),
 foreign key(tenant,branch,original) references fuel_logs(tenant,branch,id)
);
alter table fuel_reversals enable row level security;
alter table fuel_reversals force row level security;
create policy visible on fuel_reversals for select using(op_role(tenant,branch) in ('admin','gestor_frota','financeiro'));
create policy creation on fuel_reversals for insert with check(actor=current_setting('app.actor')::uuid and op_role(tenant,branch) in ('admin','gestor_frota')
 and exists(select from fuel_logs f where f.id=original and f.state='conciliado' and f.cents=-fuel_reversals.cents and f.ml=-fuel_reversals.ml));
grant select,insert on fuel_reversals to syswork_runtime;
create policy supply_staff on materials for select using(op_role(tenant,branch) in ('comprador','almoxarife'));
create policy supply_staff on depots for select using(op_role(tenant,branch) in ('comprador','almoxarife'));
create policy supply_staff on vendors for select using(op_role(tenant,branch) in ('comprador','almoxarife'));
create policy supply_staff on purchases for select using(op_role(tenant,branch) in ('comprador','almoxarife'));
create policy supply_staff on stock_entries for select using(op_role(tenant,branch) in ('comprador','almoxarife'));
create policy buyer on vendors for insert with check(op_role(tenant,branch)='comprador' and author=current_setting('app.actor')::uuid);
create policy requester on purchases for insert with check(op_role(tenant,branch)='comprador' and author=current_setting('app.actor')::uuid and not approved and received=0);
create policy delivery on purchases for update using(op_role(tenant,branch)='almoxarife' and approved) with check(approved and op_role(tenant,branch)='almoxarife');
create policy receipt on stock_entries for insert with check(op_role(tenant,branch)='almoxarife' and author=current_setting('app.actor')::uuid and kind='receive' and work is null and exists(select from purchases p where p.id=purchase and p.approved and p.item=stock_entries.item and p.depot=stock_entries.depot and p.cents=stock_entries.cents));
