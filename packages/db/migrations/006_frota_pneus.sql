-- Fase 1 · vertical transportadora: segmento, papéis, frota própria, pneus, movimentações, aferições e consentimento de benchmark.
alter type member_role add value if not exists 'gestor_frota';
alter type member_role add value if not exists 'borracheiro';
alter type member_role add value if not exists 'motorista';

alter table organizations add segment text not null default 'oficina' check(segment in('oficina','transportadora'));

-- Consentimento para o benchmark neutro (Fase 4). Sem ele, nenhum dado da empresa entra em agregados.
create table benchmark_consents(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid references organizations,
 terms_version text not null check(length(terms_version) between 1 and 20),
 accepted_by uuid not null references accounts,
 accepted_at timestamptz not null default now(),
 revoked_at timestamptz,
 check(revoked_at is null or revoked_at>=accepted_at));
create unique index benchmark_consent_active on benchmark_consents(tenant) where revoked_at is null;

-- Catálogo global normalizado: sem tenant, sem dado pessoal. Base comum para comparar marcas, modelos e recapadoras.
create table tire_brands(id uuid primary key default gen_random_uuid(),name text not null check(length(trim(name)) between 1 and 60));
create unique index tire_brands_name on tire_brands(lower(trim(name)));
create table tire_models(id uuid primary key default gen_random_uuid(),brand uuid not null references tire_brands,name text not null check(length(trim(name)) between 1 and 80));
create unique index tire_models_name on tire_models(brand,lower(trim(name)));
create table tire_sizes(id uuid primary key default gen_random_uuid(),name text not null check(name ~ '^[0-9]{3}/[0-9]{2} ?R[0-9]{2}(\.[0-9])?$'));
create unique index tire_sizes_name on tire_sizes(upper(replace(name,' ','')));
create table retreaders(id uuid primary key default gen_random_uuid(),name text not null check(length(trim(name)) between 1 and 80));
create unique index retreaders_name on retreaders(lower(trim(name)));

-- Veículos de frota própria reutilizam a tabela de veículos das oficinas.
alter table vehicles alter customer drop not null;
alter table vehicles
 add ownership text not null default 'cliente' check(ownership in('cliente','propria')),
 add kind text check(kind in('cavalo','carreta','truck')),
 add axle_layout text check(axle_layout ~ '^[a-z0-9_]{3,30}$'),
 add spares smallint not null default 0 check(spares between 0 and 2),
 add odometer_km int check(odometer_km between 0 and 10000000),
 add brand text not null default '' check(length(brand)<=60),
 add year smallint check(year between 1950 and 2100),
 add version int not null default 1 check(version>0),
 add unique(tenant,id),
 add check((ownership='cliente' and customer is not null) or (ownership='propria' and customer is null and kind is not null and axle_layout is not null));
create unique index vehicles_own_plate on vehicles(tenant,plate) where ownership='propria';
-- Frota própria é visível na empresa inteira; veículos de cliente das oficinas continuam restritos à filial.
create policy fleet_scope on vehicles
 using (ownership='propria' and tenant=nullif(current_setting('app.tenant',true),'')::uuid)
 with check (ownership='propria' and tenant=nullif(current_setting('app.tenant',true),'')::uuid);

create table odometer_readings(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 vehicle uuid not null, km int not null check(km between 0 and 10000000),
 source text not null check(source in('manual','afericao','movimentacao')),
 actor uuid not null references accounts, at timestamptz not null default now(),
 foreign key(tenant,branch) references branches(tenant,id), foreign key(tenant,vehicle) references vehicles(tenant,id));
create index on odometer_readings(tenant,vehicle,at desc);

create table tires(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 fire_number text not null check(fire_number ~ '^[A-Z0-9-]{1,20}$'),
 model uuid not null references tire_models, size uuid not null references tire_sizes,
 dot text not null default '' check(dot ~ '^([0-9]{4})?$'),
 life smallint not null default 0 check(life between 0 and 9),
 status text not null default 'estoque' check(status in('estoque','montado','recapagem','descartado')),
 vehicle uuid, position text check(position ~ '^[0-9A-Z]{2,4}$'), mounted_km int check(mounted_km between 0 and 10000000),
 version int not null default 1 check(version>0), created_at timestamptz not null default now(),
 unique(tenant,id), foreign key(tenant,branch) references branches(tenant,id), foreign key(tenant,vehicle) references vehicles(tenant,id),
 check((status='montado')=(vehicle is not null and position is not null and mounted_km is not null)));
create unique index tires_fire on tires(tenant,fire_number);
create unique index tires_slot on tires(tenant,vehicle,position) where status='montado';
create index on tires(tenant,status);

-- Uma linha por vida (0 = nova). custo = compra ou recapagem + consertos; km acumulado nos períodos encerrados.
create table tire_lives(
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 tire uuid not null, life smallint not null check(life between 0 and 9),
 cost_cents int not null default 0 check(cost_cents between 0 and 100000000),
 km int not null default 0 check(km between 0 and 10000000),
 retreader uuid references retreaders, tread text not null default '' check(length(tread)<=60),
 started_at timestamptz not null default now(), ended_at timestamptz,
 primary key(tenant,tire,life), foreign key(tenant,tire) references tires(tenant,id));

create table tire_movements(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 tire uuid not null, type text not null check(type in('cadastro','montagem','rodizio','retirada','envio_recapagem','retorno_recapagem','conserto','descarte')),
 life smallint not null, vehicle uuid, from_position text, to_position text,
 odometer_km int check(odometer_km between 0 and 10000000), km_run int check(km_run between 0 and 10000000),
 cost_cents int not null default 0 check(cost_cents between 0 and 100000000), retreader uuid references retreaders,
 reason text not null default '' check(length(reason)<=500),
 actor uuid not null references accounts, at timestamptz not null default now(),
 foreign key(tenant,branch) references branches(tenant,id), foreign key(tenant,tire) references tires(tenant,id), foreign key(tenant,vehicle) references vehicles(tenant,id));
create index on tire_movements(tenant,tire,at desc);

create table tire_inspections(
 id uuid primary key default gen_random_uuid(),
 tenant uuid not null default nullif(current_setting('app.tenant',true),'')::uuid,
 branch uuid not null default nullif(current_setting('app.branch',true),'')::uuid,
 tire uuid not null, life smallint not null, vehicle uuid, position text,
 groove_ext smallint not null check(groove_ext between 0 and 300),
 groove_center smallint not null check(groove_center between 0 and 300),
 groove_int smallint not null check(groove_int between 0 and 300),
 pressure_psi smallint not null check(pressure_psi between 0 and 200),
 odometer_km int check(odometer_km between 0 and 10000000),
 actor uuid not null references accounts, at timestamptz not null default now(),
 foreign key(tenant,branch) references branches(tenant,id), foreign key(tenant,tire) references tires(tenant,id), foreign key(tenant,vehicle) references vehicles(tenant,id));
create index on tire_inspections(tenant,tire,at desc);

alter table policies add tire_warn_groove smallint not null default 50 check(tire_warn_groove between 16 and 300);

do $$ declare tbl text; begin
 foreach tbl in array array['benchmark_consents','odometer_readings','tires','tire_lives','tire_movements','tire_inspections'] loop
 execute format('alter table %I enable row level security',tbl);
 execute format('alter table %I force row level security',tbl);
 execute format('create policy tenant_scope on %I using (tenant=nullif(current_setting(''app.tenant'',true),'''')::uuid) with check (tenant=nullif(current_setting(''app.tenant'',true),'''')::uuid)',tbl);
 end loop; end $$;

grant select on tire_brands,tire_models,tire_sizes,retreaders to syswork_runtime;
grant insert on tire_brands,tire_models,tire_sizes,retreaders to syswork_runtime;
grant select,insert,update on tires,tire_lives to syswork_runtime;
grant select,insert on odometer_readings,tire_movements,tire_inspections,benchmark_consents to syswork_runtime;
grant update(revoked_at) on benchmark_consents to syswork_runtime;
