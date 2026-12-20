import { z } from "zod";
import { email, uuid } from "./index";
import { fleetVehicle, tireCreate, catalogKinds } from "./frota";
const name = z.string().trim().min(2).max(96);
const reason = z.string().trim().min(8).max(240);
const base = { mutationId: uuid };
const company = { ...base, tenant: uuid };
export const retentionClasses = [
  "leads",
  "sessions",
  "platform_sessions",
  "login_limits",
  "invitations",
  "platform_codes",
  "recovery_keys",
  "audit",
  "platform_events",
  "fleet_alerts",
  "attachments",
  "fleet_check_photos",
  "fuel_log_photos",
  "fleet_drivers",
  "financeiro",
] as const;
export const retentionClass = z.enum(retentionClasses);
export const staffLogin = z.strictObject({
  email,
  password: z.string().min(12).max(100),
  code: z.string().regex(/^[a-f0-9]{32}$/),
});
export const control = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("plan"),
    name,
    capacity: z.int().min(1).max(1000000),
    monthly: z.int().nonnegative().max(100000000).nullable(),
    days: z.int().min(0).max(90),
    intelligence: z.boolean(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("create"),
    name,
    unit: name,
    email,
    plan: uuid,
    slug: z
      .string()
      .max(50)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  }),
  z.strictObject({ ...company, kind: z.literal("unit"), name, email }),
  z.strictObject({
    ...company,
    kind: z.literal("unitState"),
    branch: uuid,
    active: z.boolean(),
    reason,
  }),
  z.strictObject({
    ...company,
    kind: z.literal("contract"),
    revision: z.int().nonnegative(),
    plan: uuid,
    status: z.enum(["ativa", "suspensa", "encerrada", "avaliacao"]),
    reason,
  }),
  z.strictObject({
    ...company,
    kind: z.literal("invite"),
    branch: uuid,
    email,
  }),
  z.strictObject({
    ...company,
    kind: z.literal("cancel"),
    branch: uuid,
    id: uuid,
  }),
  z.strictObject({
    ...company,
    kind: z.literal("diagnosis"),
    grant: uuid,
    reason,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("moderate"),
    id: uuid,
    approve: z.boolean(),
    reason,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("publish"),
    category: z.enum(catalogKinds),
    name,
    brand: uuid.optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("retentionNewDraft"),
    notes: z.string().trim().max(500),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("retentionSaveDraft"),
    policy: uuid,
    notes: z.string().trim().max(500),
    items: z
      .array(
        z.strictObject({
          dataClass: retentionClass,
          retentionDays: z.int().min(0).max(36500),
          notes: z.string().trim().max(240).optional(),
        }),
      )
      .min(1)
      .max(20),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("retentionApprove"),
    policy: uuid,
    reason,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("retentionHold"),
    tenant: uuid.optional(),
    dataClass: retentionClass.optional(),
    reason,
    authority: z.string().trim().max(160).optional(),
    reference: z.string().trim().max(160).optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("retentionRelease"),
    id: uuid,
    reason,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("retentionRun"),
    policy: uuid,
    mode: z.enum(["simulacao", "execucao"]),
  }),
]);
export const setup = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("threshold"),
    depth: z.int().min(16).max(300),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("support"),
    reason,
    minutes: z.int().min(5).max(120),
  }),
  z.strictObject({ ...base, kind: z.literal("stop"), id: uuid }),
  z.strictObject({
    ...base,
    kind: z.literal("vehicles"),
    rows: z.array(fleetVehicle).min(1).max(100),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("tires"),
    rows: z.array(tireCreate).min(1).max(100),
  }),
]);
export const recovery = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  password: z.string().min(12).max(64),
});

export const demoRequest = z.strictObject({
  contact: name.regex(/^[^<>\p{Cc}]+$/u),
  company: name.regex(/^[^<>\p{Cc}]+$/u),
  email,
  fleet: z.enum(["1–10","11–50","51–200","201+"]),
  subject: z.enum(["Demonstração","Contato comercial"]),
  consent: z.literal(true),
  website: z.literal(""),
});
