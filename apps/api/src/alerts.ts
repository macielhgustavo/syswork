import { Controller, Get, Req } from "@nestjs/common";
import type { Request } from "express";
import { scoped } from "./security";
@Controller("alerts")
export class Alerts {
  @Get() async active(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      // Each current condition yields at most one alert per entity. Clearing the condition clears the alert.
      return (
        await db.query(
          `select * from (
 select o.id,'order' kind,o.number,o.status::text state,o.updated_at as at from orders o
 where (o.status in ('aberta','revisao') and $1::text in ('admin','gestor','atendimento'))
 or (o.status='atribuida' and o.assignee=$2 and $1::text in ('admin','gestor','tecnico'))
 union all select j.id,'integration',o.number,'falha',j.available_at from outbox j join orders o on o.id=j.order_id where j.status='falha' and $1::text in ('admin','gestor')
 ) as active_alerts order by at desc,id limit 100`,
          [a.role, a.actor],
        )
      ).rows;
    });
  }
}
