import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import { api, ApiError } from "./api";

// Fila offline persistente, isolada por membership. Cada item carrega o
// mutationId (idempotência no servidor) e o horário original da coleta.
export type QueueItem = {
  mutationId: string;
  kind: "km" | "afericao";
  target: string; // vehicleId (km) ou tireId (afericao)
  label: string;
  observedAt: string;
  km?: number;
  baseVersion?: number;
  grooveExt?: number;
  grooveCenter?: number;
  grooveInt?: number;
  pressurePsi?: number;
  odometerKm?: number;
  attempts: number;
  lastError?: string;
};

const keyFor = (member: string) => `syswork.queue.${member}`;
export const newMutationId = () => Crypto.randomUUID();

export async function loadQueue(member: string): Promise<QueueItem[]> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(member));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as QueueItem[]) : [];
  } catch {
    return [];
  }
}

async function saveQueue(member: string, items: QueueItem[]): Promise<void> {
  await AsyncStorage.setItem(keyFor(member), JSON.stringify(items));
}

export async function enqueue(
  member: string,
  item: Omit<QueueItem, "mutationId" | "observedAt" | "attempts">,
): Promise<QueueItem[]> {
  const items = await loadQueue(member);
  items.push({
    ...item,
    mutationId: newMutationId(),
    observedAt: new Date().toISOString(),
    attempts: 0,
  });
  await saveQueue(member, items);
  return items;
}

export async function removeFromQueue(member: string, mutationId: string): Promise<QueueItem[]> {
  const items = (await loadQueue(member)).filter((i) => i.mutationId !== mutationId);
  await saveQueue(member, items);
  return items;
}

export type FlushResult = { sent: number; conflicts: number; remaining: QueueItem[] };

// Envia item a item via POST /frota/readings. Erro de rede/5xx mantém o item
// para a próxima tentativa; 4xx marca o erro e mantém para revisão manual
// (nunca descarta leitura de campo silenciosamente).
export async function flushQueue(member: string): Promise<FlushResult> {
  let items = await loadQueue(member);
  let sent = 0;
  let conflicts = 0;
  for (const item of [...items]) {
    try {
      let baseVersion = item.baseVersion;
      if (item.kind === "afericao" && !baseVersion) {
        // readings exige baseVersion; busca a versão atual do pneu.
        const detail = await api.tire(item.target);
        const v = detail.tire.version;
        if (typeof v !== "number" || v <= 0) throw new ApiError(422, "Versão do pneu indisponível.");
        baseVersion = v;
      }
      const body: Record<string, unknown> =
        item.kind === "km"
          ? { mutationId: item.mutationId, target: item.target, observedAt: item.observedAt, kind: "km", km: item.km }
          : {
              mutationId: item.mutationId,
              target: item.target,
              observedAt: item.observedAt,
              kind: "afericao",
              baseVersion,
              grooveExt: item.grooveExt,
              grooveCenter: item.grooveCenter,
              grooveInt: item.grooveInt,
              pressurePsi: item.pressurePsi,
              ...(item.odometerKm !== undefined ? { odometerKm: item.odometerKm } : {}),
            };
      const res = await api.reading(body);
      if (res.state === "conflito") conflicts += 1;
      else sent += 1;
      items = items.filter((i) => i.mutationId !== item.mutationId);
      await saveQueue(member, items);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, "Erro inesperado ao sincronizar.");
      items = items.map((i) =>
        i.mutationId === item.mutationId
          ? { ...i, attempts: i.attempts + 1, lastError: err.message }
          : i,
      );
      await saveQueue(member, items);
      if (err.status === 0 || err.status >= 500 || err.status === 401) break;
    }
  }
  return { sent, conflicts, remaining: items };
}
