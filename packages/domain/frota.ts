// Regras puras da Fase 1 (transportadoras). Unidades inteiras:
// dinheiro em centavos, distância em km, sulco em décimos de mm, pressão em psi.

export const vehicleKinds = {
  cavalo: "Cavalo mecânico",
  carreta: "Carreta",
  truck: "Caminhão rígido",
} as const;
export type VehicleKind = keyof typeof vehicleKinds;

type AxleSpec = { kind: "direcional" | "tracao" | "livre"; dual: boolean };
export const axleLayouts: Record<
  string,
  { label: string; vehicle: VehicleKind; axles: AxleSpec[] }
> = {
  cavalo_4x2: {
    label: "Cavalo 4x2",
    vehicle: "cavalo",
    axles: [
      { kind: "direcional", dual: false },
      { kind: "tracao", dual: true },
    ],
  },
  cavalo_6x2: {
    label: "Cavalo 6x2",
    vehicle: "cavalo",
    axles: [
      { kind: "direcional", dual: false },
      { kind: "tracao", dual: true },
      { kind: "livre", dual: true },
    ],
  },
  cavalo_6x4: {
    label: "Cavalo 6x4",
    vehicle: "cavalo",
    axles: [
      { kind: "direcional", dual: false },
      { kind: "tracao", dual: true },
      { kind: "tracao", dual: true },
    ],
  },
  truck_6x2: {
    label: "Truck 6x2",
    vehicle: "truck",
    axles: [
      { kind: "direcional", dual: false },
      { kind: "tracao", dual: true },
      { kind: "livre", dual: true },
    ],
  },
  carreta_2e: {
    label: "Carreta 2 eixos",
    vehicle: "carreta",
    axles: [
      { kind: "livre", dual: true },
      { kind: "livre", dual: true },
    ],
  },
  carreta_3e: {
    label: "Carreta 3 eixos",
    vehicle: "carreta",
    axles: [
      { kind: "livre", dual: true },
      { kind: "livre", dual: true },
      { kind: "livre", dual: true },
    ],
  },
};
export type AxleLayout = keyof typeof axleLayouts;

export type Position = {
  code: string;
  axle: number;
  side: "E" | "D" | "S";
  kind: AxleSpec["kind"] | "estepe";
};

// Códigos: 1E/1D em eixo simples; 2EE (externo esquerdo), 2EI, 2DI, 2DE em eixo duplo; E1 = estepe.
export function positionsOf(layout: string, spares = 1): Position[] {
  const spec = axleLayouts[layout];
  if (!spec) throw Error("Configuração de eixos desconhecida.");
  if (!Number.isInteger(spares) || spares < 0 || spares > 2)
    throw Error("Quantidade de estepes inválida.");
  const out: Position[] = [];
  spec.axles.forEach((axle, i) => {
    const n = i + 1;
    const codes = axle.dual
      ? (["EE", "EI", "DI", "DE"] as const)
      : (["E", "D"] as const);
    for (const c of codes)
      out.push({
        code: n + c,
        axle: n,
        side: c[0] as "E" | "D",
        kind: axle.kind,
      });
  });
  for (let s = 1; s <= spares; s++)
    out.push({ code: "E" + s, axle: 0, side: "S", kind: "estepe" });
  return out;
}

export function positionOf(layout: string, spares: number, code: string) {
  const position = positionsOf(layout, spares).find((p) => p.code === code);
  if (!position) throw Error("Posição inexistente neste veículo.");
  return position;
}

export const tireStatuses = {
  estoque: "Em estoque",
  montado: "Montado",
  recapagem: "Em recapagem",
  descartado: "Descartado",
} as const;
export type TireStatus = keyof typeof tireStatuses;

export const movementTypes = {
  montagem: "Montagem",
  rodizio: "Rodízio",
  retirada: "Retirada",
  envio_recapagem: "Envio para recapagem",
  retorno_recapagem: "Retorno da recapagem",
  conserto: "Conserto",
  descarte: "Descarte",
} as const;
export type MovementType = keyof typeof movementTypes;

const moves: Record<MovementType, { from: TireStatus[]; to: TireStatus | null }> = {
  montagem: { from: ["estoque"], to: "montado" },
  rodizio: { from: ["montado"], to: "montado" },
  retirada: { from: ["montado"], to: "estoque" },
  envio_recapagem: { from: ["estoque"], to: "recapagem" },
  retorno_recapagem: { from: ["recapagem"], to: "estoque" },
  conserto: { from: ["estoque", "montado"], to: null },
  descarte: { from: ["estoque", "recapagem"], to: "descartado" },
};

// Devolve o novo estado; null em `to` significa que o estado não muda.
export function nextStatus(current: TireStatus, type: MovementType): TireStatus {
  const rule = moves[type];
  if (!rule) throw Error("Movimentação desconhecida.");
  if (!rule.from.includes(current))
    throw Error(
      `${movementTypes[type]} não é permitida para pneu ${tireStatuses[current].toLowerCase()}.`,
    );
  return rule.to ?? current;
}

export const MAX_KM = 10_000_000;
export const MAX_COST = 100_000_00; // R$ 100 mil por lançamento

export function checkOdometer(previous: number | null, next: number) {
  if (!Number.isInteger(next) || next < 0 || next > MAX_KM)
    throw Error("Hodômetro fora do limite.");
  if (previous !== null && next < previous)
    throw Error("Hodômetro menor que a última leitura.");
  return next;
}

// Km rodado em um período montado: diferença entre leitura na retirada e na montagem.
export function stintKm(mountKm: number, removeKm: number) {
  checkOdometer(null, mountKm);
  checkOdometer(mountKm, removeKm);
  return removeKm - mountKm;
}

export function closedKm(from: Position, mountedKm: number, boundary: number) {
  const distance = stintKm(mountedKm, boundary);
  return from.kind === "estepe" ? 0 : distance;
}

// null mantém o período aberto. Zero encerra um período sem rodagem.
export function rotationKm(
  from: Position,
  to: Position,
  mountedKm: number,
  boundary: number | null,
) {
  if (from.code === to.code) throw Error("O pneu já está nesta posição.");
  checkOdometer(null, mountedKm);
  if (boundary !== null) checkOdometer(mountedKm, boundary);
  if ((from.kind === "estepe") === (to.kind === "estepe"))
    return { mountedKm, kmRun: null };
  if (boundary === null)
    throw Error("Informe o hodômetro para mudar entre estepe e rodagem.");
  return { mountedKm: boundary, kmRun: closedKm(from, mountedKm, boundary) };
}

export type LifeCost = { life: number; costCents: number; km: number };

// CPK em milésimos de centavo por km (inteiro, half-up). null quando ainda não rodou.
export function cpk(costCents: number, km: number): number | null {
  if (!Number.isInteger(costCents) || costCents < 0)
    throw Error("Custo inválido.");
  // A carcaça pode somar as dez vidas (0 a 9), cada uma limitada a MAX_KM.
  if (!Number.isInteger(km) || km < 0 || km > 10 * MAX_KM)
    throw Error("Quilometragem inválida.");
  if (km === 0) return null;
  return Math.floor((costCents * 1000 * 2 + km) / (2 * km));
}

// Custo total = compra + recapagens + consertos de todas as vidas; km total = soma das vidas.
export function tireCpk(lives: LifeCost[]) {
  const cost = lives.reduce((s, l) => s + l.costCents, 0);
  const km = lives.reduce((s, l) => s + l.km, 0);
  return {
    costCents: cost,
    km,
    cpk: cpk(cost, km),
    byLife: lives.map((l) => ({ ...l, cpk: cpk(l.costCents, l.km) })),
  };
}

// R$ por km com 4 casas: 1234 milésimos de centavo = R$ 0,0123
export const formatCpk = (milli: number | null) =>
  milli === null
    ? "—"
    : new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
        minimumFractionDigits: 4,
        maximumFractionDigits: 4,
      }).format(milli / 100_000) + "/km";

export const MAX_GROOVE = 300; // 30,0 mm
export const LEGAL_MIN_GROOVE = 16; // 1,6 mm (Resolução CONTRAN)

export function inspection(grooves: [number, number, number], psi: number) {
  for (const g of grooves)
    if (!Number.isInteger(g) || g < 0 || g > MAX_GROOVE)
      throw Error("Sulco deve estar entre 0 e 30,0 mm.");
  if (!Number.isInteger(psi) || psi < 0 || psi > 200)
    throw Error("Pressão deve estar entre 0 e 200 psi.");
  const min = Math.min(...grooves);
  return { minGroove: min, belowLegal: min < LEGAL_MIN_GROOVE };
}

export const mm = (tenths: number) =>
  (tenths / 10).toLocaleString("pt-BR", { minimumFractionDigits: 1 }) + " mm";

// Validação de DOT: 4 dígitos semana+ano (ex.: 2324 = semana 23 de 2024).
export function parseDot(dot: string) {
  const m = /^(\d{2})(\d{2})$/.exec(dot.trim());
  if (!m) throw Error("DOT deve ter 4 dígitos (semana e ano).");
  const week = Number(m[1]);
  if (week < 1 || week > 53) throw Error("Semana do DOT inválida.");
  return { week, year: 2000 + Number(m[2]) };
}
