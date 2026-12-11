import { z } from "zod";
export const orderFields = [
  "external_id",
  "numero_os",
  "data",
  "placa",
  "motorista",
  "vendedor",
  "frota",
  "km",
  "ocorrencia",
  "total",
  "forma_pagamento",
  "alinhador",
  "status",
  "updated_at",
  "version",
] as const;
export const itemFields = [
  "external_item_id",
  "external_id",
  "servico",
  "quantidade",
  "valor_unitario",
  "total_item",
  "status",
] as const;
const column = z
  .string()
  .trim()
  .regex(
    /^[\p{L}_][\p{L}\p{N}_ ]{0,49}$/u,
    "Use um cabeçalho de 1 a 50 caracteres.",
  );
export const mapping = z
  .strictObject({
    orders: z.record(z.enum(orderFields), column),
    items: z.record(z.enum(itemFields), column),
  })
  .refine(
    (m) =>
      [m.orders, m.items].every((cols) => {
        const names = Object.values(cols).map((s) =>
          s.toLocaleLowerCase("pt-BR"),
        );
        return new Set(names).size === names.length;
      }),
    "Os nomes das colunas devem ser únicos em cada tabela.",
  );
export type Mapping = z.infer<typeof mapping>;
export const defaultMapping = mapping.parse({
  orders: Object.fromEntries(orderFields.map((k) => [k, k])),
  items: Object.fromEntries(itemFields.map((k) => [k, k])),
});
function mapRow(
  columns: Record<string, string>,
  values: Record<string, unknown>,
) {
  return Object.fromEntries(
    Object.entries(columns).map(([field, name]) => [name, values[field]]),
  );
}
export function excelDocument(s: any) {
  const m = mapping.parse(s.excelMapping ?? defaultMapping);
  const row = mapRow(m.orders, {
    external_id: s.id,
    numero_os: s.number,
    data: s.opened_at,
    placa: s.plate,
    motorista: s.driver,
    vendedor: s.seller,
    frota: s.fleet,
    km: s.km,
    ocorrencia: s.occurrence,
    total: s.total / 100,
    forma_pagamento: s.method,
    alinhador: s.assignee_name,
    status: s.status,
    updated_at: s.updated_at,
    version: s.version,
  });
  const items = s.items.map((i: any) =>
    mapRow(m.items, {
      external_item_id: i.id,
      external_id: s.id,
      servico: i.name,
      quantidade: i.quantity / 1000,
      valor_unitario: i.price / 100,
      total_item: i.amount / 100,
      status: s.status,
    }),
  );
  return { order: row, items };
}
