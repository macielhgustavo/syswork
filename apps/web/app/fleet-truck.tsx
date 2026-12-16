"use client";
import { axleLayouts } from "../../../packages/domain/frota";
import { Cpk, distance, type Tire, type VehicleMap } from "./fleet-shared";
import { arrange, axleYs, CX, TH, TW, WIDTH } from "./fleet-geometry";

type Slot = VehicleMap["positions"][number];

const levelName: Record<string, string> = {
  ok: "Regular",
  atencao: "Atenção",
  critico: "Crítico",
};
const axleName = {
  direcional: "Direcional",
  tracao: "Tração",
  livre: "Livre",
} as const;
const mm = (tenths: number) =>
  (tenths / 10).toFixed(1).replace(".", ",") + " mm";

function Chassis({ layout, last }: { layout: string; last: number }) {
  const spec = axleLayouts[layout];
  const rail = (x: number, y2: number) => (
    <line x1={x} y1={106} x2={x} y2={y2} strokeWidth={3} />
  );
  const tail = last + 54;
  const ys = axleYs(layout);
  const lines = spec.axles.map((axle, i) => {
    const y = ys[i];
    return (
      <g key={i}>
        <line x1={CX - 48} y1={y} x2={CX + 48} y2={y} strokeWidth={4} />
        {axle.kind === "tracao" && (
          <ellipse cx={CX} cy={y} rx={16} ry={10} strokeWidth={2} />
        )}
      </g>
    );
  });
  if (spec.vehicle === "carreta")
    return (
      <>
        <rect
          x={CX - 50}
          y={8}
          width={100}
          height={tail - 8}
          rx={6}
          strokeWidth={2.5}
        />
        <line x1={CX - 18} y1={8} x2={CX - 18} y2={tail} strokeWidth={3} />
        <line x1={CX + 18} y1={8} x2={CX + 18} y2={tail} strokeWidth={3} />
        <circle cx={CX} cy={38} r={10} strokeWidth={2} />
        <rect
          x={CX - 40}
          y={110}
          width={10}
          height={26}
          rx={3}
          strokeWidth={2}
        />
        <rect
          x={CX + 30}
          y={110}
          width={10}
          height={26}
          rx={3}
          strokeWidth={2}
        />
        {lines}
      </>
    );
  return (
    <>
      <rect
        x={CX - 62}
        y={8}
        width={124}
        height={98}
        rx={26}
        strokeWidth={2.5}
      />
      <path d={`M${CX - 46} 36 Q${CX} 22 ${CX + 46} 36`} strokeWidth={2} />
      <rect
        x={CX - 46}
        y={58}
        width={92}
        height={34}
        rx={10}
        strokeWidth={1.5}
      />
      {rail(CX - 18, tail)}
      {rail(CX + 18, tail)}
      <rect x={CX - 44} y={122} width={88} height={64} rx={8} strokeWidth={2} />
      <rect x={CX - 14} y={204} width={28} height={44} rx={6} strokeWidth={2} />
      <rect x={CX + 24} y={150} width={24} height={52} rx={6} strokeWidth={2} />
      <line x1={CX} y1={248} x2={CX} y2={280} strokeWidth={2} />
      {spec.vehicle === "truck" && (
        <rect
          x={CX - 40}
          y={300}
          width={80}
          height={Math.max(60, last - 300 + 34)}
          rx={5}
          strokeWidth={1.5}
          strokeDasharray="5 4"
        />
      )}
      {lines}
    </>
  );
}

export function TruckMap({
  layout,
  positions,
  selected,
  onSelect,
}: {
  layout: string;
  positions: Slot[];
  selected: string | null;
  onSelect: (code: string) => void;
}) {
  const spec = axleLayouts[layout];
  if (!spec) return null;
  const { spots, ys, last, spareTop, height } = arrange(layout, positions);
  const spares = positions.filter((p) => !p.axle);
  return (
    <svg
      className="truckMap"
      viewBox={`0 0 ${WIDTH} ${height}`}
      role="group"
      aria-label="Mapa de eixos, visto de cima. A frente do veículo fica no alto."
    >
      <g className="chassis">
        <Chassis layout={layout} last={last} />
      </g>
      {spec.axles.map((axle, i) => (
        <text key={i} className="axleName" x={4} y={ys[i] - 2}>
          <tspan>Eixo {i + 1}</tspan>
          <tspan x={4} dy={11}>
            {axleName[axle.kind]}
          </tspan>
        </text>
      ))}
      {spares.length > 0 && (
        <text
          className="axleName"
          x={spots.get(spares[0].code)!.x - 8}
          y={spareTop + TH / 2 + 3}
          textAnchor="end"
        >
          Reserva
        </text>
      )}
      {positions.map((p) => {
        const { x, y } = spots.get(p.code)!;
        const t = p.tire;
        const on = selected === p.code;
        const name = t
          ? `Posição ${p.code}, pneu ${t.fire_number}${t.level ? ", " + levelName[t.level] : ""}`
          : `Posição ${p.code}, livre`;
        return (
          <g
            key={p.code}
            className={
              "slot " +
              (t ? (t.level ?? "") : "vacant") +
              (on ? " selected" : "")
            }
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={name}
            onClick={() => onSelect(p.code)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(p.code);
              }
            }}
          >
            {on && (
              <rect
                className="ring"
                x={x - 5}
                y={y - 5}
                width={TW + 10}
                height={TH + 10}
                rx={10}
              />
            )}
            <rect
              className="tireBody"
              x={x}
              y={y}
              width={TW}
              height={TH}
              rx={7}
            />
            <text className="code" x={x + TW / 2} y={y - 6} textAnchor="middle">
              {p.code}
            </text>
            <text
              className="fire"
              transform={`translate(${x + TW / 2 + 4} ${y + TH / 2}) rotate(-90)`}
              textAnchor="middle"
              {...(t && t.fire_number.length > 8
                ? {
                    textLength: TH - 8,
                    lengthAdjust: "spacingAndGlyphs" as const,
                  }
                : {})}
            >
              {t ? t.fire_number : "Livre"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// Ilustração do pneu visto de frente. A cor do anel segue a situação do sulco.
export function TireArt({ level }: { level: string | null }) {
  return (
    <svg
      className={"tireArt " + (level ?? "")}
      viewBox="0 0 120 120"
      role="img"
      aria-label="Ilustração de pneu"
    >
      <circle className="rubber" cx={60} cy={60} r={57} />
      <circle className="treadBlocks" cx={60} cy={60} r={51} />
      <circle className="sidewall" cx={60} cy={60} r={38} />
      <circle className="rim" cx={60} cy={60} r={25} />
      {[0, 72, 144, 216, 288].map((a) => (
        <circle
          key={a}
          className="lug"
          cx={60 + 14 * Math.sin((a * Math.PI) / 180)}
          cy={60 - 14 * Math.cos((a * Math.PI) / 180)}
          r={3.2}
        />
      ))}
      <circle className="hub" cx={60} cy={60} r={6} />
    </svg>
  );
}

export function SlotDetail({
  slot,
  canMove,
}: {
  slot: Slot | undefined;
  canMove: boolean;
}) {
  if (!slot)
    return (
      <>
        <TireArt level={null} />
        <p>Selecione um pneu no mapa para ver quem é e como está.</p>
      </>
    );
  const t: Tire | null = slot.tire;
  if (!t)
    return (
      <>
        <TireArt level={null} />
        <strong className="fireNumber">Posição {slot.code}</strong>
        <p>Posição livre, sem pneu montado.</p>
        {canMove && (
          <a className="button primary" href="#/pneus">
            Escolher pneu para montar
          </a>
        )}
      </>
    );
  return (
    <>
      <TireArt level={t.level} />
      <div className="selectedHead">
        <small>Posição {slot.code}</small>
        {t.level && (
          <span className={"tireLevel " + t.level}>{levelName[t.level]}</span>
        )}
      </div>
      <strong className="fireNumber">{t.fire_number}</strong>
      <dl className="facts">
        <div>
          <dt>Pneu</dt>
          <dd>
            {t.brand} · {t.model}
          </dd>
        </div>
        <div>
          <dt>Medida</dt>
          <dd>{t.size}</dd>
        </div>
        <div>
          <dt>Vida</dt>
          <dd>{t.life === 0 ? "Nova" : t.life + "ª recapagem"}</dd>
        </div>
        <div>
          <dt>Sulco mínimo</dt>
          <dd>{t.min_groove === null ? "Sem aferição" : mm(t.min_groove)}</dd>
        </div>
        <div>
          <dt>Pressão</dt>
          <dd>{t.pressure_psi === null ? "—" : t.pressure_psi + " psi"}</dd>
        </div>
        <div>
          <dt>Rodagem</dt>
          <dd>
            {distance(t.km)}
            {t.km_incomplete ? " (incompleta)" : ""}
          </dd>
        </div>
      </dl>
      <Cpk tire={t} />
      <a className="button" href={"#/pneus/" + t.id}>
        Abrir pneu
      </a>
    </>
  );
}
