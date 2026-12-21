import type { Operations } from "../../../packages/contracts/operations";
import { protectedStore } from "./protected-store";
import type { z } from "zod";
import type { summary } from "../../../packages/contracts/frota";
import { validGrant, type Grant } from "./session";
import { can } from "../../../packages/domain";
import * as SecureStore from "expo-secure-store";
import type { Me, Row, TireDetail, VehicleDetail } from "./types";

// Base da API. Sobrescreva com EXPO_PUBLIC_API_URL (ex.: staging) no EAS/Expo.
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? "http://127.0.0.1:3000/api/v1";

export const liveAccess =
  API_URL ===
  "https://syswork-git-integration-live-gustavos-projects-99423559.vercel.app/api/v1";

const TOKEN_KEY = "syswork.native.v2";
let token: string | null = null;
let memberId: string | null = null;

const GRANT = "syswork.grant.v1";
let grant: Grant | null = null;
let invalidate = () => {};
export function onInvalidSession(fn: () => void) {
  invalidate = fn;
}
export function authorized(member: string) {
  return member === memberId && validGrant(grant, member, API_URL);
}
export const canCollect = (member: string, kind: unknown = "km") =>
  authorized(member) &&
  !!grant &&
  (kind === "fuel" || kind === "check"
    ? ["motorista", "admin", "gestor_frota"].includes(grant.me.role)
    : can(grant.me.role, "inspect"));
export async function forget() {
  grant = null;
  token = null;
  memberId = null;
  await SecureStore.deleteItemAsync(GRANT);
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync("syswork.sessionCookie");
}
export async function verify(offline = false, exchanged = false) {
  const member = memberId;
  try {
    const me = await api.me();
    if (member !== memberId || (member && member !== me.member))
      throw new ApiError(403, "Unidade alterada.");
    const next = {
      me: { ...me, memberships: [] },
      origin: API_URL,
      checked: Date.now(),
      rotated:
        !exchanged &&
        grant?.me.member === me.member &&
        grant.me.expires_at === me.expires_at
          ? (grant.rotated ?? grant.checked)
          : Date.now(),
    };
    if (!validGrant(next, me.member, API_URL)) {
      await forget();
      throw new ApiError(403, "Perfil sem acesso à frota.");
    }
    if (!token) throw new ApiError(401, "Entre novamente.");
    await SecureStore.setItemAsync(GRANT, JSON.stringify(next));
    memberId = me.member;
    grant = next;
    return me;
  } catch (e) {
    if (
      offline &&
      e instanceof ApiError &&
      e.status === 0 &&
      grant &&
      validGrant(grant, member, API_URL)
    )
      return grant.me;
    throw e;
  }
}

export async function restoreSession(): Promise<void> {
  const saved = await SecureStore.getItemAsync(TOKEN_KEY);
  const raw = await SecureStore.getItemAsync(GRANT);
  if (!saved || !raw) throw new ApiError(401, "Faça login.");
  const session = JSON.parse(saved);
  grant = JSON.parse(raw);
  if (
    !grant ||
    session.origin !== API_URL ||
    grant.origin !== API_URL ||
    session.member !== grant.me.member ||
    !/^[a-f0-9]{64}$/.test(session.token)
  )
    throw new ApiError(401, "Faça login.");
  token = session.token;
  memberId = session.member;
}
export const currentMember = () => memberId;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    // Mutações exigem este header (proteção CSRF da API).
    ...(init.method && init.method !== "GET"
      ? { "X-Syswork-Request": "1" }
      : {}),
    ...(memberId ? { "X-Syswork-Member": memberId } : {}),
    "X-Syswork-Native": "1",
    ...(token ? { Authorization: "Bearer " + token } : {}),
  };
  const context = memberId,
    credential = token;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers,
      credentials: liveAccess ? "include" : "omit",
    });
  } catch {
    throw new ApiError(
      0,
      API_URL.startsWith("http://127.")
        ? "API local inacessível. Confira o servidor e o túnel USB (adb reverse tcp:3000 tcp:3000)."
        : "Servidor inacessível. Confira a rede e o endereço da API.",
    );
  } finally {
    clearTimeout(timer);
  }
  if (
    liveAccess &&
    (res.headers.get("content-type") || "").includes("text/html")
  )
    throw new ApiError(
      502,
      "O servidor de testes retornou uma página inesperada. Confira a conexão e tente novamente.",
    );
  const data: unknown = await res.json().catch(() => null);
  if (memberId !== context || credential !== token)
    throw new ApiError(409, "Sessão alterada. Tente novamente.");
  if (res.url && new URL(res.url).origin !== new URL(API_URL).origin)
    throw new ApiError(
      502,
      "A homologação foi redirecionada. Verifique o acesso à API.",
    );
  if (
    (res.ok || res.status === 401 || res.status === 403) &&
    (!data || typeof data !== "object")
  )
    throw new ApiError(502, "Resposta incompatível. Confira a versão da API.");
  if (!res.ok) {
    if (
      context === memberId &&
      context &&
      (res.status === 401 || (res.status === 403 && path === "/me"))
    ) {
      grant = null;
      await SecureStore.deleteItemAsync(GRANT).finally(invalidate);
    }
    const msg =
      data && typeof data === "object" && "message" in data
        ? String((data as { message: unknown }).message)
        : res.status === 401
          ? "Sessão expirada. Entre novamente."
          : res.status === 403
            ? "Seu perfil não tem permissão para esta ação."
            : `Erro ${res.status} ao falar com o servidor.`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

// Somente consultas já visitadas, separadas por origem, vínculo, papel e sessão.
async function cached<T>(path: string): Promise<T> {
  const current = grant;
  if (!current || !authorized(current.me.member))
    throw new ApiError(401, "Entre novamente.");
  const m = current.me;
  const key = JSON.stringify([
    "syswork.view",
    API_URL,
    m.member,
    m.role,
    m.expires_at,
    path,
  ]);
  try {
    const value = await request<T>(path);
    if (current === grant) {
      const snapshot =
        path === "/frota/operations"
          ? {
              ...(value as Operations),
              offline: true,
              people: [],
              drivers: [],
              history: [],
              services: [],
              plans: [],
              orders: [],
              checks: (value as Operations).checks.map(
                ({ id, series, shift, template }) => ({
                  id,
                  series,
                  shift,
                  template,
                }),
              ),
            }
          : value;
      const view = JSON.stringify(snapshot, (field, v) =>
        /^(cost|cpk|approved|legacy|unverified|actor|author|reviewer|reason|note)/i.test(
          field,
        )
          ? undefined
          : v,
      );
      await protectedStore.setItem(key, view).catch(() => {});
    }
    return value;
  } catch (e) {
    if (
      e instanceof ApiError &&
      e.status === 0 &&
      current === grant &&
      authorized(m.member)
    ) {
      const raw = await protectedStore.getItem(key);
      if (raw !== null) return JSON.parse(raw) as T;
    }
    throw e;
  }
}
async function exchange(
  path: "/login" | "/switch",
  body: { member?: string; email?: string; password?: string },
) {
  const result = await request<{ accessToken?: string }>(path, {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!result.accessToken || !/^[a-f0-9]{64}$/.test(result.accessToken))
    throw new ApiError(
      502,
      "A API não oferece sessões nativas. Use o servidor do Bloco 5.2.",
    );
  token = result.accessToken;
  memberId = body.member ?? null;
  const me = await verify(false, true);
  await SecureStore.setItemAsync(
    TOKEN_KEY,
    JSON.stringify({ token, origin: API_URL, member: me.member }),
  );
  return me;
}
export async function revalidate() {
  if (
    grant &&
    memberId &&
    Date.now() - (grant.rotated ?? grant.checked) >= 3 * 3600000 &&
    authorized(memberId)
  )
    return exchange("/switch", { member: memberId });
  return verify();
}
export const api = {
  signals: () =>
    request<{
      rows: { id: string; title: string; seen: string | null }[];
      unread: number;
    }>("/frota/signals"),
  devices: () =>
    request<{ id: string; device: string; current: boolean; issued: string }[]>(
      "/activation/devices",
    ),
  revoke: (id: string) =>
    request("/activation/revoke", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  operations: () => cached<Operations>("/frota/operations"),
  summary: () => request<z.infer<typeof summary>>("/frota/summary"),
  async recover(token: string, password: string) {
    const result = await request<{ ok: boolean }>("/activation/recover", {
      method: "POST",
      body: JSON.stringify({ token, password }),
    });
    if (result?.ok !== true)
      throw new ApiError(
        502,
        "Alteração não confirmada. Confira o acesso antes de tentar novamente.",
      );
  },
  async login(email: string, password: string): Promise<Me> {
    await forget();
    return exchange("/login", { email: email.trim(), password });
  },
  me: () => request<Me>("/me"),
  async switchMember(member: string): Promise<Me> {
    await SecureStore.deleteItemAsync(GRANT);
    grant = null;
    return exchange("/switch", { member });
  },
  async logout(): Promise<void> {
    await SecureStore.deleteItemAsync(GRANT);
    grant = null;
    try {
      await request("/logout", { method: "POST", body: "{}" });
    } catch {
      // Sessão já inválida no servidor: limpa localmente mesmo assim.
    }
    await forget();
  },
  vehicles: async () =>
    (await cached<{ rows: Row[] }>("/frota/vehicles")).rows ?? [],
  vehicle: (id: string) => cached<VehicleDetail>(`/frota/vehicles/${id}`),
  tires: async (q = "", status = "") => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (status) params.set("status", status);
    const qs = params.toString();
    return (
      (await cached<{ rows: Row[] }>(`/frota/tires${qs ? `?${qs}` : ""}`))
        .rows ?? []
    );
  },
  identify: (id: string) => request<TireDetail>(`/frota/tires/${id}`),
  tire: (id: string) => cached<TireDetail>(`/frota/tires/${id}`),
  conflicts: async () =>
    (await request<{ rows: Row[] }>("/frota/conflicts")).rows ?? [],
  // Sincronização idempotente de leitura offline (KM ou aferição), com o
  // mutationId e o horário original da coleta. Retorna registrada|conflito.
  reading: async (member: string, body: Record<string, unknown>) => {
    if (!canCollect(member, body.kind))
      throw new ApiError(403, "Vínculo sem autorização.");
    return request<{ id: string; state: "registrada" | "conflito" }>(
      body.kind === "fuel"
        ? "/frota/supplies"
        : body.kind === "check"
          ? "/frota/operations"
          : "/frota/readings",
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
};
