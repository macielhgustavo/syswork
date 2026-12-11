import writeXlsxFile, { type Row } from "write-excel-file/node";
import { states, type State } from "../../../packages/domain";
const money = (minor: number) => ({
  type: Number,
  value: minor / 100,
  format: '"R$" #,##0.00',
});
const txt = (value: string) => ({ type: String, value });
const columnNames = (names: string[]): Row =>
  names.map((value) => ({
    type: String,
    value,
    fontWeight: "bold",
    backgroundColor: "#4245B7",
    color: "#FFFFFF",
  }));
export function workbook(
  orders: Record<string, any>[],
  items: Record<string, any>[],
) {
  const os: Row[] = [
    columnNames([
      "ID externo",
      "Número",
      "Abertura (UTC)",
      "Cliente",
      "Placa",
      "Motorista",
      "Vendedor",
      "Frota",
      "KM",
      "Ocorrência",
      "Alinhador",
      "Estado",
      "Forma prevista",
      "Subtotal",
      "Desconto",
      "Total",
      "Versão",
    ]),
  ];
  for (const o of orders)
    os.push([
      txt(o.id),
      o.number,
      { type: Date, value: new Date(o.opened_at), format: "dd/mm/yyyy hh:mm" },
      ...[o.customer_name, o.plate, o.driver, o.seller, o.fleet].map(txt),
      o.km,
      ...[
        o.occurrence,
        o.assignee_name,
        states[o.status as State],
        o.method,
      ].map(txt),
      money(o.subtotal),
      money(o.discount),
      money(o.total),
      o.version,
    ]);
  const lines: Row[] = [
    columnNames([
      "ID do item",
      "ID da OS",
      "Número",
      "Serviço",
      "Quantidade",
      "Valor unitário",
      "Total",
    ]),
  ];
  for (const i of items)
    lines.push([
      txt(i.id),
      txt(i.order_id),
      i.number,
      txt(i.name),
      i.quantity / 1000,
      money(i.price),
      money(i.amount),
    ]);
  return writeXlsxFile([
    { sheet: "OS", data: os, columns: os[0].map(() => ({ width: 23 })) },
    {
      sheet: "Itens",
      data: lines,
      columns: lines[0].map(() => ({ width: 23 })),
    },
  ]).toBuffer();
}
