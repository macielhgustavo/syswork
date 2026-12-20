"use client";
import { useState } from "react";
import { useWork } from "../lib/context";

// Keep filters on this browser history entry only. Never persist API results.
export function useRouteFilter(field: string, initial = "") {
  const { me } = useWork();
  const key = [me.tenant, me.member, me.branch, me.role, field].join(":");
  const [value, set] = useState(() => {
    const saved = history.state?.sysworkFilters?.[key];
    return typeof saved === "string" ? saved : initial;
  });
  return [
    value as string,
    (next: string) => {
      set(next);
      try {
        history.replaceState(
          {
            ...history.state,
            sysworkFilters: { ...history.state?.sysworkFilters, [key]: next },
          },
          "",
        );
      } catch {
        /* In-memory filters still work in restricted browsers. */
      }
    },
  ] as const;
}
