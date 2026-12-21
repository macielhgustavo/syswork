import { z } from "zod";
import {
  axleLayouts,
  MAX_COST,
  MAX_GROOVE,
  MAX_KM,
  parseDot,
  type MovementType,
} from "../domain/frota";
import { brazilianPlate, uuid } from "./index";

const text = (max: number) => z.string().trim().max(max);
const name = (max: number) => text(max).min(1, "Informe o nome.");
const km = z.int().min(0).max(MAX_KM);
const position = z.string().toUpperCase().regex(/^[0-9A-Z]{2,4}$/);
const layouts = Object.keys(axleLayouts) as [string, ...string[]];

export const fleetVehicle = z
  .strictObject({
    mutationId: uuid,
    plate: z
      .string()
      .toUpperCase()
      .transform((v) => v.replace(/[- ]/g, ""))
      .pipe(z.string().regex(brazilianPlate, "Placa fora do padrão brasileiro.")),
    kind: z.enum(["cavalo", "carreta", "truck"]),
    axleLayout: z.enum(layouts),
    spares: z.int().min(0).max(2).default(1),
    odometerKm: km.nullable().default(null),
    brand: text(60).default(""),
    model: text(120).default(""),
    year: z.int().min(1950).max(2100).nullable().default(null),
  })
  .refine((v) => axleLayouts[v.axleLayout].vehicle === v.kind, {
    message: "A configuração de eixos não corresponde ao tipo do veículo.",
    path: ["axleLayout"],
  });

export const odometer = z.strictObject({ mutationId: uuid, km });

export const tireCreate = z.strictObject({
  mutationId: uuid,
  fireNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{1,20}$/, "Use letras, números e hífen (até 20)."),
  model: uuid,
  size: uuid,
  dot: z
    .string()
    .trim()
    .default("")
    .refine((v) => {
      if (v === "") return true;
      try {
        parseDot(v);
        return true;
      } catch {
        return false;
      }
    }, "DOT deve ter 4 dígitos: semana (01–53) e ano."),
  life: z.int().min(0).max(9).default(0),
  costCents: z.int().min(0).max(MAX_COST),
  retreader: uuid.optional(),
});

const movementTypes = [
  "montagem",
  "rodizio",
  "retirada",
  "envio_recapagem",
  "retorno_recapagem",
  "conserto",
  "descarte",
] as const satisfies readonly MovementType[];

export const tireMovement = z
  .strictObject({
    mutationId: uuid,
    baseVersion: z.int().positive(),
    type: z.enum(movementTypes),
    vehicle: uuid.optional(),
    position: position.optional(),
    odometerKm: km.optional(),
    costCents: z.int().min(0).max(MAX_COST).default(0),
    retreader: uuid.optional(),
    reason: text(500).default(""),
  })
  .superRefine((v, ctx) => {
    const need = (ok: boolean, path: string, message: string) =>
      ok || ctx.addIssue({ code: "custom", path: [path], message });
    if (v.type === "montagem") {
      need(!!v.vehicle, "vehicle", "Informe o veículo.");
      need(!!v.position, "position", "Informe a posição.");
      need(v.odometerKm !== undefined, "odometerKm", "Informe o hodômetro.");
    }
    if (v.type === "rodizio") need(!!v.position, "position", "Informe a nova posição.");
    if (v.type === "retirada")
      need(v.odometerKm !== undefined, "odometerKm", "Informe o hodômetro.");
    if (v.type === "retorno_recapagem" || v.type === "conserto")
      need(v.costCents > 0, "costCents", "Informe o custo.");
    else need(v.costCents === 0, "costCents", "Esta movimentação não recebe custo.");
    if (v.type !== "retorno_recapagem" && v.type !== "envio_recapagem")
      need(!v.retreader, "retreader", "Recapadora só se aplica à recapagem.");
    if (v.type === "descarte") need(v.reason.length > 0, "reason", "Informe o motivo.");
  });

const occupant = z.strictObject({ id: uuid, baseVersion: z.int().positive(), position });
export const tireSwap = z.strictObject({
  mutationId: uuid,
  first: occupant,
  second: occupant,
  odometerKm: km.optional(),
  reason: text(500).default(""),
}).refine((v) => v.first.id.toLowerCase() !== v.second.id.toLowerCase()
  && v.first.position !== v.second.position, "Informe dois pneus e posições distintos.");

const swapped = z.strictObject({ id: uuid, version: z.int().positive(), position });
export const tireSwapResult = z.strictObject({
  correlationId: uuid, first: swapped, second: swapped,
});

export const tireInspection = z.strictObject({
  mutationId: uuid,
  baseVersion: z.int().positive().optional(),
  grooveExt: z.int().min(0).max(MAX_GROOVE),
  grooveCenter: z.int().min(0).max(MAX_GROOVE),
  grooveInt: z.int().min(0).max(MAX_GROOVE),
  pressurePsi: z.int().min(0).max(200),
  odometerKm: km.optional(),
});

export const catalogKinds = ["brands", "models", "sizes", "retreaders"] as const;
export const catalogEntry = {
  brands: z.strictObject({ name: name(60) }),
  models: z.strictObject({ brand: uuid, name: name(80) }),
  sizes: z.strictObject({
    name: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[0-9]{3}\/[0-9]{2} ?R[0-9]{2}(\.[0-9])?$/, "Ex.: 295/80 R22.5"),
  }),
  retreaders: z.strictObject({ name: name(80) }),
} as const;

export const tireList = z.strictObject({
  status: z.enum(["estoque", "montado", "recapagem", "descartado"]).optional(),
  q: text(40).optional(),
  risk: z.enum(["critico","atencao","ok","none"]).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  sort: z.enum(["fire_number","status","km","min_groove"]).default("fire_number"),
  direction: z.enum(["asc","desc"]).default("asc"),
});

export const tireHistory = z.strictObject({
  kind: z.enum(["movements","inspections"]),
  before: uuid,
});

export const idVersion = z.object({ id: uuid, version: z.int() });
export const rows = z.object({ rows: z.array(z.looseObject({ id: uuid })) });

export const costDecision = z.strictObject({
  mutationId: uuid,
  decision: z.enum(["aprovado", "rejeitado"]),
  note: name(500),
});

export const adjustment = z.strictObject({
  kind: z.enum(["km","custo"]), target: uuid,
  proposed: z.number().int().min(0).max(100_000_000),
  reason: z.string().trim().min(8).max(300),
});
export const adjustmentSubmit = adjustment.extend({mutationId:uuid, preview:z.string().length(64)});
export const adjustmentReview = z.strictObject({
  mutationId:uuid, accepted:z.boolean(), reason:z.string().trim().min(8).max(300),
});
export const costReversal = z.strictObject({
  mutationId: uuid,
  reason: z
    .string()
    .trim()
    .min(5, "Informe o motivo do estorno.")
    .max(300),
});

const capture = {
  mutationId: uuid,
  target: uuid,
  observedAt: z.iso.datetime(),
};
export const reading = z.discriminatedUnion("kind", [
  z.strictObject({ ...capture, kind: z.literal("km"), km }),
  tireInspection.extend({
    ...capture,
    kind: z.literal("afericao"),
    baseVersion: z.int().positive(),
  }),
]);
export const resolution = z.discriminatedUnion("action", [
  z.strictObject({mutationId: uuid, action: z.literal("descartar"), note: name(500)}),
  z.strictObject({mutationId: uuid, action: z.literal("corrigir"), note: name(500), km}),
]);

export const summary = z.strictObject({
  vehicles: z.int(), active: z.int(), missingKm: z.int(),
  tires: z.int(), mounted: z.int(), storage: z.int(), retreading: z.int(), discarded: z.int(),
  critical: z.int(), attention: z.int(), unchecked: z.int(),
  priorities: z.array(z.object({ id: uuid, fire: z.string(), plate: z.string().nullable(), groove: z.int() })),
  conflicts: z.int().optional(),
  finance: z.object({
    approved: z.int(), pending: z.int(), current: z.int(), previous: z.int(),
    cpk: z.int().nullable(), eligible: z.int(), unpaid: z.int(), includedCost: z.int(),
  }).optional(),
});
