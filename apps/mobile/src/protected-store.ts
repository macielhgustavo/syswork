import { openDatabaseAsync } from "expo-sqlite";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from "expo-crypto";
const name = "syswork.outbox.key.v1";
let key: Promise<AESEncryptionKey> | undefined;
async function getKey() {
  const saved = await SecureStore.getItemAsync(name);
  if (saved) return AESEncryptionKey.import(saved, "base64");
  const created = await AESEncryptionKey.generate();
  await SecureStore.setItemAsync(name, await created.encoded("base64"));
  return created;
}
const secret = () =>
  (key ??= getKey().catch((e) => {
    key = undefined;
    throw e;
  }));
async function connect() {
  const db = await openDatabaseAsync("campo.db");
  await db.execAsync(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS chunks (id TEXT, part INTEGER, body TEXT NOT NULL, PRIMARY KEY(id,part));",
  );
  return db;
}
let pending: ReturnType<typeof connect> | undefined;
const database = () =>
  (pending ??= connect().catch((e) => {
    pending = undefined;
    throw e;
  }));
async function legacy(k: string) {
  if (!k.startsWith("syswork.queue.")) return null;
  const value = await AsyncStorage.getItem(k);
  if (!value?.startsWith("gcm:")) return value;
  const count = Number(value.slice(4));
  if (!Number.isSafeInteger(count) || count < 1 || count > 2048)
    throw Error("Manifesto de fila inválido.");
  let bytes = "";
  for (let i = 0; i < count; i++) {
    const chunk = await AsyncStorage.getItem(k + "." + i);
    if (!chunk) throw Error("Fila incompleta.");
    bytes += chunk;
  }
  const result = await aesDecryptAsync(
    AESSealedData.fromCombined(bytes),
    await secret(),
  );
  return new TextDecoder().decode(result);
}
let tail = Promise.resolve();
async function publish(entries: [string, string][]) {
  const db = await database();
  const sealed: { id: string; bytes: string }[] = [];
  for (const [id, v] of entries) {
    const encrypted = await aesEncryptAsync(
      new TextEncoder().encode(JSON.stringify([id, v])),
      await secret(),
    );
    const bytes = await encrypted.combined("base64");
    if (bytes.length > 256000 * 2048) throw Error("Registro muito grande.");
    sealed.push({ id, bytes });
  }
  await db.withExclusiveTransactionAsync(async (tx) => {
    for (const { id, bytes } of sealed) {
      await tx.runAsync("DELETE FROM chunks WHERE id=?", id);
      for (let i = 0; i < bytes.length; i += 256000)
        await tx.runAsync(
          "INSERT INTO chunks VALUES (?,?,?)",
          id,
          i,
          bytes.slice(i, i + 256000),
        );
    }
  });
}
export const protectedStore = {
  getLegacyItem: legacy,
  async getItem(k: string) {
    const rows = await (
      await database()
    ).getAllAsync<{ body: string }>(
      "SELECT body FROM chunks WHERE id=? ORDER BY part",
      k,
    );
    if (!rows.length) return null;
    const raw = await aesDecryptAsync(
      AESSealedData.fromCombined(rows.map((r) => r.body).join("")),
      await secret(),
    );
    const [id, value] = JSON.parse(new TextDecoder().decode(raw));
    if (id !== k || typeof value !== "string")
      throw Error("Registro fora de contexto.");
    return value as string;
  },
  setItem(k: string, v: string) {
    return protectedStore.commit([[k, v]]);
  },
  commit(entries: [string, string][]) {
    const next = tail.then(() => publish(entries));
    tail = next.catch(() => {});
    return next;
  },
};
