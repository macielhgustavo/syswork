import NetInfo from "@react-native-community/netinfo";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, restoreSession } from "./api";
import { flushQueue, loadQueue, type QueueItem } from "./queue";
import type { Me } from "./types";

type AuthState = {
  me: Me | null;
  booting: boolean;
  queue: QueueItem[];
  syncing: boolean;
  lastSyncNote: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  switchUnit: (member: string) => Promise<void>;
  refreshQueue: () => Promise<void>;
  syncNow: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth fora do AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [booting, setBooting] = useState(true);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncNote, setLastSyncNote] = useState<string | null>(null);
  const meRef = useRef<Me | null>(null);
  meRef.current = me;

  const refreshQueue = useCallback(async () => {
    const member = meRef.current?.member;
    setQueue(member ? await loadQueue(member) : []);
  }, []);

  const syncNow = useCallback(async () => {
    const member = meRef.current?.member;
    if (!member || syncing) return;
    setSyncing(true);
    try {
      const res = await flushQueue(member);
      setQueue(res.remaining);
      if (res.sent || res.conflicts) {
        setLastSyncNote(
          `${res.sent} leitura(s) sincronizada(s)` +
            (res.conflicts ? ` · ${res.conflicts} em conflito para conferência` : ""),
        );
      }
    } finally {
      setSyncing(false);
    }
  }, [syncing]);

  useEffect(() => {
    (async () => {
      try {
        await restoreSession();
        const current = await api.me();
        setMe(current);
        setQueue(await loadQueue(current.member));
      } catch {
        setMe(null);
      } finally {
        setBooting(false);
      }
    })();
  }, []);

  // Ao reconectar, tenta esvaziar a fila automaticamente.
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      if (state.isConnected && meRef.current) void syncNow();
    });
    return unsub;
  }, [syncNow]);

  const signIn = useCallback(async (email: string, password: string) => {
    const current = await api.login(email, password);
    setMe(current);
    setQueue(await loadQueue(current.member));
  }, []);

  const signOut = useCallback(async () => {
    await api.logout();
    setMe(null);
    setQueue([]);
    setLastSyncNote(null);
  }, []);

  const switchUnit = useCallback(async (member: string) => {
    const current = await api.switchMember(member);
    setMe(current);
    setQueue(await loadQueue(current.member));
  }, []);

  return (
    <Ctx.Provider
      value={{ me, booting, queue, syncing, lastSyncNote, signIn, signOut, switchUnit, refreshQueue, syncNow }}
    >
      {children}
    </Ctx.Provider>
  );
}
