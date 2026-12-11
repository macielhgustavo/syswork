"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { api, message, type Me, type Resources } from "./model";
import { rememberView, localView, type Change } from "./offline";
export type Workspace = {
  me: Me;
  resources: Resources;
  queue: Change[];
  online: boolean;
  revision: number;
  reload: () => Promise<void>;
  sync: () => Promise<Change[]>;
  notice: (v: string) => void;
  save: (
    path: string,
    method: string,
    entity: string,
    body: any,
    replaceId?: string,
  ) => Promise<boolean>;
};
export const Context = createContext<Workspace | null>(null);
export function useWork() {
  const v = useContext(Context);
  if (!v) throw Error("Workspace indisponível");
  return v;
}
export function useRead<T>(path: string) {
  const { me, revision, online } = useWork();
  const [state, set] = useState<{ path: string; data?: T; error?: string }>({
    path: "",
  });
  useEffect(() => {
    let current = true;
    set({ path });
    const offline = async () => {
      const data = await localView<T>(me.member, path);
      if (current)
        set(
          data
            ? { path, data }
            : { path, error: "Consulta indisponível sem conexão." },
        );
    };
    if (online)
      api<T>(path, "GET", undefined, me.member)
        .then((data) => {
          if (current) {
            set({ path, data });
            void rememberView(me.member, path, data).catch(() => {});
          }
        })
        .catch((e) => {
          if (e instanceof TypeError) void offline();
          else if (current) set({ path, error: message(e) });
        });
    else void offline();
    return () => {
      current = false;
    };
  }, [path, revision, me.member, online]);
  return path === state.path ? state : { path };
}
