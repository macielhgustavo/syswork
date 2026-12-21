import type { Draft } from "../../../packages/contracts";
import type { State } from "../../../packages/domain";
export type Me = {
  segment: "oficina" | "transportadora";
  actor: string;
  member: string;
  tenant: string;
  branch: string;
  name: string;
  role: string;
  org: string;
  unit: string;
  timezone: string;
  demo: boolean;
  photoLimitMiB?: number;
  expires_at: string;
  intelligence?: boolean;
  memberships: { id: string; org: string; unit: string }[];
};
export type Service = {
  id: string;
  name: string;
  price: number;
  active: boolean;
};
export type Resources = {
  fleets?: { id: string; name: string; customer: string; active: boolean }[];
  policy?: {
    allow_reopen: boolean;
    methods: Draft["method"][];
    discount_bps: number;
  };
  services: Service[];
  customers: { id: string; name: string; contact: string; active: boolean }[];
  vehicles: {
    id: string;
    customer: string;
    customer_name: string;
    plate: string;
    last_km: number | null;
    model: string;
    fleet: string;
    active: boolean;
  }[];
  members: {
    id: string;
    member: string;
    name: string;
    role: string;
    active: boolean;
  }[];
};
export type Row = {
  id: string;
  number: number;
  plate: string;
  status: State;
  customer_name: string;
  assignee_name: string;
  total: number;
  opened_at: string;
  version: number;
};
export type Item = {
  id: string;
  service: string | null;
  name: string;
  quantity: number;
  price: number;
  amount: number;
};
export type Detail = Row &
  Omit<Draft, "lines"> & {
    subtotal: number;
    items: Item[];
    events: {
      at: string;
      action: string;
      reason: string;
      actor_name: string;
    }[];
    revisions: { version: number }[];
    payments: {
      id: string;
      amount: number;
      reversal_of: string | null;
      method: string;
    }[];
    attachments: { id: string }[];
  };
export type Dashboard = {
  metrics: {
    opened: number;
    completed: number;
    active: number;
    billed: number;
    received: number;
    outstanding: number;
  };
  series: { day: string; opened: number; completed: number }[];
};
export const emptyResources: Resources = {
  services: [],
  vehicles: [],
  customers: [],
  members: [],
};
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
  ) {
    super(message);
  }
}
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
  member?: string,
  approval?:string,
): Promise<T> {
  const res = await fetch("/api/v1/" + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      "x-syswork-request": "1",
      ...(member ? { "x-syswork-member": member } : {}),
      ...(approval ? { "x-syswork-approval":approval } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== "login" && path !== "me")
      window.dispatchEvent(new Event("syswork-auth"));
    if(data.code==="CRITICAL_APPROVAL_REQUIRED"&&data.detail)window.dispatchEvent(new CustomEvent("syswork-approval-required",{detail:{...data.detail,member}}));
    const msg = data.message || "Serviço indisponível.";
    throw new ApiError(
      res.status,
      msg +
        (Array.isArray(data.detail)
          ? " " + data.detail.map((x: any) => x.field).join(", ")
          : ""),
      data.code,
    );
  }
  return data;
}
export const message = (err: unknown) =>
  err instanceof TypeError
    ? "Sem conexão com o servidor."
    : err instanceof Error
      ? err.message
      : "Não foi possível concluir a ação.";
export const date = (value: string, zone = "America/Sao_Paulo") =>
  new Date(value).toLocaleDateString("pt-BR", {
    timeZone: zone,
    day: "2-digit",
    month: "short",
  });
export const navigate = (route: string) => {
  location.hash = "/" + route;
};
