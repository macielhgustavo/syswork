import { getPolicy } from "./settings";
import { Controller, Get, Post, Patch, Body, Req, Param } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import * as c from "../../../packages/contracts";
import { audit, scoped, permit, requireThat } from "./security";
const kinds = ["customers", "vehicles", "services"] as const;
@Controller()
export class Catalog {
  @Get("resources") async resources(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      const tech = ["tecnico","tecnico_frota","motorista","comprador","almoxarife"].includes(a.role);
      return {
        fleets: tech
          ? []
          : (
              await db.query(
                "select id,customer,name,active from fleets order by name",
              )
            ).rows,
        policy: await getPolicy(db, a.timezone),
        services: tech && a.segment==="transportadora" ? [] : (
          await db.query(
            "select id,name,price,active from services order by name",
          )
        ).rows,
        customers: tech
          ? []
          : (
              await db.query(
                "select id,name,contact,active from customers order by name",
              )
            ).rows,
        vehicles: tech
          ? []
          : (
              await db.query(
                "select v.id,v.plate,v.model,v.fleet,v.customer,c.name customer_name,v.active,(select max(km) from orders o where o.vehicle=v.id and o.status='concluida') last_km from vehicles v join customers c on c.id=v.customer order by plate",
              )
            ).rows,
        members: (
          await db.query(
            `select u.id,u.name,m.id member,m.role,m.active from memberships m join accounts u on u.id=m.actor where m.tenant=$1 and m.branch=$2 and ($3::boolean=false or m.actor=$4) order by u.name`,
            [a.tenant, a.branch, tech, a.actor],
          )
        ).rows,
      };
    });
  }
  @Post("registry/:kind") async add(
    @Req() req: Request,
    @Param("kind") key: string,
    @Body() raw: unknown,
  ) {
    const kind = z.enum(kinds).parse(key);
    return scoped(req, async (db, a) => {
      permit(a, kind === "services" ? "catalog" : "draft");
      let result;
      if (kind === "services") {
        const v = c.service.parse(raw);
        result = await db.query(
          "insert into services(name,price) values($1,$2) returning id",
          [v.name, v.price],
        );
      } else if (kind === "vehicles") {
        const v = c.vehicle.parse(raw);
        if (!c.brazilianPlate.test(v.plate)) permit(a, "manage");
        requireThat(
          (
            await db.query(
              "select id from customers where active and id=$1 for share",
              [v.customer],
            )
          ).rowCount,
          422,
          "Cliente indisponível.",
        );
        const fleet = v.fleetId
          ? (
              await db.query(
                "select name from fleets where id=$1 and customer=$2 and active for share",
                [v.fleetId, v.customer],
              )
            ).rows[0]
          : null;
        requireThat(
          !v.fleetId || fleet,
          422,
          "Frota incompatível com o cliente.",
        );
        result = await db.query(
          "insert into vehicles(plate,model,customer,fleet,fleet_id,plate_exception_reason) values($1,$2,$3,$4,$5,$6) returning id",
          [
            v.plate,
            v.model,
            v.customer,
            fleet?.name || v.fleet,
            v.fleetId,
            v.plateExceptionReason ?? "",
          ],
        );
      } else {
        const v = c.customer.parse(raw);
        result = await db.query(
          "insert into customers(name,contact) values($1,$2) returning id",
          [v.name, v.contact],
        );
      }
      await audit(db, a, kind + ".criado", result.rows[0].id);
      return result.rows[0];
    });
  }
  @Patch("registry/:kind/:id") async update(
    @Req() req: Request,
    @Param("kind") key: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const kind = z.enum(kinds).parse(key);
    c.uuid.parse(id);
    return scoped(req, async (db, a) => {
      permit(a, kind === "services" ? "catalog" : "draft");
      const input = z
        .strictObject({
          active: z.boolean().optional(),
          price: (kind === "services" ? c.price : z.never()).optional(),
        })
        .refine((v) => Object.values(v).some((x) => x !== undefined))
        .parse(raw);
      const result =
        kind === "services"
          ? await db.query(
              "update services set active=coalesce($1,active),price=coalesce($2,price) where id=$3 returning id",
              [input.active, input.price, id],
            )
          : await db.query(
              "update " + kind + " set active=$1 where id=$2 returning id",
              [input.active, id],
            );
      requireThat(result.rowCount, 404, "Cadastro não encontrado.");
      await audit(db, a, kind + ".alterado", id, input);
      return { id };
    });
  }
}
