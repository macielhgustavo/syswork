import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const [updated, stamp] = useState<Date | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const reload = useCallback(async () => {
    const current = ++sequence.current;
    setLoading(true);
    setError(null);
    try {
      const value = await fnRef.current();
      if (sequence.current === current) {
        setData(value);
        stamp(new Date());
      }
    } catch (e) {
      if (sequence.current === current)
        setError(
          e instanceof ApiError ? e.message : "Erro inesperado. Tente de novo.",
        );
    } finally {
      if (sequence.current === current) setLoading(false);
    }
    // deps dinâmicas de propósito: o chamador controla quando recarregar.
  }, deps);

  useEffect(() => {
    void reload();
    return () => {
      sequence.current++;
    };
  }, [reload]);

  return { updated, data, error, loading, reload };
}
