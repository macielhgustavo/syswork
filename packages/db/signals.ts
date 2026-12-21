import { randomUUID } from "node:crypto";
import { type Db, servicePool, setScope, workerTransaction as transaction } from "./index";
import { defaults, preferences, type Rules } from "../intelligence/contracts";
export async function config(db: Db): Promise<Rules> {
  return preferences.parse(
    (await db.query("select config from bi_rules")).rows[0]?.config ?? defaults,
  );
}
export async function evaluate(db: Db, r: Rules) {
  const q = await db.query(
    `
with mounted as (
 select t.id,t.fire_number,i.pressure_psi psi,least(i.groove_ext,i.groove_center,i.groove_int) depth,greatest(i.groove_ext,i.groove_center,i.groove_int)-least(i.groove_ext,i.groove_center,i.groove_int) spread
 from tires t join lateral(select * from tire_inspections where tire=t.id and life=t.life order by coalesce(observed_at,at) desc,id desc limit 1)i on true where t.status='montado'
), latest as (select distinct on(vehicle) * from bi_fuel order by vehicle,observed desc,id desc),
 signals(code,resource,title,route,priority) as (
 select 'groove',id::text,fire_number||' · sulco de '||round(depth/10.0,1)||' mm · inspecionar','pneus/'||id,1 from mounted where depth<$1
 union all select 'pressure',id::text,fire_number||' · conferir pressão de '||psi||' psi','pneus/'||id,1 from mounted where psi<$2
 union all select 'wear',id::text,fire_number||' · variação transversal de '||round(spread/10.0,1)||' mm · repetir aferição','pneus/'||id,2 from mounted where spread>=$3
 union all select 'service',id::text,plate||' · '||title||' · '||to_char(scheduled,'DD/MM/YYYY'),'manutencao/'||id,case when scheduled<current_date or severity='critica' then 1 else 2 end from maintenance_orders where status<>'concluida' and scheduled<=current_date+$4::int
 union all select 'service',p.id||':'||p.cycle,v.plate||' · revisar plano preventivo','manutencao/planos',2 from maintenance_plans p join vehicles v on v.id=p.vehicle where (due_date<=current_date+$4::int or due_km<=v.odometer_km) and not exists(select from maintenance_orders o where o.plan=p.id and o.cycle=p.cycle)
 union all select 'license',id::text,name||' · CNH vence em '||to_char(expires,'DD/MM/YYYY'),'motoristas/'||id,case when expires<current_date then 1 else 2 end from fleet_drivers where availability<>'inativo' and expires<=current_date+$4::int
 union all select 'check',s.id||':'||t.series,s.plate||' · '||t.name||' pendente','inspecoes',2 from fleet_shifts s cross join lateral (select distinct on(series) series,name from check_templates where (s.ended is null and phase='pre') or (s.ended is not null and phase='pos' and at<=s.ended) order by series,version desc)t where not exists(select from fleet_checks c where c.shift=s.id and c.series=t.series)
 union all select 'fuel',f.id::text,v.plate||' · rendimento caiu '||round(100*(1-distance*past_ml/(volume*past_km)))||'% · verificar carga e rota','abastecimentos',2 from latest f join vehicles v on v.id=f.vehicle where samples>=3 and 100*distance::numeric*past_ml<=(100-$5::int)*volume*past_km
 union all select 'stock',m.id||':'||d.id,m.name||' · repor em '||d.name,'estoque',2 from materials m cross join depots d left join stock_entries e on e.item=m.id and e.depot=d.id group by m.id,d.id having coalesce(sum(e.qty-e.held),0)<m.minimum
 union all select 'cost',m.id::text,t.fire_number||' · decidir custo de '||m.type,'custos',3 from tire_movements m join tires t on t.id=m.tire left join tire_cost_current d on d.movement=m.id where m.cost_cents>0 and m.submitted_at is not null and d.id is null
 union all select 'sync',id::text,'Conflito de leitura · '||issue,'sync',1 from fleet_conflicts where resolved_at is null
 union all select 'purchase',p.id::text,m.name||' · compra aguardando aprovação','compras',3 from purchases p join materials m on m.id=p.item where not p.approved and p.author<>current_setting('app.actor')::uuid
), live as materialized(select * from signals s where not(code=any($6::text[])) and not exists(
 select from bi_routes r where r.code=s.code and r.destination not in ('todos',op_role(r.tenant,r.branch)) and r.recipient is distinct from current_setting('app.actor')::uuid)),
closed as (update bi_inbox b set resolved=clock_timestamp() where resolved is null and not exists(select from live l where l.code=b.code and l.resource=b.resource) returning id),
changed as (insert into bi_inbox(code,resource,title,route,priority) select * from live
 on conflict(tenant,branch,actor,code,resource) where resolved is null do update set title=excluded.title,priority=excluded.priority,route=excluded.route,seen=null
 where (bi_inbox.title,bi_inbox.priority,bi_inbox.route) is distinct from (excluded.title,excluded.priority,excluded.route) returning id)
select (select count(*)::int from closed) closed,(select count(*)::int from live) active,(select count(*)::int from changed) changed`,
    [r.groove, r.psi, r.spread, r.days, r.drop, r.muted],
  );
  return q.rows[0];
}

let cursor = "";
export async function signalSweep(until = Infinity) {
  const members = await servicePool("worker").query(
    `select m.id,m.actor,m.tenant,m.branch,o.timezone from memberships m
 join accounts u on u.id=m.actor and u.active join branches b on b.id=m.branch and b.active and b.tenant=m.tenant
 join organizations o on o.id=m.tenant and o.active and o.segment='transportadora' and eligible(o.id)
 where m.active and m.role in ('admin','gestor_frota') order by m.id::text<=$1,m.id`,
    [cursor],
  );
  const stats = { processed: 0, failed: 0, skipped: 0 };
  for (const m of members.rows) {
    if (Date.now() >= until) break;
    cursor = m.id;
    const status = await transaction(async (db) => {
      await setScope(db, m);
      const lock = await db.query(
        "select pg_try_advisory_xact_lock(hashtextextended($1,4)) acquired,set_config('app.actor',$2,true)",
        [m.id, m.actor],
      );
      if (!lock.rows[0].acquired) return "skipped";
      await db.query(
        "insert into bi_jobs default values on conflict do nothing",
      );
      const job = (
        await db.query(
          "select id,failures from bi_jobs where due<=clock_timestamp() for update",
        )
      ).rows[0];
      if (!job) return "skipped";
      await db.query("savepoint rules");
      let result;
      try {
        await db.query(
          "select set_config('TimeZone',coalesce((select timezone from policies),$1),true),set_config('statement_timeout','6000',true)",
          [m.timezone],
        );
        const rules = await config(db);
        result = { ...(await evaluate(db, rules)), rules };
      } catch {
        await db.query("rollback to rules");
        const seconds = Math.min(3600, 60 * 2 ** Math.min(job.failures, 6));
        await db.query(
          "update bi_jobs set failures=failures+1,due=clock_timestamp()+make_interval(secs=>$1) where id=$2",
          [seconds, job.id],
        );
        await db.query(
          "insert into audit(actor,action,resource,detail,correlation) values($1,'intelligence.failed',$2,$3,$4)",
          [
            m.actor,
            job.id,
            { attempt: job.failures + 1, seconds },
            randomUUID(),
          ],
        );
        console.error(
          JSON.stringify({
            event: "intelligence.failed",
            job: job.id,
            seconds,
          }),
        );
        return "failed";
      }
      await db.query(
        "update bi_jobs set failures=0,last_success=clock_timestamp(),due=clock_timestamp()+interval '15 minutes' where id=$1",
        [job.id],
      );
      await db.query(
        "insert into audit(actor,action,resource,detail,correlation) values($1,'intelligence.sweep',$2,$3,$4)",
        [m.actor, job.id, result, randomUUID()],
      );
      return "processed";
    });
    stats[status]++;
  }
  return stats;
}
