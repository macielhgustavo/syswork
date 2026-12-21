import React, { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { API_URL, authorized } from "./api";
import { useAuth } from "./auth";
import { protectedStore } from "./protected-store";
import { Button, Card, Muted, Loading, ErrorBox } from "./components";

type Snapshot<T> = { at: number; data: T };
// A identidade inclui a versão usada na coleta. Nunca preencher uma versão nova com respostas antigas.
export function useDraft<T extends Record<string, unknown>>(
  identity: string,
  data: T,
  restore: (data: T) => void,
) {
  const { me } = useAuth();
  const member = me?.member ?? "";
  const key =
    "syswork.draft." + JSON.stringify([API_URL, member, me?.role, identity]);
  const [loaded, setLoaded] = useState("");
  const [saved, setSaved] = useState<Snapshot<T> | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const stopped = useRef(false);
  const initial = useRef(data);
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    let active = true;
    stopped.current = false;
    setError("");
    void protectedStore
      .getItem(key)
      .then((raw) => {
        if (!active || !authorized(member)) return;
        setSaved(raw ? JSON.parse(raw) : null);
        setLoaded(key);
      })
      .catch(() => {
        if (active)
          setError("Rascunho indisponível. Preserve os dados do aparelho.");
      });
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") pending.current?.();
    });
    return () => {
      active = false;
      listener.remove();
      pending.current?.();
      pending.current = null;
    };
  }, [key, member, retry]);

  const ready = loaded === key && !saved;
  useEffect(() => {
    pending.current = null;
    if (!ready || stopped.current) return;
    if (Object.keys(data).every((k) => Object.is(data[k], initial.current[k])))
      return;
    function write() {
      if (stopped.current || !pending.current) return;
      pending.current = null;
      initial.current = data;
      const value = JSON.stringify({
        at: Date.now(),
        data,
      });
      void protectedStore
        .setItem(key, value)
        .then(() => setError(""))
        .catch(() =>
          setError("Falha ao salvar o rascunho. Confira o armazenamento."),
        );
    }
    pending.current = write;
    const timer = setTimeout(write, 350);
    return () => clearTimeout(timer);
  }, [ready, key, data]);
  async function discard() {
    try {
      await protectedStore.setItem(key, "null");
      setSaved(null);
      setError("");
    } catch {
      setError("Não foi possível descartar o rascunho.");
    }
  }
  // Congela a escrita antes de incluir a baixa do rascunho no mesmo commit da fila.
  async function submit<R>(save: (key: string) => Promise<R>) {
    if (!ready || stopped.current) throw Error("Revise o rascunho.");
    pending.current?.();
    stopped.current = true;
    try {
      return await save(key);
    } catch (e) {
      stopped.current = false;
      throw e;
    }
  }
  const gate =
    loaded !== key ? (
      error ? (
        <ErrorBox message={error} onRetry={() => setRetry((n) => n + 1)} />
      ) : (
        <Loading label="Verificando rascunho…" />
      )
    ) : saved ? (
      <Card>
        <Muted>
          Coleta interrompida em {new Date(saved.at).toLocaleString("pt-BR")}.
          Confira as leituras antes de confirmar.
        </Muted>
        {error && <ErrorBox message={error} />}
        <Button
          label="Continuar preenchimento"
          onPress={() => {
            initial.current = saved.data;
            restore(saved.data);
            setSaved(null);
          }}
        />
        <Button
          variant="ghost"
          label="Descartar rascunho"
          onPress={() => void discard()}
        />
      </Card>
    ) : null;
  return {
    gate,
    submit,
    reset: (value: T) => {
      initial.current = value;
      stopped.current = false;
      setError("");
    },
    warning: error ? <ErrorBox message={error} /> : null,
  };
}
