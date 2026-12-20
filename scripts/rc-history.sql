-- Rodar somente pelo rc-benchmark.ts. A tabela temporária delimita o lote.
do $$ begin
 if current_database() !~ '^sw_rc_[0-9a-f]{32}$' then raise exception 'Fora do clone RC'; end if;
end $$;

insert into vehicles(id,ownership,plate,model,kind,axle_layout,odometer_km)
 select vehicle,'propria',plate,'Sintético '||(n%10),'cavalo','cavalo_4x2',12000 from batch;
insert into odometer_readings(vehicle,actor,source,km,at)
 select vehicle,current_setting('app.actor')::uuid,'manual',k*1000,now()-(12-k)*interval '2 days'
 from batch cross join generate_series(1,12) k;

insert into tires(fire_number,model,size,status,vehicle,position,mounted_km,created_at,version)
 select plate||'-'||pos,t.model,t.size,'montado',b.vehicle,pos,1000,now()-interval '23 days',2
 from batch b cross join unnest(array['1E','1D','2EE','2EI','2DI','2DE']) pos
 cross join lateral (select model,size from tires where tenant=current_setting('app.tenant')::uuid and fire_number='TX-0101') t;
create temp table wheels on commit drop as
 select t.id,t.vehicle,t.position from tires t join batch b on b.vehicle=t.vehicle;
insert into tire_lives(tire,life,started_at) select id,0,now()-interval '23 days' from wheels;
with costs as (
 insert into tire_movements(tire,life,type,cost_cents,actor,at,submitted_at)
 select id,0,'cadastro',200000,current_setting('app.actor')::uuid,now()-interval '23 days',now()-interval '23 days' from wheels returning id)
insert into tire_cost_decisions(movement,decision,note,actor,at)
 select id,'aprovado','Compra sintética',current_setting('rc.reviewer')::uuid,now()-interval '22 days' from costs;
insert into tire_movements(tire,life,type,actor,vehicle,to_position,odometer_km,at,submitted_at)
 select id,0,'montagem',current_setting('app.actor')::uuid,vehicle,position,1000,now()-interval '22 days',now()-interval '22 days' from wheels;
insert into tire_inspections(tire,life,actor,vehicle,position,odometer_km,groove_ext,groove_center,groove_int,pressure_psi,at)
 select id,0,current_setting('app.actor')::uuid,vehicle,position,k*1000,160-k,159-k,161-k,110-k,now()-(12-k)*interval '2 days'
 from wheels cross join generate_series(3,12,3) k;

insert into fleet_drivers(id,name,license,suffix,fingerprint,category,expires,availability)
 select driver,'Sintético '||plate,decode('00','hex'),'0000',plate,'E',current_date+365,'disponivel' from batch;
insert into fleet_shifts(id,driver,driver_name,vehicle,plate,at,ended)
 select duty,driver,'Sintético '||plate,vehicle,plate,now()-interval '22 days',now() from batch;
insert into fuel_logs(shift,vehicle,plate,observed,km,ml,cents,supplier,receipt,full_tank,state,at)
 select duty,vehicle,plate,now()-(12-k)*interval '2 days',k*1000,400000,232000,'Sintético',plate||'-'||k,true,'conciliado',now()-(12-k)*interval '2 days'
 from batch cross join generate_series(2,11) k;
insert into maintenance_orders(vehicle,plate,title,severity,scheduled,at,entered,started,finished,status,assignee,version,cost,lines,report)
 select vehicle,plate,'Revisão','media',current_date-6,now()-interval '6 days',now()-interval '6 days',now()-interval '143 hours',now()-interval '141 hours','concluida',
 current_setting('app.actor')::uuid,6,45000,'[{"type":"servico","name":"Mão de obra","qty":1,"cents":45000}]','Sintético' from batch;

with d as (insert into depots(name) select 'RC '||min(n) from batch returning id),
 m as (insert into materials(name,category,minimum) select 'RC '||min(n),'peca',3 from batch returning id)
insert into stock_entries(item,depot,kind,qty,held,cents,at)
 select m.id,d.id,'in',1,0,4500,now()-interval '8 days' from batch cross join d cross join m;
insert into bi_inbox(code,resource,title,route,priority,created,resolved)
 select 'rc',vehicle::text,'Alerta sintético','frota',2,now()-interval '6 days',now()-interval '5 days' from batch;
