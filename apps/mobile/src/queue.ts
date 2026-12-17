import { protectedStore } from "./protected-store";
import * as Crypto from "expo-crypto";
import { api, canCollect } from "./api";
import { createOutbox } from "./outbox";
export type { QueueItem } from "./outbox";
const outbox = createOutbox(
  protectedStore,
  () => Crypto.randomUUID(),
  (member, body) => api.reading(member, body),
);
export const { loadQueue, removeFromQueue, flushQueue } = outbox;
export async function enqueue(...args: Parameters<typeof outbox.enqueue>) {
  if (!canCollect(args[0], args[1].kind))
    throw Error("Sessão sem permissão de coleta.");
  return outbox.enqueue(...args);
}
