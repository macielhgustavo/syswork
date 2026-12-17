import type { Operations } from "../../../packages/contracts/operations";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { z } from "zod";
import type { summary } from "../../../packages/contracts/frota";
import { validGrant, type Grant } from "./session";
import { can } from "../../../packages/domain";
import * as SecureStore from "expo-secure-store";
import type { Me, Row, TireDetail, VehicleDetail } from "./types";

// Base da API. Sobrescreva com EXPO_PUBLIC_API_URL (ex.: staging) no EAS/Expo.
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? "https://syswork.vercel.app/api/v1";

const COOKIE_KEY = "syswork.sessionCookie";
const MEMBER_KEY = "syswork.member";

// A API autentica por cookie HttpOnly `sw_session` (8h), pensado para a web.
// No React Native o fetch usa o cookie jar nativo (credentials: "include") e,
// quando a plataforma expõe o Set-Cookie, guardamos o par nome=valor no
// SecureStore para reenviar como header Cookie após reiniciar o app.
// Limitação conhecida: em algumas versões/plataformas o Set-Cookie não é
// legível pelo JS; nesse caso a sessão vive só no jar nativo. A correção
// definitiva é um token mobile no backend (pendência documentada no README).
let sessionCookie: string | null = null;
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
  sessionCookie = null;
  memberId = null;
  await SecureStore.deleteItemAsync(GRANT);
  await SecureStore.deleteItemAsync(MEMBER_KEY);
  await SecureStore.deleteItemAsync(COOKIE_KEY);
}
export async function verify(offline = false) {
  const member = memberId;
  try {
    const me = await api.me();
    if (member !== memberId || (member && member !== me.member))
      throw new ApiError(403, "Unidade alterada.");
    const next = {
      me: { ...me, memberships: [] },
      origin: API_URL,
      checked: Date.now(),
    };
    if (!validGrant(next, me.member, API_URL)) {
      await forget();
      throw new ApiError(403, "Perfil sem acesso à frota.");
    }
    await SecureStore.setItemAsync(MEMBER_KEY, me.member);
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
  sessionCookie = await SecureStore.getItemAsync(COOKIE_KEY);
  memberId = await SecureStore.getItemAsync(MEMBER_KEY);
  const raw = await SecureStore.getItemAsync(GRANT);
  if (!memberId || !raw) throw new ApiError(401, "Faça login.");
  grant = JSON.parse(raw);
  if (grant?.origin !== API_URL || grant?.me?.member !== memberId)
    throw new ApiError(401, "Faça login.");
}
export const currentMember = () => memberId;

async function captureCookie(res: Response): Promise<void> {
  const raw = res.headers.get("set-cookie");
  sessionCookie = null;
  await SecureStore.deleteItemAsync(COOKIE_KEY);
  if (!raw) return;
  const match = raw.match(/sw_session=[^;]+/);
  if (match) {
    sessionCookie = match[0];
    await SecureStore.setItemAsync(COOKIE_KEY, sessionCookie);
  }
}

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
    ...(sessionCookie ? { Cookie: sessionCookie } : {}),
  };
  const context = memberId;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers,
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      0,
      "Sem conexão com o servidor. Verifique a internet e tente de novo.",
    );
  } finally {
    clearTimeout(timer);
  }
  if (memberId !== context) throw new ApiError(403, "Unidade alterada.");
  if (res.ok && (path === "/login" || path === "/switch"))
    await captureCookie(res);
  const data: unknown = await res.json().catch(() => null);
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
      await AsyncStorage.setItem(key, view).catch(() => {});
    }
    return value;
  } catch (e) {
    if (
      e instanceof ApiError &&
      e.status === 0 &&
      current === grant &&
      authorized(m.member)
    ) {
      const raw = await AsyncStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw) as T;
    }
    throw e;
  }
}
export const api = {
  operations: () => cached<Operations>("/frota/operations"),
  summary: () => request<z.infer<typeof summary>>("/frota/summary"),
  async login(email: string, password: string): Promise<Me> {
    await forget();
    await request("/login", {
      method: "POST",
      body: JSON.stringify({ email: email.trim(), password }),
    });
    return verify();
  },
  me: () => request<Me>("/me"),
  async switchMember(member: string): Promise<Me> {
    await SecureStore.deleteItemAsync(GRANT);
    grant = null;
    await request("/switch", {
      method: "POST",
      body: JSON.stringify({ member }),
    });
    memberId = member;
    await SecureStore.setItemAsync(MEMBER_KEY, member);
    return verify();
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
