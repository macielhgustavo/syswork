import { Controller, Get, Query, Req, Res, Param } from "@nestjs/common";
import type { Request, Response } from "express";
import PDFDocument from "pdfkit";
import writeXlsxFile, { type Row } from "write-excel-file/node";
import { z } from "zod";
import {
  filters,
  reports,
  type Result,
  type Filters,
} from "../../../packages/intelligence/contracts";
import { setScope, type Db } from "../../../packages/db";
import { audit, permit, requireThat, scoped, type Actor } from "./security";
import { queryFor } from "./metrics";

export async function analyse(
  db: Db,
  a: Actor,
  f: Filters,
  exporting = false,
): Promise<Result> {
  requireThat(
    a.segment === "transportadora",
    403,
    "Exclusivo para transportadoras.",
  );
  permit(a, "fleet_cost_view");
  requireThat(!(await db.query("select from subscriptions s join platform_plans p on p.id=s.plan where s.tenant=$1 and not p.intelligence",[a.tenant])).rowCount,403,"Intelligence indisponível neste plano.");
  const plan = queryFor(f);
  const units = (
    await db.query(
      `select b.id,b.name,m.role from memberships m join branches b on b.tenant=m.tenant and b.id=m.branch
where m.tenant=$1 and m.actor=$2 and m.active and b.active and m.role in ('gestor_frota','admin','financeiro') order by b.name,b.id for share of m`,
      [a.tenant, a.actor],
    )
  ).rows;
  const compare = f.group === "unit";
  requireThat(
    !compare || (!f.vehicle && !f.unit && units.length <= 20),
    422,
    "Compare até 20 filiais sem selecionar placa ou unidade.",
  );
  const selected = compare
    ? units
    : units.filter((u) => u.id === (f.unit ?? a.branch));
  requireThat(selected.length > 0, 403, "Filial indisponível.");
  const rows: Result["rows"] = [],
    vehicles: Result["vehicles"] = [];
  let total = 0;
  const limit = exporting ? 10001 : 25;
  for (const unit of selected) {
    requireThat(
      f.report !== "checks" || unit.role !== "financeiro",
      403,
      "Inspeções restritas à gestão.",
    );
    await setScope(db, { tenant: a.tenant, branch: unit.id });
    await db.query(
      "select set_config('TimeZone',coalesce((select timezone from policies limit 1),(select timezone from organizations where id=$1)),true)",
      [a.tenant],
    );
    if (!compare) {
      const list = await db.query(
        "select id,plate from vehicles where ownership='propria' order by plate,id",
      );
      vehicles.push(...list.rows);
      requireThat(
        !f.vehicle || vehicles.some((v) => v.id === f.vehicle),
        404,
        "Veículo indisponível.",
      );
    }
    const result = await db.query({
      text: `select q.*,count(*) over() from (${plan.sql}) q limit $5 offset $6`,
      values: [
        f.from,
        f.to,
        f.vehicle ?? null,
        f.category ?? null,
        limit,
        exporting ? 0 : f.page * 25,
      ],
      rowMode: "array",
    });
    total += Number(result.rows[0]?.at(-1) ?? 0);
    for (const row of result.rows) {
      const cells = row
        .slice(0, -1)
        .map((value, i) =>
          value !== null &&
          [20, 21, 23, 1700, 700, 701].includes(result.fields[i].dataTypeID)
            ? Number(value)
            : value,
        );
      if (compare) cells[0] = unit.name;
      rows.push(cells);
    }
  }
  await setScope(db, a);
  requireThat(
    !exporting || total <= 10000,
    422,
    "Mais de 10 mil linhas. Reduza o período.",
  );
  const scope = [
    a.org,
    compare ? "Filiais autorizadas" : selected[0].name,
    f.from + " a " + f.to,
    vehicles.find((x) => x.id === f.vehicle)?.plate,
    f.category,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    title: reports[f.report],
    definition: plan.definition,
    scope,
    columns: plan.columns,
    rows,
    total,
    units: units.map(({ id, name }) => ({ id, name })),
    vehicles,
  };
}
async function excel(r: Result) {
  const line = (cells: (string | number | null)[], header = false): Row =>
    cells.map((value) =>
      value === null
        ? null
        : typeof value === "number"
          ? { type: Number, value }
          : {
              type: String,
              value,
              ...(header
                ? {
                    backgroundColor: "#0B1C31",
                    color: "#FFFFFF",
                    fontWeight: "bold" as const,
                  }
                : {}),
            },
    );
  return writeXlsxFile([
    {
      sheet: "Indicadores",
      columns: r.columns.map((c, i) => ({
        width: i === 0 ? 34 : Math.max(20, c.length + 4),
      })),
      data: [line(r.columns, true), ...r.rows.map((row) => line(row))],
    },
    {
      sheet: "Critérios",
      columns: [{ width: 32 }, { width: 105 }],
      data: [
        line(["Syswork Intelligence", r.title], true),
        line(["Seleção", r.scope]),
        line(["Método", r.definition]),
        line(["Registros", r.total]),
        line(["Em branco", "Sem base suficiente"]),
        line(["Gerado em UTC", new Date().toISOString()]),
      ],
    },
  ]).toBuffer();
}
function pdf(r: Result) {
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: 32,
    autoFirstPage: false,
    info: { Title: r.title },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b) => chunks.push(b));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const width = 777,
    cell = width / (r.columns.length + 0.65);
  let y = 0,
    page = 0;
  function line(values: Result["rows"][number], header = false) {
    let x = 32;
    const items = values.map((v, i) => ({
      label:
        v === null
          ? "—"
          : typeof v === "number"
            ? v.toLocaleString("pt-BR", { maximumFractionDigits: 5 })
            : v,
      w: i ? cell : cell * 1.65,
    }));
    doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(8.5);
    const height = Math.max(
      23,
      ...items.map(
        ({ label, w }) => doc.heightOfString(label, { width: w - 10 }) + 13,
      ),
    );
    if (!header && y + height > 537) start();
    doc.rect(x, y, width, height).fill(header ? "#123255" : "#F2F5F9");
    for (const { label, w } of items) {
      doc
        .font(header ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8.5)
        .fillColor(header ? "white" : "#123255")
        .text(label, x + 5, y + 6, { width: w - 10 });
      x += w;
    }
    y += height + 2;
  }
  function start() {
    doc.addPage();
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor("#095FC5")
      .text("SYSWORK    /    INTELLIGENCE", 32, 28);
    doc.fillColor("#12263E").fontSize(19).text(r.title, 32, 47);
    doc.font("Helvetica").fontSize(10).text(r.scope, 32, 74, { width });
    doc
      .fillColor("#53657B")
      .fontSize(9)
      .text(r.definition, 32, doc.y + 6, { width });
    y = doc.y + 12;
    doc.text(
      r.total +
        " registros    /    — sem base suficiente    /    " +
        new Date().toISOString() +
        "    /    " +
        ++page,
      32,
      548,
    );
    line(r.columns, true);
  }
  start();
  for (const row of r.rows) line(row);
  doc.end();
  return done;
}
@Controller("frota/intelligence")
export class Intelligence {
  @Get() get(@Req() req: Request, @Query() raw: unknown) {
    const f = filters.parse(raw);
    return scoped(req, (db, a) => analyse(db, a, f));
  }
  @Get(":format") async file(
    @Req() req: Request,
    @Param("format") rawFormat: string,
    @Query() raw: unknown,
    @Res() res: Response,
  ) {
    const f = filters.parse(raw),
      format = z.enum(["pdf", "xlsx"]).parse(rawFormat);
    const bytes = await scoped(req, async (db, a) => {
      const r = await analyse(db, a, f, true);
      requireThat(
        format !== "pdf" || r.total <= 1500,
        422,
        "Use XLSX ou reduza para até 1.500 linhas.",
      );
      const b = await (format === "pdf" ? pdf(r) : excel(r));
      requireThat(
        b.length <= 4000000,
        422,
        "Arquivo grande. Reduza o período.",
      );
      await audit(db, a, "intelligence.export", null, {
        ...f,
        format,
        rows: r.total,
      });
      return b;
    });
    res.setHeader("Cache-Control", "private, no-store");
    res
      .attachment("Syswork-" + f.report + "-" + f.to + "." + format)
      .send(bytes);
  }
}
