import { uuid as receiptId } from "../../../packages/contracts";
import { fuel } from "../../../packages/contracts/supplies";
import { check, type Check } from "../../../packages/contracts/operations";
import { reading } from "../../../packages/contracts/frota";
export type QueueItem = {
  mutationId: string;
  kind: "km" | "afericao" | "check" | "fuel";
  ml?: number;
  cents?: number;
  supplier?: string;
  receipt?: string;
  full?: boolean;
  shift?: string;
  template?: string;
  answers?: Check["answers"];
  issue?: string;
  severity?: Check["severity"];
  photo?: string;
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

type Store = {
  commit?(entries: [string, string][]): Promise<void>;
  getLegacyItem?(key: string): Promise<string | null>;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
type Send = (
  member: string,
  body: Record<string, unknown>,
) => Promise<{ id: string; state: string }>;
type Result = { sent: number; conflicts: number; remaining: QueueItem[] };

function payload(item: QueueItem) {
  const { label, attempts, lastError, ...body } = item;
  if (
    typeof label !== "string" ||
    !Number.isSafeInteger(attempts) ||
    attempts < 0 ||
    (lastError !== undefined && typeof lastError !== "string")
  )
    throw Error("Fila inválida.");
  return body.kind === "fuel"
    ? fuel.parse(body)
    : body.kind === "check"
      ? check.parse(body)
      : reading.parse(body);
}

function decode(raw: string, member: string): QueueItem[] {
  const data = JSON.parse(raw);
  const items: QueueItem[] = Array.isArray(data)
    ? data
    : data.member === member
      ? data.items
      : null;
  if (
    !Array.isArray(items) ||
    new Set(items.map((i) => i.mutationId)).size !== items.length
  )
    throw Error("Fila inválida.");
  for (const item of items) {
    // No legado, preservar aferições sem versão para descarte explícito.
    payload(
      item.kind === "afericao" && item.baseVersion === undefined
        ? { ...item, baseVersion: 1 }
        : item,
    );
  }
  return items;
}

export function createOutbox(
  store: Store,
  uuid: () => string,
  send: Send,
  received?: (
    member: string,
    id: string,
    state: "registrada" | "conflito",
  ) => void,
) {
  const locks = new Map<string, Promise<unknown>>();
  const again = new Set<string>();
  const flights = new Map<string, Promise<Result>>();
  const key = (member: string) => "syswork.queue." + member;
  function serial<T>(member: string, fn: () => Promise<T>) {
    const next = (locks.get(member) ?? Promise.resolve()).then(fn, fn);
    locks.set(member, next);
    const release = () => {
      if (locks.get(member) === next) locks.delete(member);
    };
    void next.then(release, release);
    return next;
  }
  // Dois slots, cada um com réplica. Apenas a troca final do ponteiro publica o lote.
  async function read(
    member: string,
    legacy = false,
  ): Promise<{
    slot: string | null;
    items: QueueItem[];
  }> {
    // Não misturar lotes SQLite com cópias de uma migração anterior.
    const get = (id: string) =>
      legacy ? store.getLegacyItem!(id) : store.getItem(id);
    const k = key(member);
    const pointer = await get(k);
    if (pointer === null) {
      for (const suffix of [".0", ".0.copy", ".1", ".1.copy"]) {
        if ((await get(k + suffix)) !== null)
          throw Error("Ponteiro da fila ausente.");
      }
      if (!legacy && store.getLegacyItem) return read(member, true);
      return { slot: null, items: [] };
    }
    if (pointer !== "0" && pointer !== "1")
      return { slot: null, items: decode(pointer, member) };
    const slot = pointer;
    const raw = await get(k + "." + slot).catch(() => null);
    if (raw !== null) {
      try {
        return { slot, items: decode(raw, member) };
      } catch {
        /* tenta a réplica do mesmo commit */
      }
    }
    const backup = await get(k + "." + slot + ".copy");
    if (backup === null) throw Error("Fila indisponível.");
    return { slot, items: decode(backup, member) };
  }
  function change(
    member: string,
    update: (items: QueueItem[]) => QueueItem[],
    draft?: string,
  ) {
    return serial(member, async () => {
      const { slot, items } = await read(member);
      const next = slot === "0" ? "1" : "0";
      const k = key(member);
      const raw = JSON.stringify({ member, items: update(items) });
      const result = decode(raw, member);
      if (store.commit) {
        await store.commit([
          [k + "." + next, raw],
          [k + "." + next + ".copy", raw],
          [k, next],
          ...(draft ? [[draft, "null"] as [string, string]] : []),
        ]);
        return result;
      }
      if (slot === null && !items.length) await store.setItem(k, "[]");
      await store.setItem(k + "." + next, raw);
      await store.setItem(k + "." + next + ".copy", raw);
      await store.setItem(k, next);
      return result;
    });
  }
  const loadQueue = (m: string) => serial(m, async () => (await read(m)).items);
  const remove = (m: string, id: string) =>
    change(m, (items) => items.filter((i) => i.mutationId !== id));
  async function drain(m: string) {
    let sent = 0,
      conflicts = 0;
    for (const item of await loadQueue(m)) {
      let receipt;
      try {
        if (item.kind === "afericao" && !item.baseVersion)
          throw Object.assign(
            Error("Versão ausente. Confira e refaça a coleta."),
            { status: 422 },
          );
        receipt = await send(m, payload(item));
        if (
          !receiptId.safeParse(receipt?.id).success ||
          !(
            ((item.kind === "fuel" || item.kind === "check") &&
              receipt.state === "registrada") ||
            (item.kind !== "fuel" &&
              item.kind !== "check" &&
              receipt.state === "conflito") ||
            (receipt.state === "registrada" && receipt.id === item.target)
          )
        )
          throw Error("Confirmação inválida.");
      } catch (error) {
        const status = Number((error as { status?: number })?.status) || 0;
        await change(m, (items) =>
          items.map((i) =>
            i.mutationId !== item.mutationId
              ? i
              : {
                  ...i,
                  attempts: i.attempts + 1,
                  lastError:
                    error instanceof Error ? error.message : "Falha de envio.",
                },
          ),
        );
        if (!status || status >= 500 || [401, 403, 429].includes(status)) break;
        continue;
      }
      await remove(m, item.mutationId);
      received?.(
        m,
        item.mutationId,
        receipt.state === "conflito" ? "conflito" : "registrada",
      );
      if (receipt.state === "conflito") conflicts++;
      else sent++;
    }
    return { sent, conflicts, remaining: await loadQueue(m) };
  }
  return {
    loadQueue,
    enqueue: (
      m: string,
      item: Omit<QueueItem, "mutationId" | "observedAt" | "attempts">,
      draft?: string,
    ) => {
      if (draft && (!draft.startsWith("syswork.draft.") || !store.commit))
        throw Error("Rascunho inválido.");
      const entry = {
        ...item,
        mutationId: uuid(),
        observedAt: new Date().toISOString(),
        attempts: 0,
      };
      payload(entry);
      return change(
        m,
        (items) => {
          if (
            entry.kind === "fuel" &&
            items.some(
              (i) =>
                i.kind === "fuel" &&
                i.supplier?.trim().toLowerCase() ===
                  entry.supplier?.trim().toLowerCase() &&
                i.receipt?.trim().toLowerCase() ===
                  entry.receipt?.trim().toLowerCase(),
            )
          )
            throw Error("Comprovante já está na fila.");
          if (
            entry.kind === "check" &&
            items.some(
              (i) => i.shift === entry.shift && i.template === entry.template,
            )
          )
            throw Error("Inspeção já está na fila.");
          return [...items, entry];
        },
        draft,
      );
    },
    async removeFromQueue(m: string, id: string) {
      if (flights.has(m)) throw Error("Aguarde a sincronização.");
      return remove(m, id);
    },
    flushQueue(m: string) {
      const active = flights.get(m);
      if (active) {
        again.add(m);
        return active;
      }
      const result = (async () => {
        let sent = 0,
          conflicts = 0;
        try {
          do {
            again.delete(m);
            const batch = await drain(m);
            sent += batch.sent;
            conflicts += batch.conflicts;
            if (!again.has(m) || batch.remaining.some((i) => i.lastError))
              return { ...batch, sent, conflicts };
          } while (true);
        } finally {
          again.delete(m);
          flights.delete(m);
        }
      })();
      flights.set(m, result);
      return result;
    },
  };
}
