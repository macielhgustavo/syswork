// Sulco é coletado em mm com uma casa e enviado em décimos de mm (inteiro),
// conforme packages/domain/frota.ts. Pressão em psi inteiro.
export function parseGroove(value: string): number | null {
  if (!/^\d+([.,]\d)?$/.test(value.trim())) return null;
  const n = Number(value.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 30) return null;
  return Math.round(n * 10);
}

export const measurementFields = [
  "ext",
  "center",
  "int",
  "pressure",
  "odometer",
] as const;
export type MeasurementField = (typeof measurementFields)[number];
export type MeasurementValues = Record<MeasurementField, string>;
export const measurementLabels: Record<MeasurementField, string> = {
  ext: "Externo",
  center: "Central",
  int: "Interno",
  pressure: "Pressão (psi)",
  odometer: "Hodômetro (km)",
};

export function measureErrors(
  values: MeasurementValues,
): Partial<Record<MeasurementField, string>> {
  const errors: Partial<Record<MeasurementField, string>> = {};
  for (const key of ["ext", "center", "int"] as const) {
    if (parseGroove(values[key]) === null)
      errors[key] = "Use 0 a 30 mm, com até uma decimal.";
  }
  if (!/^\d+$/.test(values.pressure.trim()) || Number(values.pressure) > 200)
    errors.pressure = "Informe um número inteiro de 0 a 200.";
  if (
    values.odometer.trim() &&
    (!/^\d+$/.test(values.odometer.trim()) ||
      Number(values.odometer) > 10_000_000)
  )
    errors.odometer = "Informe o KM inteiro ou deixe em branco.";
  return errors;
}
