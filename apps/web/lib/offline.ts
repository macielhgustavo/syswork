import { openDB, type DBSchema } from "idb";
import { api, ApiError, message, type Me, type Resources } from "./model";
export type Change = {
  id: string;
  member: string;
  entity: string;
  path: string;
  method: string;
  body: any;
  sealed?: { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
  at: number;
  state: "pendente" | "conflito" | "falha";
  error?: string;
};
interface Store extends DBSchema {
  views: { key: string; value: { key: string; at: number; data: unknown } };
  meta: { key: string; value: { me: Me; until: number; resources: Resources } };
  queue: { key: string; value: Change; indexes: { member: string } };
}
let connection: ReturnType<typeof openDB<Store>> | undefined;
const db = () =>
  (connection ??= openDB<Store>("syswork-piloto-v1", 2, {
    upgrade(d, previous) {
      if (previous < 1) {
        d.createObjectStore("meta");
        d.createObjectStore("queue", { keyPath: "id" }).createIndex(
          "member",
          "member",
        );
      }
      if (previous < 2) d.createObjectStore("views", { keyPath: "key" });
    },
  }));
export async function remember(me: Me, resources: Resources) {
  const d = await db();
  const old = await d.get("meta", "active");
  if (old?.me.member !== me.member || old.me.role !== me.role)
    await d.clear("views");
  await d.put(
    "meta",
    {
      me,
      resources,
      until: Math.min(Date.now() + 4 * 3600e3, Date.parse(me.expires_at)),
    },
    "active",
  );
}
export async function cached() {
  const d = await db();
  const v = await d.get("meta", "active");
  if (v && v.until > Date.now()) return v;
  await d.delete("meta", "active");
}
export async function lock() {
  const d = await db();
  const tx = d.transaction(["meta", "views"], "readwrite");
  await tx.objectStore("meta").delete("active");
  await tx.objectStore("views").clear();
  await tx.done;
}
export async function pending(member: string) {
  const d = await db();
  return (await d.getAllFromIndex("queue", "member", member)).sort(
    (a, b) => a.at - b.at || a.id.localeCompare(b.id),
  );
}
// O CryptoKey não exportável é clonado pelo IndexedDB. Não protege contra JS malicioso da mesma origem.
const aad = (member: string, id: string) =>
  new TextEncoder().encode(member + "/" + id);
async function seal(member: string, id: string, body: unknown) {
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad(member, id) },
    key,
    new TextEncoder().encode(JSON.stringify(body)),
  );
  return { key, iv, bytes };
}
async function submission(row: Change) {
  if (!row.sealed) return row.body;
  const { key, iv, bytes } = row.sealed;
  const raw = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: aad(row.member, row.id) },
    key,
    bytes,
  );
  return JSON.parse(new TextDecoder().decode(raw));
}
export async function enqueue(
  me: Me,
  path: string,
  method: string,
  entity: string,
  body: any,
  replaceId?: string,
) {
  if (
    me.segment === "transportadora" &&
    ((path !== "frota/readings" &&
      !(path === "frota/operations" && body.kind === "check")) ||
      method !== "POST")
  )
    throw Error(
      "Apenas inspeções, aferições e hodômetro podem entrar na fila.",
    );
  const v = await cached();
  if (v?.me.member !== me.member)
    throw Error("Entre novamente antes de salvar neste dispositivo.");
  const d = await db(),
    id = body.mutationId || body.id;
  const sealed =
    path === "frota/operations" && body.kind === "check"
      ? await seal(me.member, id, body)
      : undefined;
  const tx = d.transaction("queue", "readwrite");
  const previous = await tx.store.index("member").getAll(me.member);
  if (
    sealed &&
    previous.some(
      (r) =>
        r.body.kind === "check" &&
        r.body.shift === body.shift &&
        r.body.template === body.template,
    )
  )
    throw Error("Esta inspeção já está na fila. Confira a sincronização.");
  const at = Math.max(Date.now(), ...previous.map((row) => row.at + 1));
  let position = at;
  if (replaceId) {
    const old = await tx.store.get(replaceId);
    if (
      !old ||
      old.member !== me.member ||
      old.entity !== entity ||
      old.state === "pendente"
    ) {
      tx.abort();
      throw Error("A fila mudou. Reabra a conciliação.");
    }
    position = old.at;
    await tx.store.delete(replaceId);
  }
  await tx.store.add({
    id,
    member: me.member,
    entity,
    path,
    method,
    body: sealed
      ? { kind: "check", shift: body.shift, template: body.template }
      : body,
    sealed,
    at: position,
    state: "pendente",
  });
  await tx.done;
}
export async function discard(member: string, id: string) {
  const d = await db();
  const row = await d.get("queue", id);
  if (row?.member === member) await d.delete("queue", id);
}
export async function flush(me: Me) {
  const d = await db();
  const blocked = new Set<string>();
  for (const row of await pending(me.member)) {
    if (row.state !== "pendente" || blocked.has(row.entity)) {
      blocked.add(row.entity);
      continue;
    }
    try {
      let body;
      try {
        body = await submission(row);
      } catch {
        await d.put("queue", {
          ...row,
          state: "falha",
          error:
            "Não foi possível abrir esta inspeção. Registro preservado para conferência.",
        });
        blocked.add(row.entity);
        continue;
      }
      await api(row.path, row.method, body, me.member);
      await d.delete("queue", row.id);
    } catch (e) {
      if (
        e instanceof ApiError &&
        [401, 403].includes(e.status) &&
        ["SESSAO", "CONTEXTO"].includes(e.code)
      ) {
        await lock();
        throw e;
      }
      if (!(e instanceof ApiError) || e.status >= 500 || e.status === 429)
        break;
      await d.put("queue", {
        ...row,
        state: e.status === 409 ? "conflito" : "falha",
        error: message(e),
      });
      blocked.add(row.entity);
    }
  }
  return pending(me.member);
}

const cacheable = (path: string) =>
  path === "frota/operations" ||
  /^frota\/(tires|vehicles)(?:\/[a-f0-9-]{36}|\?[^/]*)?$/.test(path) ||
  /^orders(?:\?|\/[a-f0-9-]{36}$|$)/.test(path);
export async function rememberView(
  member: string,
  path: string,
  data: unknown,
) {
  if (!cacheable(path) || (await cached())?.me.member !== member) return;
  const d = await db(),
    tx = d.transaction("views", "readwrite");
  // A consulta offline conserva o mapa e a versão, sem valores financeiros.
  const snapshot =
    path === "frota/operations"
      ? {
          ...(data as object),
          offline: true,
          people: [],
          drivers: [],
          history: [],
          orders: [],
          plans: [],
          services: [],
          checks: (data as any).checks.map(
            ({ id, series, shift, template }: any) => ({
              id,
              series,
              shift,
              template,
            }),
          ),
        }
      : path.startsWith("frota/")
        ? JSON.parse(
            JSON.stringify(data, (key, value) =>
              /^(cost|cpk|legacy|unverified)/.test(key) ? undefined : value,
            ),
          )
        : data;
  await tx.store.put({
    key: member + "/" + path,
    at: Date.now(),
    data: snapshot,
  });
  const rows = (await tx.store.getAll()).sort((a, b) => b.at - a.at);
  for (const row of rows.slice(20)) await tx.store.delete(row.key);
  await tx.done;
}
export async function localView<T>(member: string, path: string) {
  if (!cacheable(path) || (await cached())?.me.member !== member) return;
  const v = await (await db()).get("views", member + "/" + path);
  return v?.data as T | undefined;
}
