import { Controller, Get, Post, Param, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import PDFDocument from "pdfkit";
import { workbook } from "./workbook";
import { z } from "zod";
import { brl, osNumber } from "../../../packages/domain";
import { uuid } from "../../../packages/contracts";
import { audit, permit, requireThat, scoped } from "./security";
import { filters, order, queryScope } from "./orders";
export async function makePdf(s: Record<string, any>) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 46,
    info: { Title: osNumber(s.number) + " · v" + s.version },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b) => chunks.push(b));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc
    .fillColor("#323bad")
    .fontSize(12)
    .text("SYSWORK   /   ORDEM DE SERVIÇO")
    .moveDown()
    .fillColor("#151b29")
    .fontSize(28)
    .text(osNumber(s.number));
  doc
    .fontSize(12)
    .text(s.org + "  /  " + s.unit)
    .text(
      "Versão " +
        s.version +
        "  ·  Concluída em " +
        new Date(s.completed_at).toLocaleString("pt-BR", {
          timeZone: s.timezone,
        }),
    )
    .moveDown();
  for (const [label, value] of [
    ["Cliente", s.customer_name],
    ["Placa", s.plate],
    ["KM", s.km],
    ["Alinhador", s.assignee_name],
    ["Motorista", s.driver],
    ["Frota", s.fleet],
    ["Vendedor", s.seller],
    ["Forma prevista", s.method],
  ])
    doc.text(label + ": " + (value ?? "—"));
  doc.moveDown().font("Helvetica-Bold").text("Serviços").font("Helvetica");
  for (const i of s.items)
    doc.text(
      i.name +
        "   " +
        (i.quantity / 1000).toLocaleString("pt-BR") +
        " × " +
        brl(i.price) +
        "   " +
        brl(i.amount),
    );
  doc
    .moveDown()
    .text("Subtotal: " + brl(s.subtotal))
    .text("Desconto: " + brl(s.discount))
    .font("Helvetica-Bold")
    .text("Total: " + brl(s.total));
  if (s.occurrence)
    doc
      .moveDown()
      .font("Helvetica")
      .text("Ocorrência: " + s.occurrence);
  doc.end();
  return done;
}
@Controller()
export class Reports {
  @Get("dashboard") async dashboard(
    @Req() req: Request,
    @Query() raw: unknown,
  ) {
    const f = z
      .strictObject({
        days: z.coerce
          .number()
          .pipe(z.union([z.literal(7), z.literal(30), z.literal(90)]))
          .default(7),
        assignee: uuid.optional(),
        service: uuid.optional(),
      })
      .parse(raw);
    return scoped(req, async (db, a) => {
      const args = [
        f.days,
        a.timezone,
        a.role,
        a.actor,
        f.assignee ?? null,
        f.service ?? null,
      ];
      const source = `with dates as(select (now() at time zone $2)::date today), span as(select ((today-$1::int+1)::timestamp at time zone $2) since,today from dates), eligible as(select o.* from orders o where ($3::text<>'tecnico' or o.assignee=$4) and ($5::uuid is null or o.assignee=$5) and ($6::uuid is null or exists(select 1 from items i where i.order_id=o.id and i.service=$6))) `;
      const k = (
        await db.query(
          source +
            `select count(*) filter(where opened_at>=since)::int opened,count(*) filter(where status not in('concluida','cancelada'))::int active,count(*) filter(where completed_at>=since)::int completed,coalesce(sum(total) filter(where completed_at>=since),0)::float8 billed,
 (select coalesce(sum(p.amount),0)::float8 from payments p join eligible e on e.id=p.order_id where p.at>=(select since from span)) received,
 (select coalesce(sum(e.total-coalesce((select sum(p.amount) from payments p where p.order_id=e.id),0)),0)::float8 from eligible e where e.status='concluida') outstanding
 from eligible cross join span`,
          args,
        )
      ).rows[0];
      const series = (
        await db.query(
          source +
            `select d::date::text as "day",(select count(*)::int from eligible where (opened_at at time zone $2)::date=d::date) opened,(select count(*)::int from eligible where (completed_at at time zone $2)::date=d::date) completed from span,generate_series(today-$1::int+1,today,interval '1 day') d order by d`,
          args,
        )
      ).rows;
      const distribution = (
        await db.query(
          source +
            "select status,count(*)::int n from eligible cross join span where opened_at>=since group by status order by n desc,status",
          args,
        )
      ).rows;
      return { metrics: k, series, distribution };
    });
  }
  @Get("orders/:id/documents/:version") async pdf(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("version") version: string,
    @Res() res: Response,
  ) {
    const result = await scoped(req, async (db, a) => {
      await order(db, a, id);
      permit(a, "export");
      const rev = (
        await db.query(
          "select snapshot from revisions where order_id=$1 and version=$2",
          [id, z.coerce.number().int().positive().parse(version)],
        )
      ).rows[0];
      requireThat(rev, 404, "Documento não encontrado.");
      await audit(db, a, "pdf.exportado", id, { version });
      return rev.snapshot;
    });
    res
      .attachment(osNumber(result.number) + "-v" + version + ".pdf")
      .send(await makePdf(result));
  }
  @Get("exports/orders.xlsx") async xlsx(
    @Req() req: Request,
    @Query() raw: unknown,
    @Res() res: Response,
  ) {
    const f = filters.parse(raw);
    const source = await scoped(req, async (db, a) => {
      permit(a, "export");
      const { where, args } = queryScope(a, f);
      const orders = (
        await db.query(
          "select o.* from orders o where " +
            where +
            " order by o.number limit 5001",
          args,
        )
      ).rows;
      requireThat(
        orders.length <= 5000,
        422,
        "Restrinja o período para exportar até 5.000 OS.",
      );
      const items = (
        await db.query(
          "select i.*,o.number from items i join orders o on o.id=i.order_id where " +
            where +
            " order by o.number,i.name",
          args,
        )
      ).rows;
      await audit(db, a, "xlsx.exportado", null, { count: orders.length });
      return { orders, items };
    });
    res
      .attachment("syswork-ordens.xlsx")
      .send(await workbook(source.orders, source.items));
  }
  @Get("audit") async logs(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      permit(a, "manage");
      return (
        await db.query(
          "select action,resource,correlation,at from audit order by at desc limit 100",
        )
      ).rows;
    });
  }
  @Get("integrations") async jobs(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      permit(a, "manage");
      return (
        await db.query(
          "select j.id,o.number,j.version,j.status,j.attempts,j.last_error from outbox j join orders o on o.id=j.order_id order by o.number desc limit 100",
        )
      ).rows;
    });
  }
  @Post("integrations/:id/retry") async retry(
    @Req() req: Request,
    @Param("id") id: string,
  ) {
    uuid.parse(id);
    return scoped(req, async (db, a) => {
      permit(a, "manage");
      const q = await db.query(
        "update outbox set status='pendente',available_at=now(),attempts=0,last_error=null where id=$1 and status='falha'",
        [id],
      );
      requireThat(q.rowCount, 409, "Evento indisponível para reprocessamento.");
      await audit(db, a, "excel.reprocessado", id);
      return { ok: true };
    });
  }
}
