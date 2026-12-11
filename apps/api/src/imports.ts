import { Controller, Post, Body, Req, Param } from "@nestjs/common";
import type { Request } from "express";
import { parse } from "csv-parse/sync";
import { readSheet } from "read-excel-file/node";
import yauzl from "yauzl";
import { z } from "zod";
import { audit, Fault, once, permit, requireThat, scoped } from "./security";
import * as c from "../../../packages/contracts";
const input = z.strictObject({
  format: z.enum(["csv", "xlsx"]),
  data: z.string().min(1).max(1400000),
  delimiter: z.enum([";", ","]).default(";"),
  mapping: z.record(z.string(), z.string().max(100)),
  confirm: z.boolean(),
  mutationId: c.uuid,
});
async function verifyZip(data: Buffer) {
  await new Promise<void>((ok, fail) => {
    yauzl.fromBuffer(data, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return fail(Error());
      let bytes = 0,
        entries = 0;
      zip.on("entry", (e) => {
        bytes += e.uncompressedSize;
        if (++entries > 100 || bytes > 4000000) {
          zip.close();
          fail(Error());
        } else if (/^xl\/worksheets\/[^/]+\.xml$/i.test(e.fileName)) {
          zip.openReadStream(e, (error, stream) => {
            if (error || !stream) {
              zip.close();
              fail(Error());
              return;
            }
            const chunks: Buffer[] = [];
            stream.on("data", (chunk) => chunks.push(chunk));
            stream.on("error", fail);
            stream.on("end", () => {
              const xml = Buffer.concat(chunks).toString("utf8");
              const invalid =
                /<(?:[a-z]+:)?f(?:\s|>)/i.test(xml) ||
                Array.from(xml.matchAll(/\br="([A-Z]+)([0-9]+)"/g)).some(
                  (m) => m[1].length > 2 || Number(m[2]) > 501,
                );
              if (invalid) {
                zip.close();
                fail(Error());
              } else zip.readEntry();
            });
          });
        } else zip.readEntry();
      });
      zip.on("error", fail);
      zip.on("end", ok);
      zip.readEntry();
    });
  });
}
async function rowsOf(v: z.infer<typeof input>) {
  try {
    const data = Buffer.from(v.data, "base64");
    if (v.format === "csv")
      return parse(data, {
        bom: true,
        delimiter: v.delimiter,
        skip_empty_lines: true,
        max_record_size: 5000,
        to: 502,
      }) as string[][];
    await verifyZip(data);
    const matrix = await readSheet(data, 1);
    if (matrix.length > 501 || matrix.some((row) => row.length > 50))
      throw Error();
    return matrix.map((row) => row.map((cell) => String(cell ?? "")));
  } catch {
    throw new Fault(
      422,
      "ARQUIVO",
      "Arquivo inválido. Use CSV UTF-8 ou XLSX simples com até 500 linhas e sem fórmulas.",
    );
  }
}
@Controller("imports")
export class Imports {
  @Post(":kind") async execute(
    @Req() req: Request,
    @Param("kind") k: string,
    @Body() raw: unknown,
  ) {
    const kind = z.enum(["customers", "services", "vehicles"]).parse(k),
      v = input.parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, kind === "services" ? "catalog" : "draft");
      const matrix = await rowsOf(v),
        headers = matrix.shift() || [];
      requireThat(
        matrix.length > 0 && matrix.length <= 500 && headers.length <= 50,
        422,
        "Use de 1 a 500 registros e até 50 colunas.",
      );
      requireThat(
        new Set(headers).size === headers.length,
        422,
        "Cabeçalhos duplicados.",
      );
      const fields =
        kind === "customers"
          ? ["name", "contact"]
          : kind === "services"
            ? ["name", "price"]
            : ["plate", "customer", "model", "fleet"];
      const customers = (
        await db.query("select id,name from customers where active")
      ).rows;
      const existing = (
        await db.query(
          "select " +
            (kind === "vehicles" ? "plate" : "name") +
            " as key from " +
            kind,
        )
      ).rows;
      const seen = new Set(existing.map((r) => r.key.toLowerCase()));
      const preview = matrix.map((row, i) => {
        const val = (f: string) =>
          (row[headers.indexOf(v.mapping[f] || f)] || "").trim();
        let record: any,
          err = "";
        try {
          if (kind === "services") {
            const amount = val("price");
            if (!/^\d+(?:[.,]\d{1,2})?$/.test(amount))
              throw Error("Preço inválido");
            record = c.service.parse({
              name: val("name"),
              price: Math.round(Number(amount.replace(",", ".")) * 100),
            });
          } else if (kind === "customers")
            record = c.customer.parse({
              name: val("name"),
              contact: val("contact"),
            });
          else
            record = c.vehicle.parse({
              plate: val("plate"),
              model: val("model"),
              fleet: val("fleet"),
              customer: customers.find(
                (s) => s.name.toLowerCase() === val("customer").toLowerCase(),
              )?.id,
            });
          const key = (record.plate || record.name).toLowerCase();
          if (seen.has(key)) throw Error("Duplicado na unidade ou no arquivo.");
          seen.add(key);
        } catch (e) {
          err =
            e instanceof z.ZodError
              ? "Campo inválido: " +
                e.issues.map((x) => x.path.join(".")).join(", ")
              : (e as Error).message;
        }
        return { line: i + 2, record: record || null, error: err };
      });
      if (!v.confirm) return { headers, fields, preview };
      return once(db, a, v.mutationId, "import/" + kind, v, async () => {
        requireThat(
          preview.every((p) => !p.error),
          422,
          "Corrija os erros da prévia antes de importar.",
        );
        for (const p of preview) {
          const keys = Object.keys(p.record);
          await db.query(
            "insert into " +
              kind +
              "(" +
              keys.join(",") +
              ") values(" +
              keys.map((_, i) => "$" + (i + 1)).join(",") +
              ")",
            Object.values(p.record),
          );
        }
        await audit(db, a, "importacao." + kind, null, {
          count: preview.length,
        });
        return { count: preview.length };
      });
    });
  }
}
