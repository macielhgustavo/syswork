import { z } from "zod";
const id = z.uuid(),
  base = { mutationId: id },
  text = z.string().trim().min(1).max(160);
const severity = z.enum(["baixa", "media", "critica"]);
export const question = z
  .strictObject({
    label: text,
    type: z.enum(["sim", "numero", "texto"]),
    severity,
    min: z.number().optional(),
    max: z.number().optional(),
  })
  .refine((q) => q.min === undefined || q.max === undefined || q.min <= q.max);
export const answer = z.union([
  z.boolean(),
  z.number(),
  z.string().trim().min(1).max(500),
]);
export const check = z.strictObject({
  ...base,
  kind: z.literal("check"),
  target: id,
  shift: id,
  template: id,
  observedAt: z.iso.datetime(),
  answers: z.array(answer).min(1).max(40),
  issue: z.string().trim().max(500),
  severity,
  photo: z.string().min(16).max(1400000).optional(),
});
const version = z.int().positive();
export const command = z.discriminatedUnion("kind", [
  check,
  z.strictObject({
    ...base,
    kind: z.literal("driver"),
    id: id.optional(),
    version: version.optional(),
    name: text,
    operator: id.nullable(),
    license: z
      .string()
      .regex(/^\d{11}$/)
      .optional(),
    category: z.enum(["A", "B", "C", "D", "E", "AB", "AC", "AD", "AE"]),
    expires: z.iso.date(),
    availability: z.enum(["disponivel", "afastado", "inativo"]),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("assign"),
    driver: id,
    vehicle: id,
  }),
  z.strictObject({ ...base, kind: z.literal("release"), id }),
  z.strictObject({
    ...base,
    kind: z.literal("template"),
    series: id.optional(),
    version: version.optional(),
    name: text,
    phase: z.enum(["pre", "pos"]),
    questions: z.array(question).min(1).max(40),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("review"),
    id,
    decision: z.enum(["aprovada", "rejeitada"]),
    note: text,
  }),
  z.strictObject({ ...base, kind: z.literal("service"), name: text }),
  z.strictObject({
    ...base,
    kind: z.literal("plan"),
    vehicle: id,
    service: id,
    km: z.int().min(1).max(1000000).optional(),
    days: z.int().min(1).max(3650).optional(),
  }),
  z.strictObject({ ...base, kind: z.literal("evaluate") }),
  z.strictObject({
    ...base,
    kind: z.literal("repair"),
    vehicle: id,
    title: text,
    severity,
    scheduled: z.iso.date(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("delegate"),
    id,
    version,
    assignee: id,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("line"),
    id,
    version,
    type: z.enum(["peca", "servico"]),
    name: text,
    qty: z.int().min(1).max(10000),
    cents: z.int().min(0).max(100000000),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("advance"),
    id,
    version,
    next: z.enum(["entrada", "execucao", "revisao", "concluida"]),
    report: text.optional(),
  }),
]);
export type Check = z.infer<typeof check>;
export type Question = z.infer<typeof question>;
export type Command = z.infer<typeof command>;
export type Shift = {
  id: string;
  driver: string;
  operator: string;
  driver_name: string;
  vehicle: string;
  plate: string;
  at: string;
  ended: string | null;
};
export type Template = {
  id: string;
  series: string;
  name: string;
  at: string;
  phase: "pre" | "pos";
  questions: Question[];
  version: number;
};
export type RecordCheck = Pick<
  Check,
  "shift" | "template" | "answers" | "issue"
> & { severity: string } & {
  series: string;
  id: string;
  photo: boolean;
  decision: string | null;
  note: string;
  observed: string;
  inspection_order?: string;
};
export type WorkOrder = {
  id: string;
  vehicle: string;
  plate: string;
  title: string;
  severity: string;
  status: string;
  assignee: string | null;
  scheduled: string;
  inspection: string | null;
  plan: string | null;
  version: number;
  at: string;
  entered: string;
  started: string;
  finished: string;
  report: string;
  cost?: number;
  lines?: { type: string; name: string; qty: number; cents: number }[];
};
export type Operations = {
  offline?: boolean;
  today: string;
  drivers: {
    id: string;
    name: string;
    suffix: string;
    expires: string;
    category: string;
    availability: string;
    version: number;
    operator: string;
    days: number;
  }[];
  vehicles: { id: string; plate: string; odometer_km: number | null }[];
  people: { id: string; name: string; role: string }[];
  shifts: Shift[];
  templates: Template[];
  checks: RecordCheck[];
  orders: WorkOrder[];
  services: { id: string; name: string }[];
  plans: {
    id: string;
    vehicle: string;
    plate: string;
    name: string;
    due_km: number | null;
    due_date: string | null;
    due: boolean;
    near: boolean;
    cycle: number;
  }[];
  history: {
    resource: string;
    action: string;
    stage: string;
    at: string;
    name: string;
  }[];
};
export function latest(templates: Template[]) {
  const versions = new Map<string, Template>();
  for (const t of templates) {
    if ((versions.get(t.series)?.version ?? 0) < t.version)
      versions.set(t.series, t);
  }
  return [...versions.values()];
}
export function missing(data: Operations) {
  const completed = new Set(data.checks.map((c) => c.shift + "/" + c.series));
  const pre = latest(data.templates.filter((t) => t.phase === "pre"));
  const post = data.templates.filter((t) => t.phase === "pos");
  return data.shifts.flatMap((s) => {
    // Uma publicação após o retorno não altera a obrigação da viagem encerrada.
    const ended = s.ended && Date.parse(s.ended);
    const required = ended
      ? latest(post.filter((t) => Date.parse(t.at) <= ended))
      : pre;
    return required
      .filter((t) => !completed.has(s.id + "/" + t.series))
      .map((t) => ({ s, t }));
  });
}
export const blocked = (o: WorkOrder) =>
  o.status !== "concluida" &&
  (o.status !== "aberta" || o.severity === "critica");
