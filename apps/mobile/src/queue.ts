import { protectedStore } from "./protected-store";
import * as Crypto from "expo-crypto";
import { api, canCollect } from "./api";
import { createOutbox } from "./outbox";
export type { QueueItem } from "./outbox";
// Só notificar a tela após recibo validado e baixa durável da mutação exata.
type Observer = NonNullable<Parameters<typeof createOutbox>[3]>;
const observers = new Set<Observer>();
export function observeReceipt(fn: Observer) {
  observers.add(fn);
  return () => {
    observers.delete(fn);
  };
}
const outbox = createOutbox(
  protectedStore,
  () => Crypto.randomUUID(),
  (member, body) => api.reading(member, body),
  (...args) => {
    for (const fn of observers) {
      try {
        fn(...args);
      } catch {
        // Um erro de apresentação não deve interromper o envio do lote.
        console.warn("Falha ao atualizar o estado visual do recibo.");
      }
    }
  },
);
export const { loadQueue, removeFromQueue, flushQueue } = outbox;
export async function enqueue(...args: Parameters<typeof outbox.enqueue>) {
  if (!canCollect(args[0], args[1].kind))
    throw Error("Sessão sem permissão de coleta.");
  return outbox.enqueue(...args);
}
