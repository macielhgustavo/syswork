create table policies(
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 discount_bps int not null default 10000 check(discount_bps between 0 and 10000),
 require_km boolean not null default false,require_photo boolean not null default false,require_method boolean not null default false,
 timezone text not null default 'America/Sao_Paulo', methods text[] not null default array['Pix','Dinheiro','Cartão','Transferência'],
 primary key(tenant,branch),foreign key(tenant,branch) references branches(tenant,id)
);
alter table policies enable row level security;
alter table policies force row level security;
create policy branch_scope on policies using (tenant=nullif(current_setting('app.tenant',true),'')::uuid and branch=nullif(current_setting('app.branch',true),'')::uuid) with check(tenant=nullif(current_setting('app.tenant',true),'')::uuid and branch=nullif(current_setting('app.branch',true),'')::uuid);
grant select,insert,update on policies to syswork_runtime;
grant insert on organizations,branches to syswork_runtime;
