import { z } from "zod";
import { roles, states } from "../domain";
import { policyOutput } from "./settings";
const id = z.uuid(),
  s = z.string(),
  n = z.int(),
  date = z.iso.datetime({ offset: true }),
  flag = z.boolean();
const state = z.enum(
  Object.keys(states) as [keyof typeof states, ...(keyof typeof states)[]],
);
const role = z.enum(roles),
  named = z.object({ id, name: s, active: flag });
const membership = z.object({ id, org: s, unit: s });
const os = z.object({
  id,
  tenant: id,
  branch: id,
  number: n,
  vehicle: id.nullable(),
  customer_name: s,
  plate: s,
  driver: s,
  seller: s,
  fleet: s,
  km: n.nullable(),
  occurrence: s,
  method: s,
  assignee: id.nullable(),
  assignee_name: s,
  status: state,
  version: n,
  subtotal: n,
  discount: n,
  total: n,
  opened_at: date,
  updated_at: date,
  completed_at: date.nullable(),
});
const item = z.object({
  id,
  service: id.nullable(),
  name: s,
  quantity: n,
  price: n,
  amount: n,
});
const event = z.object({
  actor_name: s,
  action: s,
  version: n,
  reason: s,
  at: date,
});
const payment = z.object({
  id,
  amount: n,
  method: s,
  at: date,
  reversal_of: id.nullable(),
});
const detail = os.extend({
  items: z.array(item),
  events: z.array(event),
  payments: z.array(payment),
  attachments: z.array(z.object({ id, at: date })),
  revisions: z.array(z.object({ version: n })),
});
const fleet = named.extend({ customer: id });
const basicResult = z.object({ id, version: n });
const ranking = z.array(z.object({ name: s, orders: n, billed: n }));
export const responses: Record<string, z.ZodType> = {
  "get /openapi.json": z.looseObject({
    openapi: s,
    info: z.object({ title: s, version: s }),
    paths: z.record(s, z.unknown()),
  }),
  "get /me": z.object({
    actor: id,
    member: id,
    tenant: id,
    branch: id,
    role,
    name: s,
    org: s,
    unit: s,
    timezone: s,
    segment: z.enum(["oficina", "transportadora"]),
    expires_at: date,
    correlation: id,
    demo: flag,
    memberships: z.array(membership),
  }),
  "get /resources": z.object({
    policy: policyOutput,
    services: z.array(named.extend({ price: n })),
    customers: z.array(named.extend({ contact: s })),
    vehicles: z.array(
      z.object({
        id,
        plate: s,
        model: s,
        fleet: s,
        customer: id,
        customer_name: s,
        active: flag,
        last_km: n.nullable(),
      }),
    ),
    members: z.array(named.extend({ member: id, role })),
    fleets: z.array(fleet),
  }),
  "get /customers/{id}/related": z.object({
    contacts: z.array(named.extend({ contact: s })),
    fleets: z.array(named),
  }),
  "get /services/{id}/prices": z.array(
    z.object({
      id,
      price: n,
      previous: n.nullable(),
      at: date,
      actor_name: s.nullable(),
    }),
  ),
  "post /imports/{kind}": z.union([
    z.object({
      headers: z.array(s),
      fields: z.array(s),
      preview: z.array(
        z.object({
          line: n,
          record: z.record(s, z.unknown()).nullable(),
          error: s,
        }),
      ),
    }),
    z.object({ count: n }),
  ]),
  "get /orders": z.object({ rows: z.array(os), cursor: n.nullable() }),
  "get /orders/{id}": detail,
  "post /orders": basicResult.extend({ number: n, total: n }),
  "patch /orders/{id}": basicResult.extend({ number: n, total: n }),
  "post /orders/{id}/transitions": basicResult.extend({
    status: state,
    total: n,
  }),
  "post /orders/{id}/reopen": basicResult.extend({ status: state }),
  "patch /orders/{id}/execution": basicResult,
  "get /dashboard": z.object({
    metrics: z.object({
      opened: n,
      active: n,
      completed: n,
      billed: n,
      received: n,
      outstanding: n,
    }),
    series: z.array(z.object({ day: z.iso.date(), opened: n, completed: n })),
    distribution: z.array(z.object({ status: state, n })),
  }),
  "get /reports": z.object({
    summary: z.object({
      orders: n,
      completed: n,
      median_minutes: z.number().nullable(),
      reworked: n,
      billed: n,
      received: n,
    }),
    services: z.array(
      z.object({ name: s, quantity: z.number(), subtotal: n, orders: n }),
    ),
    staff: ranking,
    clients: ranking,
  }),
  "get /audit": z.array(
    z.object({ action: s, resource: id.nullable(), correlation: id, at: date }),
  ),
  "get /alerts": z.array(
    z.object({
      id,
      number: n,
      kind: z.enum(["order", "integration"]),
      state: s,
      at: date,
    }),
  ),
  "get /integrations": z.array(
    z.object({
      id,
      number: n,
      version: n,
      status: s,
      attempts: n,
      last_error: s.nullable(),
    }),
  ),
  "get /integrations/excel/reconciliation": z.array(
    z.object({
      number: n,
      version: n,
      externalVersion: n.nullable(),
      result: s,
    }),
  ),
};
