import NetInfo from "@react-native-community/netinfo";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { can } from "../../../packages/domain";
import {
  api,
  ApiError,
  authorized,
  forget,
  onInvalidSession,
  verify,
  revalidate,
  restoreSession,
} from "./api";
import { flushQueue, loadQueue, type QueueItem } from "./queue";
import type { Me } from "./types";

type AuthState = {
  me: Me | null;
  booting: boolean;
  queue: QueueItem[];
  queueError: boolean;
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
  const [queueError, setQueueError] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncNote, setLastSyncNote] = useState<string | null>(null);
  const meRef = useRef<Me | null>(null);
  const transitions = useRef(Promise.resolve());
  const transition = useCallback((task: () => Promise<void>) => {
    const result = transitions.current.then(task, task);
    transitions.current = result.catch(() => {});
    return result;
  }, []);
  const reset = useCallback(() => {
    meRef.current = null;
    setMe(null);
    setQueue([]);
    setQueueError(false);
    setSyncing(false);
    setLastSyncNote(null);
  }, []);
  const refreshQueue = useCallback(async () => {
    const current = meRef.current;
    if (
      !current ||
      (!can(current.role, "inspect") && current.role !== "motorista")
    )
      return;
    try {
      const rows = await loadQueue(current.member);
      if (current === meRef.current) {
        setQueueError(false);
        setQueue(rows);
      }
    } catch {
      if (current === meRef.current) setQueueError(true);
    }
  }, []);
  const activate = useCallback(
    async (current: Me) => {
      reset();
      meRef.current = current;
      setMe(current);
      await refreshQueue();
    },
    [refreshQueue, reset],
  );
  const syncNow = useCallback(async () => {
    const current = meRef.current;
    if (
      !current ||
      (!can(current.role, "inspect") && current.role !== "motorista") ||
      !authorized(current.member)
    )
      return;
    setSyncing(true);
    try {
      const res = await flushQueue(current.member);
      if (current !== meRef.current) return;
      if (res.sent || res.conflicts)
        setLastSyncNote(
          "Último envio · " +
            res.sent +
            " confirmado(s) · " +
            res.conflicts +
            " em conflito",
        );
    } catch {
      if (current === meRef.current)
        setLastSyncNote("Não foi possível confirmar a fila. Tente novamente.");
    } finally {
      if (current === meRef.current) {
        await refreshQueue();
        if (current === meRef.current) setSyncing(false);
      }
    }
  }, [refreshQueue]);

  useEffect(() => {
    const expire = () => {
      const current = meRef.current;
      reset();
      void transition(async () => {
        if (current && !meRef.current) await forget();
      }).catch(() => {});
    };
    onInvalidSession(expire);
    void transition(async () => {
      try {
        await restoreSession();
        await activate(await verify(true));
        void syncNow();
      } catch {
        reset();
      } finally {
        setBooting(false);
      }
    });
    const check = () => {
      const current = meRef.current;
      if (current && !authorized(current.member)) expire();
    };
    const timer = setInterval(check, 15000);
    const app = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        check();
        refresh();
      }
    });
    const refresh = () => {
      const previous = meRef.current;
      if (!previous || AppState.currentState !== "active") return;
      void transition(async () => {
        if (previous !== meRef.current) return;
        try {
          const fresh = await revalidate();
          if (previous !== meRef.current) return;
          if (fresh.role !== previous.role || !previous.memberships.length)
            await activate(fresh);
          else if (fresh.expires_at !== previous.expires_at) {
            meRef.current = fresh;
            setMe(fresh);
          }
          void syncNow();
        } catch (e) {
          if (e instanceof ApiError && [401, 403].includes(e.status)) expire();
        }
      });
    };
    const retry = setInterval(refresh, 120000);
    const unsub = NetInfo.addEventListener((state) => {
      if (state.isConnected) refresh();
    });
    return () => {
      clearInterval(retry);
      unsub();
      app.remove();
      clearInterval(timer);
      onInvalidSession(() => {});
    };
  }, [activate, reset, syncNow, transition]);

  const signIn = (email: string, password: string) =>
    transition(async () => {
      await activate(await api.login(email, password));
      void syncNow();
    });
  const signOut = () =>
    transition(async () => {
      reset();
      setBooting(true);
      try {
        await api.logout();
      } finally {
        setBooting(false);
      }
    });
  const switchUnit = (member: string) =>
    transition(async () => {
      if (!meRef.current?.memberships.some((m) => m.id === member))
        throw new ApiError(403, "Filial indisponível.");
      setBooting(true);
      reset();
      try {
        await activate(await api.switchMember(member));
        void syncNow();
      } catch (e) {
        await forget();
        throw e;
      } finally {
        setBooting(false);
      }
    });
  return (
    <Ctx.Provider
      value={{
        me,
        booting,
        queue,
        queueError,
        syncing,
        lastSyncNote,
        signIn,
        signOut,
        switchUnit,
        refreshQueue,
        syncNow,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
