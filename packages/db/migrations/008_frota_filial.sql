-- Restringir as políticas permissivas da 006, inclusive fleet_scope em vehicles.
-- O contexto é local à transação. Sem ator ou vínculo ativo, negar acesso.
create function fleet_branch(org uuid, unit_id uuid) returns boolean
language sql stable security invoker set search_path from current as $$
 select org = nullif(current_setting('app.tenant',true),'')::uuid
    and unit_id = nullif(current_setting('app.branch',true),'')::uuid
    and exists (
      select 1 from memberships m
      join accounts u on u.id=m.actor and u.active
      join branches b on b.tenant=m.tenant and b.id=m.branch and b.active
      join organizations o on o.id=m.tenant and o.active
      where m.tenant=org and m.branch=unit_id and m.active
        and m.actor=nullif(current_setting('app.actor',true),'')::uuid
        and m.role in ('admin','gestor_frota','borracheiro','financeiro')
    )
$$;
revoke all on function fleet_branch(uuid,uuid) from public;
grant execute on function fleet_branch(uuid,uuid) to syswork_runtime;

create policy active_fleet on vehicles as restrictive
 using (ownership='cliente' or fleet_branch(tenant,branch))
 with check (ownership='cliente' or fleet_branch(tenant,branch));
do $$ declare tbl text; begin
 foreach tbl in array array['tires','odometer_readings','tire_movements','tire_inspections'] loop
   execute format('create policy active_fleet on %I as restrictive
     using (fleet_branch(tenant,branch)) with check (fleet_branch(tenant,branch))',tbl);
 end loop;
end $$;
create policy active_fleet on tire_lives as restrictive
 using (exists(select 1 from tires t where t.tenant=tire_lives.tenant and t.id=tire_lives.tire))
 with check (exists(select 1 from tires t where t.tenant=tire_lives.tenant and t.id=tire_lives.tire));

-- FKs preexistentes só validam empresa. Preservar vínculos legados para análise.
alter table tires add unique(tenant,branch,id),
 add constraint mounted_branch foreign key(tenant,branch,vehicle)
 references vehicles(tenant,branch,id) not valid;
alter table odometer_readings add constraint reading_branch foreign key(tenant,branch,vehicle)
 references vehicles(tenant,branch,id) not valid;
alter table tire_movements
 add constraint movement_tire_branch foreign key(tenant,branch,tire) references tires(tenant,branch,id) not valid,
 add constraint movement_vehicle_branch foreign key(tenant,branch,vehicle) references vehicles(tenant,branch,id) not valid;
alter table tire_inspections
 add constraint inspection_tire_branch foreign key(tenant,branch,tire) references tires(tenant,branch,id) not valid,
 add constraint inspection_vehicle_branch foreign key(tenant,branch,vehicle) references vehicles(tenant,branch,id) not valid;
