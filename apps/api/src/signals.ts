import { Controller, Get, Post, Body, Req, Query } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { scoped, audit, once, requireThat, type Actor } from "./security";
import type { Db } from "../../../packages/db";
import {
  defaults,
  notify,
  type Rules,
} from "../../../packages/intelligence/contracts";
function manage(a: Actor) {
  requireThat(
    a.segment === "transportadora" &&
      ["admin", "gestor_frota"].includes(a.role),
    403,
    "Acesso restrito à gestão da filial.",
  );
}
async function config(db: Db): Promise<Rules> {
  return (
    (await db.query("select config from bi_rules")).rows[0]?.config ?? defaults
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
 union all select 'cost',m.id::text,t.fire_number||' · decidir custo de '||m.type,'custos',3 from tire_movements m join tires t on t.id=m.tire left join tire_cost_decisions d on d.movement=m.id where m.cost_cents>0 and m.submitted_at is not null and d.id is null
 union all select 'sync',id::text,'Conflito de leitura · '||issue,'sync',1 from fleet_conflicts where resolved_at is null
 union all select 'purchase',p.id::text,m.name||' · compra aguardando aprovação','compras',3 from purchases p join materials m on m.id=p.item where not p.approved and p.author<>current_setting('app.actor')::uuid
), live as materialized(select * from signals where not(code=any($6::text[]))),
closed as (update bi_inbox b set resolved=clock_timestamp() where resolved is null and not exists(select from live l where l.code=b.code and l.resource=b.resource) returning id),
changed as (insert into bi_inbox(code,resource,title,route,priority) select * from live
 on conflict(tenant,branch,actor,code,resource) where resolved is null do update set title=excluded.title,priority=excluded.priority,route=excluded.route,seen=null
 where (bi_inbox.title,bi_inbox.priority,bi_inbox.route) is distinct from (excluded.title,excluded.priority,excluded.route) returning id)
select (select count(*)::int from closed) closed,(select count(*)::int from live) active,(select count(*)::int from changed) changed`,
    [r.groove, r.psi, r.spread, r.days, r.drop, r.muted],
  );
  return q.rows[0];
}
@Controller("frota/signals")
export class Signals {
  @Get() list(@Req() req: Request, @Query() raw: unknown) {
    const { page, history } = z
      .strictObject({
        page: z.coerce.number().int().min(0).max(10000).default(0),
        history: z.enum(["0", "1"]).default("0"),
      })
      .parse(raw);
    return scoped(req, async (db, a) => {
      manage(a);
      const { rows } = await db.query(
        "select id,code,title,route,priority,seen,created,resolved from bi_inbox where (resolved is not null)=$1 order by priority,created desc,id desc limit 26 offset $2",
        [history === "1", page * 25],
      );
      const meta = (
        await db.query(
          "select count(*)::int unread,(select max(at) from audit where actor=$1 and action in ('intelligence.evaluate','intelligence.configure')) last from bi_inbox where seen is null and resolved is null",
          [a.actor],
        )
      ).rows[0];
      return {
        ...meta,
        rows: rows.slice(0, 25),
        more: rows.length > 25,
        rules: await config(db),
      };
    });
  }
  @Post() run(@Req() req: Request, @Body() raw: unknown) {
    const c = notify.parse(raw);
    return scoped(req, async (db, a) => {
      manage(a);
      const event = "intelligence." + c.action;
      return once(db, a, c.mutationId, event, c, async () => {
        await db.query(
          "select pg_advisory_xact_lock(hashtextextended($1,4)),set_config('TimeZone',$2,true)",
          [a.member, a.timezone],
        );
        if (c.action === "read") {
          const r = await db.query(
            "update bi_inbox set seen=coalesce(seen,clock_timestamp()) where id=$1 returning id",
            [c.id],
          );
          requireThat(r.rowCount, 404, "Aviso não encontrado.");
          await audit(db, a, event, c.id);
          return { id: c.id };
        }
        if (c.action === "configure")
          await db.query(
            "insert into bi_rules(config) values($1) on conflict(tenant,branch,actor) do update set config=excluded.config",
            [c.rules],
          );
        const rules = await config(db),
          result = await evaluate(db, rules);
        await audit(db, a, event, null, { ...result, rules });
        return result;
      });
    });
  }
}
