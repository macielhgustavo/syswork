import { Controller, Get, Query, Req } from "@nestjs/common";
import type { Request } from "express";
import { filters, queryScope } from "./orders";
import { permit, scoped } from "./security";
@Controller("reports")
export class Analytics {
  @Get() async report(@Req() req: Request, @Query() raw: unknown) {
    return scoped(req, async (db, a) => {
      permit(a, "export");
      const { where, args } = queryScope(a, filters.parse(raw));
      const source =
        "with cohort as(select o.* from orders o where " + where + ") ";
      const summary = (
        await db.query(
          source +
            `select count(*)::int orders,count(*) filter(where status='concluida')::int completed,
 round((percentile_cont(0.5) within group(order by extract(epoch from(completed_at-opened_at))/60.0) filter(where status='concluida'))::numeric,1)::float8 median_minutes,
 count(*) filter(where status='concluida' and exists(select 1 from events e join events prev on prev.order_id=e.order_id and prev.version=e.version-1 where e.order_id=cohort.id and e.action='Em execução' and prev.action='Em revisão'))::int reworked,
 coalesce(sum(total) filter(where status='concluida'),0)::float8 billed,
 (select coalesce(sum(amount),0)::float8 from payments p join cohort c on c.id=p.order_id) received from cohort`,
          args,
        )
      ).rows[0];
      const services = (
        await db.query(
          source +
            `select i.name,sum(i.quantity)::float8/1000 quantity,sum(i.amount)::float8 subtotal,count(distinct c.id)::int orders from cohort c join items i on i.order_id=c.id where c.status='concluida' group by i.name order by quantity desc,i.name limit 50`,
          args,
        )
      ).rows;
      const staff = (
        await db.query(
          source +
            `select assignee_name name,count(*)::int orders,coalesce(sum(total),0)::float8 billed from cohort where status='concluida' group by assignee,assignee_name order by orders desc,assignee_name limit 50`,
          args,
        )
      ).rows;
      const clients = (
        await db.query(
          source +
            `select customer_name name,count(*)::int orders,coalesce(sum(total),0)::float8 billed from cohort where status='concluida' group by customer_name order by orders desc,customer_name limit 50`,
          args,
        )
      ).rows;
      return { summary, services, staff, clients };
    });
  }
}
