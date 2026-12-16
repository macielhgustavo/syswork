// Tipos defensivos: a OpenAPI declara as listagens de frota como linhas com
// `id` + campos adicionais (additionalProperties). Os nomes abaixo cobrem os
// campos observados nos contratos/web; qualquer campo extra é preservado.
export type Row = { id: string } & Record<string, unknown>;

export type Me = {
  actor: string;
  member: string;
  tenant: string;
  branch: string;
  role: string;
  name: string;
  org: string;
  unit: string;
  timezone?: string;
  segment: string;
  expires_at: string;
  demo?: boolean;
  memberships: Array<{ id: string; org: string; unit: string }>;
};

export type VehicleDetail = { vehicle: Row; positions: Array<Record<string, unknown> & { code: string }> };
export type TireDetail = {
  tire: Row;
  lives: Array<Record<string, unknown>>;
  movements: Array<Record<string, unknown>>;
  inspections: Array<Record<string, unknown>>;
};

export function pick(row: Record<string, unknown> | undefined, keys: string[]): unknown {
  if (!row) return undefined;
  for (const k of keys) if (row[k] !== undefined && row[k] !== null && row[k] !== "") return row[k];
  return undefined;
}
export function text(row: Record<string, unknown> | undefined, keys: string[], fallback = "—"): string {
  const v = pick(row, keys);
  return v === undefined ? fallback : String(v);
}
export function num(row: Record<string, unknown> | undefined, keys: string[]): number | null {
  const v = pick(row, keys);
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
export const fmtKm = (v: number | null) =>
  v === null ? "—" : `${Math.round(v).toLocaleString("pt-BR")} km`;
// CPK da API é inteiro em milésimos de centavo/km (packages/domain/frota.ts).
export const fmtCpk = (milli: number | null) =>
  milli === null ? "—" : `R$ ${(milli / 100000).toFixed(4).replace(".", ",")}/km`;
export const fmtDate = (v: unknown) => {
  if (typeof v !== "string") return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString("pt-BR");
};
