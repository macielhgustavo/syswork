import { z } from "zod";
import { states, methods, roles } from "../domain";
export const uuid = z.uuid();
const short = z.string().trim().max(120);
const name = short.min(1, "Informe o nome.");
export const price = z.int().min(0).max(10000000);
export const email = z
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
export const mfaCode = z.string().regex(/^(?:[0-9]{6}|[a-f0-9]{32})$/);
export const login = z.strictObject({
  email,
  password: z.string().min(1).max(100),
  factor: mfaCode.optional(),
});
export const invite = z.strictObject({ email, role: z.enum(roles) });
export const redeem = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  tenant: uuid,
  branch: uuid,
  name,
  password: z.string().min(12).max(64),
});
export const customer = z.strictObject({ name, contact: short.default("") });
export const brazilianPlate = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/;
export const vehicle = z
  .strictObject({
    customer: uuid,
    fleetId: uuid.optional(),
    plate: z
      .string()
      .toUpperCase()
      .transform((v) => v.replace(/[- ]/g, ""))
      .pipe(
        z
          .string()
          .regex(/^[A-Z0-9]{3,12}$/, "Informe de 3 a 12 letras ou dígitos."),
      ),
    model: short.default(""),
    fleet: short.default(""),
    plateExceptionReason: z.string().trim().max(250).optional(),
  })
  .refine(
    (v) => brazilianPlate.test(v.plate) || !!v.plateExceptionReason,
    "Justifique a exceção ao formato brasileiro.",
  );
export const service = z.strictObject({ name, price });
export const draft = z.strictObject({
  openedAt: z.iso.datetime({ offset: true }).optional(),
  vehicle: uuid.nullable(),
  assignee: uuid.nullable(),
  driver: short.default(""),
  seller: short.default(""),
  fleet: short.default(""),
  km: z.int().min(0).max(99999999).nullable(),
  occurrence: z.string().trim().max(2000).default(""),
  method: z.enum(methods).or(z.literal("")).default(""),
  discount: z.int().min(0).max(2000000000).default(0),
  lines: z
    .array(
      z.union([
        z.strictObject({
          service: uuid,
          quantity: z.int().min(1).max(1000000),
          expectedPrice: price,
        }),
        z.strictObject({ name, price, quantity: z.int().min(1).max(1000000) }),
      ]),
    )
    .max(100),
});
export const create = z.strictObject({
  mutationId: uuid,
  entityId: uuid,
  baseVersion: z.literal(0),
  data: draft,
});
export const edit = create.extend({ baseVersion: z.int().positive() });
export const transition = z.strictObject({
  mutationId: uuid,
  baseVersion: z.int().positive(),
  next: z.enum(
    Object.keys(states) as [keyof typeof states, ...(keyof typeof states)[]],
  ),
  reason: z.string().trim().max(500).default(""),
});
export const payment = z.strictObject({
  mutationId: uuid,
  amount: z.int().min(1).max(2000000000),
  method: z.enum(methods),
});
export type Draft = z.infer<typeof draft>;
