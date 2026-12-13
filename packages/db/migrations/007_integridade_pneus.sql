-- Novas escritas são verificadas sem reclassificar nem alterar o histórico.
-- O cadastro insere o pneu antes da primeira vida na mesma transação.
alter table tires
 add constraint tire_unmounted_clear check (
   status='montado' or (vehicle is null and position is null and mounted_km is null)
 ) not valid,
 add constraint tire_current_life foreign key (tenant,id,life)
   references tire_lives(tenant,tire,life) deferrable initially deferred not valid;

alter table tire_inspections
 add constraint inspection_life foreign key (tenant,tire,life)
   references tire_lives(tenant,tire,life) not valid,
 add constraint inspection_mount check (
   (vehicle is null and position is null and odometer_km is null)
   or (vehicle is not null and position is not null)
 ) not valid;

alter table tire_movements
 add constraint movement_life foreign key (tenant,tire,life)
   references tire_lives(tenant,tire,life) not valid,
 add constraint movement_route check (
   case type
     when 'montagem' then vehicle is not null and from_position is null and to_position is not null
       and odometer_km is not null and km_run is null
     when 'retirada' then vehicle is not null and from_position is not null and to_position is null
       and odometer_km is not null and km_run is not null and (from_position not in ('E1','E2') or km_run=0)
     when 'rodizio' then vehicle is not null and from_position is not null and to_position is not null
       and from_position<>to_position and
       case when (from_position in ('E1','E2')) = (to_position in ('E1','E2'))
         then km_run is null
         else odometer_km is not null and km_run is not null and (from_position not in ('E1','E2') or km_run=0)
       end
     else from_position is null and to_position is null and odometer_km is null and km_run is null
   end
 ) not valid;

-- now() marca o início da transação, que pode anteceder a espera pelos locks.
alter table tire_inspections alter column at set default clock_timestamp();
alter table tire_movements alter column at set default clock_timestamp();
alter table odometer_readings alter column at set default clock_timestamp();
alter table tire_lives alter column started_at set default clock_timestamp();
