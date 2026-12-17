import { Controller, Get, Post, Body, Req, Query } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { scoped, audit, once, requireThat, type Actor } from "./security";
import { config, evaluate } from "../../../packages/db/signals";
import { notify } from "../../../packages/intelligence/contracts";
function manage(a: Actor) {
  requireThat(
    a.segment === "transportadora" &&
      ["admin", "gestor_frota"].includes(a.role),
    403,
    "Acesso restrito à gestão da filial.",
  );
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
        recipients:
          a.role === "admin"
            ? (
                await db.query(
                  "select m.actor,u.name,m.role from memberships m join accounts u on u.id=m.actor where m.branch=$1 and m.tenant=$2 and u.active and m.active and m.role in ('admin','gestor_frota') order by u.name",
                  [a.branch, a.tenant],
                )
              ).rows
            : [],
        routes: (
          await db.query(
            "select code,coalesce(recipient::text,destination) destination from bi_routes",
          )
        ).rows,
        job: (await db.query("select failures,last_success,due from bi_jobs"))
          .rows[0],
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
        if (c.action === "route") {
          requireThat(
            a.role === "admin",
            403,
            "Apenas a administração define os destinatários.",
          );
          const individual = z.uuid().safeParse(c.destination).success;
          if (individual)
            requireThat(
              (
                await db.query(
                  "select 1 from memberships m join accounts u on m.actor=u.id where m.tenant=$1 and m.branch=$2 and m.actor=$3 and m.active and u.active and m.role in ('admin','gestor_frota') for share of m",
                  [a.tenant, a.branch, c.destination],
                )
              ).rowCount,
              422,
              "Destinatário fora da gestão ativa da filial.",
            );
          await db.query(
            "insert into bi_routes(code,destination,recipient) values($1,$2,$3) on conflict(tenant,branch,code) do update set destination=excluded.destination,recipient=excluded.recipient",
            [
              c.code,
              individual ? "individual" : c.destination,
              individual ? c.destination : null,
            ],
          );
          await audit(db, a, event, null, {
            code: c.code,
            destination: c.destination,
          });
          return { code: c.code };
        }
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
