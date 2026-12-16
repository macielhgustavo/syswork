import { axleLayouts } from "../../../packages/domain/frota";

export const CX = 160,
  TW = 30,
  TH = 64,
  GAP = 3,
  WIDTH = 320,
  STEP = 96;

type Pos = { code: string; axle: number };

// Posição horizontal pelo sufixo do código: E/D em eixo simples, EE/EI/DI/DE em duplo.
function column(suffix: string) {
  const inner = CX - 48 - TW,
    right = CX + 48;
  return (
    {
      E: inner,
      D: right,
      EI: inner,
      EE: inner - TW - GAP,
      DI: right,
      DE: right + TW + GAP,
    }[suffix] ?? CX - TW / 2
  );
}

// Altura do centro de cada eixo. Carreta não tem cabine: os eixos ficam na traseira.
export function axleYs(layout: string) {
  const spec = axleLayouts[layout];
  return spec.axles.map((_, i) =>
    spec.vehicle === "carreta"
      ? 330 + 80 * i
      : i === 0
        ? 70
        : 280 + 80 * (i - 1),
  );
}

export function arrange(layout: string, positions: Pos[]) {
  const ys = axleYs(layout);
  const last = ys[ys.length - 1];
  const spares = positions.filter((p) => !p.axle);
  const spareTop = last + 62;
  const spots = new Map<string, { x: number; y: number }>();
  for (const p of positions) {
    if (!p.axle) {
      const total = spares.length * (TW + GAP) - GAP;
      spots.set(p.code, {
        x: CX - total / 2 + spares.indexOf(p) * (TW + GAP),
        y: spareTop,
      });
    } else
      spots.set(p.code, {
        x: column(p.code.slice(1)),
        y: ys[p.axle - 1] - TH / 2,
      });
  }
  return {
    spots,
    ys,
    last,
    spareTop,
    height: spares.length ? spareTop + TH + 16 : last + 80,
  };
}
