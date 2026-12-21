-- Executar uma vez pelo mantenedor no banco vazio. As tabelas temporárias
-- live_identity e live_drivers recebem somente hashes e documentos sintéticos protegidos.
do $fixture$
declare
  org uuid:=gen_random_uuid(); unit_id uuid; plan_id uuid; reviewer uuid;
  manager uuid; staff uuid; material uuid; supplier uuid; depot_id uuid; purchase_id uuid;
begin
  perform pg_advisory_xact_lock(420525);
  if current_database()<>'syswork_live' or current_user<>'neondb_owner'
    or (select count(*) from schema_versions)<>20
    or exists(select from organizations) or exists(select from platform_users)
    or not exists(select from pg_roles where rolname='syswork_live_api' and not rolbypassrls)
    then raise exception 'Live exige banco vazio e segregado'; end if;
  select distinct unit into strict unit_id from live_identity;
  insert into organizations(id,name,slug,segment) values(org,'Transportes Rota Azul · Demo','rotaazul','transportadora');
  insert into branches(id,tenant,name) values(unit_id,org,'Filial Campinas');
  insert into platform_plans(name,version,capacity,monthly_cents,trial_days,intelligence)
    values('Laboratório sintético',1,100,null,0,true) returning id into plan_id;
  insert into subscriptions(tenant,plan,status) values(org,plan_id,'ativa');
  insert into platform_users(email,password) select 'console@live.example',digest from live_identity where kind='console' returning id into staff;
  insert into platform_codes(owner_id,digest) select staff,digest from live_identity where kind='code';
  insert into accounts(email,password,name)
    select kind||'@rotaazul.example',digest,'Demo · '||kind from live_identity where kind not in ('console','code');
  insert into memberships(tenant,branch,actor,role)
    select org,unit_id,id,(case when email='gestor@rotaazul.example' then 'gestor_frota' else split_part(email,'@',1) end)::member_role from accounts;
  select actor into strict manager from memberships where role='gestor_frota';
  select actor into strict reviewer from memberships where role='financeiro';
  perform set_config('app.tenant',org::text,true),set_config('app.branch',unit_id::text,true),set_config('app.actor',manager::text,true);
  insert into tire_brands(name) values('Rodovia Demo'),('Serra Demo');
  insert into tire_models(brand,name) select id,'Regional 22' from tire_brands;
  insert into tire_sizes(name) values('295/80 R22.5'),('275/80 R22.5');
  insert into retreaders(name) values('Recapadora · Demo');
  create temp table lot on commit drop as
    select n,case when n=1 then 'RTA1B23' else 'LVE'||lpad(n::text,4,'0') end plate,
    gen_random_uuid() vehicle,gen_random_uuid() driver,gen_random_uuid() duty,
    (array['cavalo_6x2','truck_6x2','cavalo_4x2','cavalo_6x4','carreta_2e','carreta_3e'])[1+(n-1)%6] layout
    from generate_series(1,50)n;
  insert into vehicles(id,ownership,plate,model,kind,brand,axle_layout,odometer_km,year)
    select vehicle,'propria',plate,'Série '||n,split_part(layout,'_',1),'Frota sintética',layout,12000+n*1000,2023 from lot;
  insert into odometer_readings(vehicle,actor,source,km,at)
    select vehicle,manager,'manual',(n+k)*1000,now()-(12-k)*interval '6 days'-interval '2 hours' from lot cross join generate_series(1,12) k;
  create temp table fit on commit drop as
    select n,vehicle,slot,ord,gen_random_uuid() wheel from lot cross join lateral unnest(
    case layout when 'carreta_2e' then array['1EE','1EI','1DI','1DE','2EE','2EI','2DI','2DE']
      when 'carreta_3e' then array['1EE','1EI','1DI','1DE','2EE','2EI','2DI','2DE','3EE','3EI','3DI','3DE']
      when 'cavalo_4x2' then array['1E','1D','2EE','2EI','2DI','2DE']
      else array['1E','1D','2EE','2EI','2DI','2DE','3EE','3EI','3DI','3DE'] end) with ordinality p(slot,ord);
  insert into tires(id,fire_number,model,size,status,vehicle,position,mounted_km,created_at,version)
    select wheel,case when n=1 then 'TX-'||lpad((100+ord)::text,4,'0') else 'LV-'||lpad(n::text,2,'0')||'-'||slot end,
      (select id from tire_models order by id offset (f.n%2) limit 1),(select id from tire_sizes where name='295/80 R22.5'),
      'montado',vehicle,slot,(n+1)*1000,now()-interval '68 days',2 from fit f;
  insert into tire_lives(tire,life,cost_cents,started_at) select wheel,0,200000+n*1000,now()-interval '68 days' from fit;
  with costs as (
    insert into tire_movements(tire,life,type,cost_cents,actor,at,submitted_at)
    select wheel,0,'cadastro',200000+n*1000,manager,now()-interval '68 days',now()-interval '68 days' from fit returning id,tire)
  insert into tire_cost_decisions(movement,decision,note,actor,at)
    select c.id,'aprovado','Compra demonstrativa',reviewer,now()-interval '67 days' from costs c join fit on wheel=c.tire where n%9<>0;
  insert into tire_movements(tire,life,type,actor,vehicle,to_position,odometer_km,at,submitted_at)
    select wheel,0,'montagem',manager,vehicle,slot,(n+1)*1000,now()-interval '66 days',now()-interval '66 days' from fit;
  insert into tire_inspections(tire,life,actor,vehicle,position,odometer_km,groove_ext,groove_center,groove_int,pressure_psi,at)
    select wheel,0,manager,vehicle,slot,(n+k)*1000,g+2,g,g+3,case when n=1 and slot='2DI' then 92 else 104+n%6 end,
      now()-(12-k)*interval '6 days'-interval '1 hour' from fit cross join generate_series(3,12,3) k
      cross join lateral (select (12-k)*2+case when n=1 and slot='2DI' then 14 when n=1 and slot='2EE' then 40 else 96+n%25 end g) gr;
  insert into fleet_drivers(id,name,license,suffix,fingerprint,category,expires,availability)
    select l.driver,'Condutor · '||l.plate,d.document,d.suffix,d.fp,'E',current_date+365,'disponivel' from lot l join live_drivers d using(n);
  insert into fleet_shifts(id,driver,driver_name,vehicle,plate,at,ended)
    select duty,driver,'Condutor · '||plate,vehicle,plate,now()-interval '66 days',now()-interval '3 hours' from lot where layout not like 'carreta%';
  insert into fuel_logs(shift,vehicle,plate,observed,km,ml,cents,supplier,receipt,full_tank,state,at)
    select duty,vehicle,plate,now()-(12-k)*interval '6 days',(n+k)*1000,350000+n*1000,(350+n)*570,'Posto Demo',plate||'-'||k,true,
      case when k=11 and n%5=1 then 'pendente' else 'conciliado' end,now()-(12-k)*interval '6 days'
    from lot cross join generate_series(2,11) k where layout not like 'carreta%';
  insert into maintenance_orders(vehicle,plate,title,severity,scheduled,at,entered,started,finished,status,assignee,version,cost,lines,report)
    select vehicle,plate,'Revisão programada','media',current_date-6,now()-interval '6 days',now()-interval '6 days',now()-interval '143 hours',now()-interval '141 hours','concluida',
      manager,6,45000,'[{"type":"servico","name":"Mão de obra","qty":1,"cents":45000}]','Sintético' from lot;
  insert into maintenance_orders(vehicle,plate,title,severity,scheduled)
    select vehicle,plate,'Inspecionar conjunto de rodagem','media',current_date from lot where n%10=1;
  insert into depots(name) values('Campinas · Demo') returning id into depot_id;
  insert into vendors(name) values('Elétrica · Demo') returning id into supplier;
  insert into materials(name,category,minimum) values('Lanterna traseira · Demo','peca',5) returning id into material;
  insert into purchases(item,depot,vendor,qty,cents,approved,received,at) values(material,depot_id,supplier,10,18900,true,4,now()-interval '10 days') returning id into purchase_id;
  insert into stock_entries(item,depot,purchase,kind,qty,held,cents,at) values(material,depot_id,purchase_id,'receive',4,0,18900,now()-interval '5 days');
  insert into bi_inbox(code,resource,title,route,priority,created)
    select 'revisao',vehicle::text,'Revisão programada · '||plate,'manutencao',2,now() from lot where n%10=1;
  insert into audit(actor,action,resource,correlation,detail) values(manager,'live.inicializacao',org,gen_random_uuid(),'{"synthetic":true}');
end $fixture$;
