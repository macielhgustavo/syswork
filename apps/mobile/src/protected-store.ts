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
// A fila escreve apenas no slot inativo. Dividir o ciphertext evita uma linha SQLite gigante.
export const protectedStore = {
  async getItem(k: string) {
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
  },
  async setItem(k: string, v: string) {
    if (!/\.[01](\.copy)?$/.test(k)) return AsyncStorage.setItem(k, v);
    const encrypted = await aesEncryptAsync(
      new TextEncoder().encode(v),
      await secret(),
    );
    const bytes = await encrypted.combined("base64");
    const size = 256000;
    const old = await AsyncStorage.getItem(k);
    const count = Math.ceil(bytes.length / size);
    if (count > 2048) throw Error("Fila muito grande.");
    for (let i = 0; i < count; i++)
      await AsyncStorage.setItem(
        k + "." + i,
        bytes.slice(i * size, (i + 1) * size),
      );
    await AsyncStorage.setItem(k, "gcm:" + count);
    if (old?.startsWith("gcm:"))
      for (let i = count; i < Math.min(2048, Number(old.slice(4))); i++)
        await AsyncStorage.removeItem(k + "." + i);
  },
};
