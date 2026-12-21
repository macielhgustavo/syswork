import { randomUUID } from "node:crypto";
import { servicePool, workerTransaction as transaction, setScope, type Db } from "./index";

export const plansQuery = `select p.id,p.vehicle,v.plate,s.name,p.due_km,p.due_date::text,p.cycle,
 coalesce(p.due_km<=v.odometer_km,false) or coalesce(p.due_date<=local_day,false) due,
 coalesce(p.due_km<=v.odometer_km+500,false) or coalesce(p.due_date<=local_day+7,false) near
 from maintenance_plans p join vehicles v on v.id=p.vehicle join maintenance_services s on s.id=p.service
 cross join (select (now() at time zone $1)::date local_day) d where v.active`;

export async function evaluate(
  db: Db,
  zone: string,
  actor: string | null,
  correlation: string,
) {
  // A chave (filial,plano,ciclo) arbitra as execuções simultâneas do cron e do gestor.
  const result = await db.query(
    `with created as (
 insert into maintenance_orders(vehicle,plate,title,severity,plan,cycle,scheduled)
 select vehicle,plate,name,'media',id,cycle,least(due_date::date,(now() at time zone $1)::date)
 from (${plansQuery}) due_plans where due order by id
 on conflict(tenant,branch,plan,cycle) do nothing returning id,plan,cycle)
 insert into audit(actor,action,resource,detail,correlation)
 select $2,'operacao.preventiva',id,jsonb_build_object('plan',plan,'cycle',cycle),$3 from created returning resource`,
    [zone, actor, correlation],
  );
  return result.rowCount;
}

export async function preventiveSweep() {
  const units =
    await servicePool("worker").query(`select distinct on (m.tenant,m.branch) m.tenant,m.branch,m.actor,o.timezone from memberships m
 join accounts u on u.id=m.actor and u.active join branches b on b.id=m.branch and b.active
 join organizations o on o.id=m.tenant and o.active and o.segment='transportadora' and eligible(o.id)
 where m.active and m.role in ('admin','gestor_frota') order by m.tenant,m.branch,m.id`);
  for (const unit of units.rows)
    await transaction(async (db) => {
      await setScope(db, unit);
      await db.query("select set_config('app.actor',$1,true)", [unit.actor]);
      const zone =
        (await db.query("select timezone from policies")).rows[0]?.timezone ??
        unit.timezone;
      await evaluate(db, zone, null, randomUUID());
    });
}
