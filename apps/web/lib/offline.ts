import { openDB, type DBSchema } from "idb";
import { api, ApiError, message, type Me, type Resources } from "./model";
export type Change = {
  id: string;
  member: string;
  entity: string;
  path: string;
  method: string;
  body: any;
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
    (path !== "frota/readings" || method !== "POST")
  )
    throw Error("Apenas aferições e hodômetro podem entrar na fila.");
  const v = await cached();
  if (v?.me.member !== me.member)
    throw Error("Entre novamente antes de salvar neste dispositivo.");
  const d = await db(),
    id = body.mutationId || body.id;
  const tx = d.transaction("queue", "readwrite");
  const previous = await tx.store.index("member").getAll(me.member);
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
    body,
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
      await api(row.path, row.method, row.body, me.member);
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
  const snapshot = path.startsWith("frota/")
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
