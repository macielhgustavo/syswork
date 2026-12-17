import { z } from "zod";
const id = z.uuid(),
  base = { mutationId: id },
  name = z.string().trim().min(1).max(120),
  qty = z.int().positive().max(100000),
  cents = z.int().positive().max(100000000);
export const fuel = z.strictObject({
  ...base,
  kind: z.literal("fuel"),
  target: id,
  shift: id,
  observedAt: z.iso.datetime(),
  km: z.int().nonnegative().max(9999999),
  ml: z.int().positive().max(5000000),
  cents,
  full: z.boolean(),
  supplier: name,
  receipt: name,
  photo: z.string().min(16).max(1400000).optional(),
});
const stock = { ...base, item: id, depot: id, qty };
export const supply = z.discriminatedUnion("kind", [
  fuel,
  z.strictObject({
    ...base,
    kind: z.literal("reviewFuel"),
    id,
    state: z.enum(["aprovado", "rejeitado", "conciliado"]),
  }),
  z.strictObject({ ...base, kind: z.enum(["vendor", "depot"]), name }),
  z.strictObject({
    ...base,
    kind: z.literal("item"),
    name: name.refine((v) => !/\bpneus?\b/i.test(v)),
    category: z.enum(["peca", "produto", "insumo"]),
    minimum: z.int().min(0).max(100000),
  }),
  z.strictObject({ ...stock, kind: z.literal("buy"), vendor: id, cents }),
  z.strictObject({ ...base, kind: z.literal("approve"), id }),
  z.strictObject({ ...base, kind: z.literal("receive"), id, qty }),
  z.strictObject({ ...stock, kind: z.literal("in"), cents }),
  z.strictObject({ ...stock, kind: z.enum(["reserve", "release"]), order: id }),
  z.strictObject({
    ...stock,
    kind: z.enum(["out", "consume"]),
    order: id.optional(),
    cents,
  }),
]);
export type Supply = z.infer<typeof supply>;
export type Fill = {
  id: string;
  vehicle: string;
  plate: string;
  observed: string;
  km: number;
  ml: number;
  cents: number;
  full: boolean;
  state: string;
  supplier: string;
  receipt: string;
  proof: boolean;
};
export function intervals(fills: Fill[]) {
  const open = new Map<
    string,
    { start: Fill; ml: number; cents: number; last: number }
  >();
  const result: {
    plate: string;
    vehicle: string;
    start: string;
    end: string;
    km: number;
    ml: number;
    cents: number;
  }[] = [];
  for (const f of [...fills].sort(
    (a, b) => Date.parse(a.observed) - Date.parse(b.observed),
  )) {
    if (f.state !== "conciliado") {
      open.delete(f.vehicle);
      continue;
    }
    const current = open.get(f.vehicle);
    if (current && f.km > current.last) {
      current.ml += f.ml;
      current.cents += f.cents;
      current.last = f.km;
      if (f.full)
        result.push({
          plate: f.plate,
          vehicle: f.vehicle,
          start: current.start.observed,
          end: f.observed,
          km: f.km - current.start.km,
          ml: current.ml,
          cents: current.cents,
        });
    } else open.delete(f.vehicle);
    if (f.full) open.set(f.vehicle, { start: f, ml: 0, cents: 0, last: f.km });
  }
  return result;
}
