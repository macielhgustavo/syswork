import { Controller, Get, Patch, Body, Req } from "@nestjs/common";
import type { Request } from "express";
import {
  defaultMapping,
  excelDocument,
  mapping,
} from "../../../packages/domain/excel";
import { audit, permit, scoped } from "./security";
@Controller("integrations/excel")
export class Excel {
  @Get("mapping") async config(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      permit(a, "manage");
      return (
        (await db.query("select mapping from excel_configuration")).rows[0]
          ?.mapping ?? defaultMapping
      );
    });
  }
  @Patch("mapping") async update(@Req() req: Request, @Body() raw: unknown) {
    const v = mapping.parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "manage");
      await db.query(
        "insert into excel_configuration(mapping) values($1) on conflict(tenant,branch) do update set mapping=excluded.mapping,updated_at=now()",
        [v],
      );
      await audit(db, a, "excel.mapeamento", null);
      return v;
    });
  }
  @Get("reconciliation") async reconcile(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      permit(a, "manage");
      const rows = (
        await db.query(`select distinct on(o.number) o.number,j.version,j.payload,j.status,e.version external_version,e.document
 from outbox j join orders o on o.id=j.order_id left join excel_mock e on e.external_id=j.order_id order by o.number desc,j.version desc limit 100`)
      ).rows;
      return rows.map((row) => {
        const expected = excelDocument(row.payload);
        const doc = row.document;
        // Compare using JSONB equality in spirit: deterministic keys, preserving the semantic order of OS items.
        const same = (a: unknown, b: unknown): boolean => {
          if (a === b) return true;
          if (!a || !b || typeof a !== "object" || typeof b !== "object")
            return false;
          const x = a as Record<string, unknown>,
            y = b as Record<string, unknown>;
          return (
            Object.keys(x).length === Object.keys(y).length &&
            Object.keys(x).every((k) => Object.hasOwn(y, k) && same(x[k], y[k]))
          );
        };
        const result = !doc
          ? "ausente"
          : row.external_version !== row.version
            ? "versão divergente"
            : same(doc, expected)
              ? "conciliado"
              : "conteúdo divergente";
        return {
          number: row.number,
          version: row.version,
          externalVersion: row.external_version,
          result,
        };
      });
    });
  }
}
