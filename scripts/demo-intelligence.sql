-- Executar em uma transação exclusiva da homologação, após cadastrar o condutor sintético pela API.
do $demo$
declare
 org uuid; unit_id uuid; manager uuid; reviewer uuid; person uuid; op uuid;
 truck uuid; duty uuid; wheel uuid; pos text; purchase_cost uuid; template_id uuid; series_id uuid:=gen_random_uuid();
 inspection uuid; warehouse uuid; supplier_id uuid; material uuid; po uuid;
 base timestamptz:=current_date-interval '86 days 12 hours';
 stamp timestamptz; liters int; cost int; distance int; start_day int; last_day int;
begin
 if current_database()<>'syswork_homolog' then raise exception 'Banco fora da homologação'; end if;
 perform pg_advisory_xact_lock(404016);
 select o.id,b.id into strict org,unit_id from organizations o join branches b on b.tenant=o.id
 where o.slug='rotaazul' and o.name='Transportes Rota Azul · Demo' and b.name='Filial Campinas';
 if exists(select from vehicles where tenant=org and plate='DMO4A04') then return; end if;
 select actor into strict manager from memberships where tenant=org and branch=unit_id and role='gestor_frota' and active;
 select actor into strict reviewer from memberships where tenant=org and branch=unit_id and role='financeiro' and active;
 select id,operator into strict person,op from fleet_drivers where tenant=org and branch=unit_id and name='Condutor sintético · Série 04' and operator is not null;
 perform set_config('app.tenant',org::text,true),set_config('app.branch',unit_id::text,true),set_config('app.actor',manager::text,true);
 insert into vehicles(ownership,plate,model,kind,brand,axle_layout,odometer_km) values('propria','DMO4A04','Série 04','truck','Frota demonstrativa','truck_6x2',55800) returning id into truck;
 insert into fleet_shifts(driver,operator,driver_name,vehicle,plate,at,ended) values(person,op,'Condutor sintético · Série 04',truck,'DMO4A04',base-interval '102 days',base+interval '85 days') returning id into duty;
 insert into odometer_readings(vehicle,source,actor,km,at) select truck,'manual',manager,30000+n*300,base+n*interval '1 day' from generate_series(-100,86)n;
 for i in 0..28 loop
  stamp:=base+3*i*interval '1 day';
  liters:=case when i=28 then 395 else 273+mod(i*7,24) end;
  insert into fuel_logs(shift,vehicle,plate,observed,km,ml,cents,supplier,receipt,full_tank,state,at)
  values(duty,truck,'DMO4A04',stamp,30000+900*i,liters*1000,liters*(565+mod(i,5)),case when i%2=0 then 'Posto Serra · Demo' else 'Posto Vale · Demo' end,'DEMO04-'||i,true,'conciliado',stamp);
 end loop;
 insert into check_templates(series,version,name,phase,questions,at) values(series_id,1,'Retorno à base · Demo','pos','[{"type":"sim","label":"Lanternas funcionando?","severity":"media"}]',base) returning id into template_id;
 stamp:=base+interval '85 days';
 insert into fleet_checks(shift,series,template,operator,observed,answers,issue,severity,decision,reviewer,reviewed,at)
 values(duty,series_id,template_id,op,stamp,'[false]','Lanterna direita apagada','media','aprovada',manager,stamp+interval '15 minutes',stamp) returning id into inspection;
 for i in 0..2 loop
  stamp:=base+(12+30*i)*interval '1 day'+interval '1 hour';
  cost:=(array[48000,72500,36800])[i+1];
  insert into maintenance_orders(vehicle,plate,title,severity,scheduled,at,entered,started,finished,status,assignee,version,cost,lines,report)
  values(truck,'DMO4A04',(array['Alinhamento','Correção de vazamento','Regulagem de freios'])[i+1],'media',stamp::date,stamp,stamp+interval '1 hour',stamp+interval '2 hours',stamp+(5+i)*interval '1 hour','concluida',manager,6,cost,jsonb_build_array(jsonb_build_object('type','servico','name','Mão de obra','qty',1,'cents',cost)),'Serviço conferido · Demo');
 end loop;
 insert into maintenance_orders(vehicle,plate,title,severity,inspection,operator,at,scheduled) values(truck,'DMO4A04','Reparar lanterna direita','media',inspection,op,base+interval '85 days',current_date);
 for i in 1..3 loop
  pos:=(array['1E','1D','2EE'])[i];
  start_day:=-100+10*i; last_day:=i*30-9; distance:=(last_day-start_day)*300;
  insert into tires(fire_number,model,size,status,version,created_at)
   select 'DM04-'||i,model,size,'descartado',4,base+start_day*interval '1 day'-interval '1 day' from tires where tenant=org and branch=unit_id and fire_number='TX-010'||i returning id into strict wheel;
  stamp:=base+start_day*interval '1 day';
  insert into tire_lives(tire,life,km,started_at,ended_at) values(wheel,0,distance,stamp-interval '1 day',base+last_day*interval '1 day'+interval '1 hour');
  insert into tire_movements(tire,life,type,cost_cents,actor,at,submitted_at) values(wheel,0,'cadastro',199000+9000*i,manager,stamp-interval '1 day',stamp-interval '1 day') returning id into purchase_cost;
  insert into tire_cost_decisions(movement,decision,note,actor,at) values(purchase_cost,'aprovado','Nota sintética conferida',reviewer,stamp-interval '1 hour');
  insert into tire_movements(tire,life,type,actor,vehicle,to_position,odometer_km,at,submitted_at) values(wheel,0,'montagem',manager,truck,pos,30000+start_day*300,stamp,stamp);
  insert into tire_inspections(tire,life,actor,vehicle,position,odometer_km,groove_ext,groove_center,groove_int,pressure_psi,at)
  select wheel,0,manager,truck,pos,30000+n*300,16+last_day-n,15+last_day-n,17+last_day-n,106-(n-start_day)/14,base+n*interval '1 day' from generate_series(start_day+1,last_day-1,10)n;
  stamp:=base+last_day*interval '1 day';
  insert into tire_movements(tire,life,type,actor,vehicle,from_position,odometer_km,km_run,at,submitted_at) values(wheel,0,'retirada',manager,truck,pos,30000+last_day*300,distance,stamp,stamp);
  insert into tire_movements(tire,life,type,actor,reason,at,submitted_at) values(wheel,0,'descarte',manager,'Carcaça reprovada · Demo',stamp+interval '1 hour',stamp+interval '1 hour');
 end loop;
 insert into depots(name) values('Campinas · Demo') returning id into warehouse;
 insert into vendors(name) values('Elétrica · Demo') returning id into supplier_id;
 insert into materials(name,category,minimum) values('Lanterna traseira · Demo','peca',5) returning id into material;
 insert into purchases(item,depot,vendor,qty,cents,approved,received,at) values(material,warehouse,supplier_id,10,18900,true,4,base+interval '76 days') returning id into po;
 insert into stock_entries(item,depot,purchase,kind,qty,held,cents,at) values(material,warehouse,po,'receive',4,0,18900,base+interval '81 days');
 insert into audit(actor,action,resource,correlation,detail) values(manager,'demo.serie04',truck,gen_random_uuid(),'{"synthetic":true}');
end $demo$;
