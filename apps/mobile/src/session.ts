import type { Me } from "./types";
import { can } from "../../../packages/domain";
export type Grant = {
  me: Me;
  checked: number;
  rotated?: number;
  origin: string;
};
export function validGrant(
  g: Grant | null,
  member: string | null,
  origin: string,
  now = Date.now(),
) {
  const m = g?.me;
  return !!(
    g &&
    m &&
    member &&
    member === m.member &&
    m.actor &&
    m.tenant &&
    m.branch &&
    g.origin === origin &&
    m.segment === "transportadora" &&
    (can(m.role, "fleet_view") || m.role === "motorista") &&
    Number.isSafeInteger(g.checked) &&
    now >= g.checked &&
    now < g.checked + 4 * 3600000 &&
    now < Date.parse(m.expires_at)
  );
}
