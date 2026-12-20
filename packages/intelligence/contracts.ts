import { z } from "zod";
export const reports = {
  fleet: "Executivo da frota",
  costs: "Financeiro operacional",
  fuel: "Abastecimento",
  maintenance: "Manutenção",
  checks: "Não conformidades",
  stock: "Estoque e compras",
  tires: "Desempenho dos pneus",
  cpk: "CPK histórico",
  allocation: "Rateio por veículo",
  attribution: "Rateio por posição",
  readings: "Posições e desgaste",
  suppliers: "Fornecedores de combustível",
};
export const dimensions = {
  plate: "Veículo",
  model: "Modelo do veículo",
  layout: "Configuração",
  month: "Mês",
  unit: "Filial",
};
export const tireDimensions = {
  peerModel: "Medida e vida por marca e modelo",
  peerRetreader: "Medida e vida por recapadora",
  model: "Marca e modelo",
  brand: "Marca",
  size: "Medida",
  life: "Vida",
  type: "Novo ou recapado",
  fire: "Carcaça",
  retreader: "Recapadora",
  month: "Mês de encerramento",
};
export const filters = z
  .strictObject({
    report: z.enum(
      Object.keys(reports) as [
        keyof typeof reports,
        ...(keyof typeof reports)[],
      ],
    ),
    from: z.iso.date(),
    to: z.iso.date(),
    vehicle: z.uuid().optional(),
    unit: z.uuid().optional(),
    category: z.enum(["preventiva", "corretiva"]).optional(),
    group: z
      .enum([
        "plate",
        "model",
        "layout",
        "month",
        "unit",
        "brand",
        "size",
        "life",
        "type",
        "fire",
        "retreader",
        "peerModel",
        "peerRetreader",
      ])
      .optional(),
    page: z.coerce.number().int().min(0).max(400).default(0),
  })
  .refine(
    (f) =>
      f.from <= f.to && Date.parse(f.to) - Date.parse(f.from) <= 366 * 86400000,
  );
export type Filters = z.infer<typeof filters>;
export const categories = {
  groove: "Sulco crítico",
  pressure: "Pressão baixa",
  wear: "Desgaste irregular",
  service: "Manutenção",
  check: "Inspeções",
  license: "CNH",
  fuel: "Consumo",
  stock: "Estoque",
  cost: "Custos",
  sync: "Sincronização",
  purchase: "Compras",
};
const range = (min: number, max: number) => z.number().int().min(min).max(max);
export const preferences = z.strictObject({
  groove: range(16, 200),
  psi: range(1, 200).nullable(),
  spread: range(1, 100),
  days: range(0, 90),
  drop: range(5, 95),
  muted: z
    .array(
      z.enum(
        Object.keys(categories) as [
          keyof typeof categories,
          ...(keyof typeof categories)[],
        ],
      ),
    )
    .max(11),
});
export type Rules = z.infer<typeof preferences>;
export const defaults: Rules = {
  groove: 16,
  psi: null,
  spread: 20,
  days: 7,
  drop: 20,
  muted: [],
};
export const routing = z.object({
  action: z.literal("route"),
  mutationId: z.uuid(),
  code: z.enum(Object.keys(categories) as (keyof typeof categories)[]),
  destination: z.union([z.enum(["todos", "admin", "gestor_frota"]), z.uuid()]),
});
export const notify = z.discriminatedUnion("action", [
  routing,
  z.object({ action: z.literal("evaluate"), mutationId: z.uuid() }),
  z.object({ action: z.literal("read"), id: z.uuid(), mutationId: z.uuid() }),
  z.object({
    action: z.literal("configure"),
    rules: preferences,
    mutationId: z.uuid(),
  }),
]);
export type Result = {
  title: string;
  definition: string;
  scope: string;
  columns: string[];
  rows: (number | string | null)[][];
  total: number;
  units: { id: string; name: string }[];
  vehicles: { id: string; plate: string }[];
};
export type Inbox = {
  recipients: { actor: string; name: string; role: string }[];
  routes: { code: keyof typeof categories; destination: string }[];
  job?: { failures: number; due: string; last_success: string | null };
  rules: Rules;
  unread: number;
  rows: {
    id: string;
    code: keyof typeof categories;
    title: string;
    route: string;
    priority: number;
    created: string;
    resolved: string | null;
    seen: string | null;
  }[];
  more: boolean;
  last: string | null;
};

export const reversal = z.strictObject({
  mutationId: z.uuid(),
  entry: z.uuid(),
  fuel: z.literal(true).optional(),
  reason: z.string().trim().min(5).max(300),
});
