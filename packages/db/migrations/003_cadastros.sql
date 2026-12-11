create table contacts(
 id uuid primary key default gen_random_uuid(),tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 customer uuid not null,name text not null,contact text not null default '',active boolean not null default true,unique(tenant,branch,id),foreign key(tenant,branch,customer) references customers(tenant,branch,id)
);
create unique index contact_per_customer on contacts(tenant,branch,customer,lower(name));
create table fleets(
 id uuid primary key default gen_random_uuid(),tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,customer uuid not null,name text not null,active boolean not null default true,unique(tenant,branch,id),unique(tenant,branch,customer,id), foreign key(tenant,branch,customer) references customers(tenant,branch,id)
);
create unique index fleet_per_customer on fleets(tenant,branch,customer,lower(name));
alter table vehicles add fleet_id uuid;
insert into fleets(tenant,branch,customer,name) select distinct tenant,branch,customer,trim(fleet) from vehicles where trim(fleet)<>'' on conflict do nothing;
update vehicles v set fleet_id=f.id from fleets f where f.tenant=v.tenant and f.branch=v.branch and f.customer=v.customer and lower(f.name)=lower(trim(v.fleet));
alter table vehicles add foreign key(tenant,branch,customer,fleet_id) references fleets(tenant,branch,customer,id);
create table service_prices(id uuid primary key default gen_random_uuid(),tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,service uuid not null,previous int,price int not null check(price>=0),actor uuid references accounts,at timestamptz not null default now(),foreign key(tenant,branch,service) references services(tenant,branch,id));
insert into service_prices(tenant,branch,service,price) select tenant,branch,id,price from services;
do $$ declare tbl text; begin foreach tbl in array array['contacts','fleets','service_prices'] loop
execute format('alter table %I enable row level security',tbl);execute format('alter table %I force row level security',tbl);
execute format('create policy branch_scope on %I using (tenant=nullif(current_setting(''app.tenant'',true),'''')::uuid and branch=nullif(current_setting(''app.branch'',true),'''')::uuid) with check(tenant=nullif(current_setting(''app.tenant'',true),'''')::uuid and branch=nullif(current_setting(''app.branch'',true),'''')::uuid)',tbl);
end loop;end $$;
grant select,insert,update on contacts,fleets to syswork_runtime;
grant select,insert on service_prices to syswork_runtime;
create function record_service_price() returns trigger language plpgsql as $$ begin
 if TG_OP='INSERT' or old.price is distinct from new.price then
 insert into service_prices(tenant,branch,service,previous,price,actor) values(new.tenant,new.branch,new.id,case when TG_OP='UPDATE' then old.price end,new.price,nullif(current_setting('app.actor',true),'')::uuid);
 end if;return new;end $$;
create trigger service_price_changes after insert or update of price on services for each row execute function record_service_price();
