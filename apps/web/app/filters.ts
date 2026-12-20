"use client";
import { useState, useCallback } from "react";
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
    useCallback(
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
      [key],
    ),
  ] as const;
}

// Write only filter values on the destination entry, scoped like useRouteFilter.
// Native modified clicks still open the ordinary unfiltered destination.
export function useInvestigation() {
  const { me } = useWork();
  return (path: string, fields: Record<string, string>) => ({
    href: "#/" + path,
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      location.hash = "/" + path;
      try {
        const state = { ...history.state?.sysworkFilters };
        for (const [field, value] of Object.entries(fields))
          state[[me.tenant, me.member, me.branch, me.role, field].join(":")] =
            value;
        history.replaceState({ ...history.state, sysworkFilters: state }, "");
      } catch {
        /* Navigation remains available without the optional filters. */
      }
    },
  });
}
