import type { VehicleDetail } from "./types";

export type Step = {
  id: string;
  fireNumber: string;
  baseVersion: number;
  code: string;
};
// Resumo transitório para conferência. O envio continua exclusivamente na fila.
export type Round = {
  plate: string;
  index: number;
  steps: Step[];
  saved?: string[];
};

// Preserve a ordem do mapa e nunca infira uma versão para dados antigos do cache.
export function roundSteps(
  positions: VehicleDetail["positions"],
  pending: readonly { kind: string; target: string }[],
) {
  const seen = new Set(
    pending.filter((x) => x.kind === "afericao").map((x) => x.target),
  );
  const steps: Step[] = [];
  for (const { code, kind, tire, axle } of positions) {
    if (
      !Number.isInteger(axle) ||
      Number(axle) <= 0 ||
      kind === "estepe" ||
      !tire ||
      typeof tire !== "object"
    )
      continue;
    const { id, fire_number, version, status, position } = tire as Record<
      string,
      unknown
    >;
    if (
      status !== "montado" ||
      position !== code ||
      typeof id !== "string" ||
      !id ||
      seen.has(id) ||
      typeof fire_number !== "string" ||
      !fire_number ||
      typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1
    )
      continue;
    seen.add(id);
    steps.push({ id, code, fireNumber: fire_number, baseVersion: version });
  }
  return steps;
}
