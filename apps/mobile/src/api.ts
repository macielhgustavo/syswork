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

export async function restoreSession(): Promise<void> {
  sessionCookie = await SecureStore.getItemAsync(COOKIE_KEY);
  memberId = await SecureStore.getItemAsync(MEMBER_KEY);
}
export const currentMember = () => memberId;

async function captureCookie(res: Response): Promise<void> {
  const raw = res.headers.get("set-cookie");
  if (!raw) return;
  const match = raw.match(/sw_session=[^;]+/);
  if (match) {
    sessionCookie = match[0];
    await SecureStore.setItemAsync(COOKIE_KEY, sessionCookie);
  }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    // Mutações exigem este header (proteção CSRF da API).
    ...(init.method && init.method !== "GET" ? { "X-Syswork-Request": "1" } : {}),
    ...(memberId ? { "X-Syswork-Member": memberId } : {}),
    ...(sessionCookie ? { Cookie: sessionCookie } : {}),
  };
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers, credentials: "include" });
  } catch {
    throw new ApiError(0, "Sem conexão com o servidor. Verifique a internet e tente de novo.");
  }
  await captureCookie(res);
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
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

export const api = {
  async login(email: string, password: string): Promise<Me> {
    await request("/login", {
      method: "POST",
      body: JSON.stringify({ email: email.trim(), password }),
    });
    const me = await api.me();
    memberId = me.member;
    await SecureStore.setItemAsync(MEMBER_KEY, me.member);
    return me;
  },
  me: () => request<Me>("/me"),
  async switchMember(member: string): Promise<Me> {
    await request("/switch", { method: "POST", body: JSON.stringify({ member }) });
    memberId = member;
    await SecureStore.setItemAsync(MEMBER_KEY, member);
    return api.me();
  },
  async logout(): Promise<void> {
    try {
      await request("/logout", { method: "POST", body: "{}" });
    } catch {
      // Sessão já inválida no servidor: limpa localmente mesmo assim.
    }
    sessionCookie = null;
    memberId = null;
    await SecureStore.deleteItemAsync(COOKIE_KEY);
    await SecureStore.deleteItemAsync(MEMBER_KEY);
  },
  vehicles: async () => (await request<{ rows: Row[] }>("/frota/vehicles")).rows ?? [],
  vehicle: (id: string) => request<VehicleDetail>(`/frota/vehicles/${id}`),
  tires: async (q = "", status = "") => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (status) params.set("status", status);
    const qs = params.toString();
    return (await request<{ rows: Row[] }>(`/frota/tires${qs ? `?${qs}` : ""}`)).rows ?? [];
  },
  tire: (id: string) => request<TireDetail>(`/frota/tires/${id}`),
  conflicts: async () => (await request<{ rows: Row[] }>("/frota/conflicts")).rows ?? [],
  // Sincronização idempotente de leitura offline (KM ou aferição), com o
  // mutationId e o horário original da coleta. Retorna registrada|conflito.
  reading: (body: Record<string, unknown>) =>
    request<{ id: string; state: "registrada" | "conflito" }>("/frota/readings", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
