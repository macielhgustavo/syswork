import type { Tire, VehicleMap } from "./fleet-shared";
type Slot = VehicleMap["positions"][number];

// Em décimos de milímetro. Referência visual já usada no histórico do mapa.
export function check(t: Pick<Tire, "min_groove" | "level" | "spread">) {
  if (t.min_groove == null)
    return {
      label: "Aferir",
      priority: "Coleta",
      reason: "Sem leitura nesta vida. Registre os três sulcos e a pressão.",
    };
  if (t.level === "critico")
    return {
      label: "Inspecionar",
      priority: "Alta",
      reason:
        "Mínimo abaixo de 1,6 mm. Solicite avaliação do responsável antes de liberar o veículo.",
    };
  if (t.spread != null && t.spread >= 20)
    return {
      label: "Repetir",
      priority: "Revisão",
      reason:
        "Variação transversal de pelo menos 2 mm. Repita a medição nos três pontos.",
    };
  if (t.level === "atencao")
    return {
      label: "Rever",
      priority: "Atenção",
      reason:
        "Mínimo abaixo do aviso da filial. Confira o desgaste na próxima inspeção.",
    };
  return null;
}
export function contrast(a: Slot, b: Slot) {
  const x = a.tire,
    y = b.tire;
  if (
    !x ||
    !y ||
    x.id === y.id ||
    !a.axle ||
    a.axle !== b.axle ||
    x.size !== y.size ||
    x.life !== y.life ||
    !x.vehicle ||
    x.vehicle !== y.vehicle ||
    x.inspected_vehicle !== x.vehicle ||
    y.inspected_vehicle !== y.vehicle ||
    !x.inspected_at ||
    !y.inspected_at ||
    x.inspected_position !== a.code ||
    y.inspected_position !== b.code ||
    x.min_groove == null ||
    y.min_groove == null
  )
    return null;
  return Math.abs(x.min_groove - y.min_groove);
}
