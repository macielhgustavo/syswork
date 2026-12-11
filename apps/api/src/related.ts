import { Body, Controller, Get, Param, Patch, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import * as c from "../../../packages/contracts";
import { audit, permit, requireThat, scoped } from "./security";
const kinds = z.enum(["contacts", "fleets"]);
@Controller()
export class Related {
  @Get("services/:id/prices") async prices(
    @Req() req: Request,
    @Param("id") id: string,
  ) {
    c.uuid.parse(id);
    return scoped(req, async (db, a) => {
      permit(a, "catalog");
      return (
        await db.query(
          "select p.id,p.price,p.previous,p.at,u.name actor_name from service_prices p left join accounts u on u.id=p.actor where p.service=$1 order by p.at desc limit 200",
          [id],
        )
      ).rows;
    });
  }
  @Get("customers/:id/related") async details(
    @Req() req: Request,
    @Param("id") id: string,
  ) {
    c.uuid.parse(id);
    return scoped(req, async (db, a) => {
      requireThat(a.role !== "tecnico", 403, "Contato indisponível.");
      requireThat(
        (await db.query("select id from customers where id=$1", [id])).rowCount,
        404,
        "Cliente não encontrado.",
      );
      return {
        contacts: (
          await db.query(
            "select id,name,contact,active from contacts where customer=$1 order by name",
            [id],
          )
        ).rows,
        fleets: (
          await db.query(
            "select id,name,active from fleets where customer=$1 order by name",
            [id],
          )
        ).rows,
      };
    });
  }
  @Post("customers/:id/:kind") async add(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("kind") key: string,
    @Body() raw: unknown,
  ) {
    c.uuid.parse(id);
    const kind = kinds.parse(key);
    return scoped(req, async (db, a) => {
      permit(a, "draft");
      requireThat(
        (
          await db.query(
            "select id from customers where active and id=$1 for share",
            [id],
          )
        ).rowCount,
        422,
        "Cliente indisponível.",
      );
      const v = (
        kind === "contacts" ? c.customer : c.customer.omit({ contact: true })
      ).parse(raw);
      const q =
        kind === "contacts"
          ? await db.query(
              "insert into contacts(customer,name,contact) values($1,$2,$3) returning id",
              [id, v.name, "contact" in v ? v.contact : ""],
            )
          : await db.query(
              "insert into fleets(customer,name) values($1,$2) returning id",
              [id, v.name],
            );
      await audit(db, a, kind + ".criado", q.rows[0].id);
      return q.rows[0];
    });
  }
  @Patch("customers/:id/:kind/:ref") async toggle(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("kind") key: string,
    @Param("ref") ref: string,
    @Body() raw: unknown,
  ) {
    c.uuid.parse(id);
    c.uuid.parse(ref);
    const kind = kinds.parse(key),
      v = z.strictObject({ active: z.boolean() }).parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "draft");
      const r = await db.query(
        "update " + kind + " set active=$1 where id=$2 and customer=$3",
        [v.active, ref, id],
      );
      requireThat(r.rowCount, 404, "Vínculo não encontrado.");
      await audit(db, a, kind + ".alterado", ref, v);
      return { id: ref };
    });
  }
}
