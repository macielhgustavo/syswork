create table excel_configuration(
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 mapping jsonb not null,updated_at timestamptz not null default now(),primary key(tenant,branch),foreign key(tenant,branch) references branches(tenant,id)
);
alter table excel_configuration enable row level security;
alter table excel_configuration force row level security;
create policy branch_scope on excel_configuration using (tenant=nullif(current_setting('app.tenant',true),'')::uuid and branch=nullif(current_setting('app.branch',true),'')::uuid) with check(tenant=nullif(current_setting('app.tenant',true),'')::uuid and branch=nullif(current_setting('app.branch',true),'')::uuid);
grant select,insert,update on excel_configuration to syswork_runtime;
