import { Body, Controller, Get, Patch, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import type { Db } from "../../../packages/db";
import { methods } from "../../../packages/domain";
import { audit, permit, requireThat, scoped } from "./security";
const zone = z
  .string()
  .max(80)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat("pt-BR", { timeZone: v });
      return /^[A-Za-z0-9_+\-/]+$/.test(v);
    } catch {
      return false;
    }
  }, "Fuso IANA inválido.");
export const policy = z.strictObject({
  discount_bps: z.int().min(0).max(10000),
  allow_reopen: z.boolean().default(false),
  require_km: z.boolean(),
  require_photo: z.boolean(),
  require_method: z.boolean(),
  methods: z
    .array(z.enum(methods))
    .min(1)
    .max(4)
    .refine((v) => new Set(v).size === v.length),
  timezone: zone,
});
export async function getPolicy(
  db: Db,
  timezone: string,
): Promise<z.infer<typeof policy>> {
  return (
    (
      await db.query(
        "select allow_reopen,discount_bps,require_km,require_photo,require_method,methods,timezone from policies",
      )
    ).rows[0] ?? {
      allow_reopen: false,
      discount_bps: 10000,
      require_km: false,
      require_photo: false,
      require_method: false,
      methods: [...methods],
      timezone,
    }
  );
}
@Controller()
export class Settings {
  @Get("settings") async get(@Req() req: Request) {
    return scoped(req, (db, a) => getPolicy(db, a.timezone));
  }
  @Patch("settings") async save(@Req() req: Request, @Body() raw: unknown) {
    const v = policy.parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "team");
      if(a.segment==="transportadora" && v.timezone!==a.timezone){
        const sameMonth=await db.query(`select to_char(clock_timestamp() at time zone $1,'YYYY-MM')
          =to_char(clock_timestamp() at time zone $2,'YYYY-MM') ok`,[a.timezone,v.timezone]);
        requireThat(sameMonth.rows[0].ok,409,"A troca de fuso mudaria o mês aberto da filial. Tente após a virada nos dois fusos.");
      }
      await db.query(
        `insert into policies(discount_bps,require_km,require_photo,require_method,methods,timezone,allow_reopen) values($1,$2,$3,$4,$5,$6,$7) on conflict(tenant,branch) do update set discount_bps=excluded.discount_bps,require_km=excluded.require_km,require_photo=excluded.require_photo,require_method=excluded.require_method,methods=excluded.methods,timezone=excluded.timezone,allow_reopen=excluded.allow_reopen`,
        [
          v.discount_bps,
          v.require_km,
          v.require_photo,
          v.require_method,
          v.methods,
          v.timezone,
          v.allow_reopen,
        ],
      );
      await audit(db, a, "unidade.configurada", a.branch, v);
      return v;
    });
  }
  @Post("organizations") async org(@Req() req: Request, @Body() raw: unknown) {
    const v = z
      .strictObject({
        name: z.string().trim().min(1).max(100),
        unit: z.string().trim().min(1).max(100),
        slug: z
          .string()
          .max(50)
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
        timezone: zone,
      })
      .parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "team");
      const o = (
        await db.query(
          "insert into organizations(name,slug,timezone) values($1,$2,$3) returning id",
          [v.name, v.slug, v.timezone],
        )
      ).rows[0];
      const b = (
        await db.query(
          "insert into branches(tenant,name) values($1,$2) returning id",
          [o.id, v.unit],
        )
      ).rows[0];
      const m = (
        await db.query(
          "insert into memberships(tenant,branch,actor,role) values($1,$2,$3,'admin') returning id",
          [o.id, b.id, a.actor],
        )
      ).rows[0];
      await audit(db, a, "organizacao.criada", o.id);
      return { member: m.id };
    });
  }
  @Post("branches") async branch(@Req() req: Request, @Body() raw: unknown) {
    const v = z
      .strictObject({ name: z.string().trim().min(1).max(100) })
      .parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "team");
      const b = (
        await db.query(
          "insert into branches(tenant,name) values($1,$2) returning id",
          [a.tenant, v.name],
        )
      ).rows[0];
      const m = (
        await db.query(
          "insert into memberships(tenant,branch,actor,role) values($1,$2,$3,'admin') returning id",
          [a.tenant, b.id, a.actor],
        )
      ).rows[0];
      await audit(db, a, "filial.criada", b.id);
      return { member: m.id };
    });
  }
}
