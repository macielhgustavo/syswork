"use client";
import { useState, useMemo } from "react";
import { motion, useReducedMotion } from "motion/react";
import { arrange, chassis, paints, tread, WIDTH, TH, TW } from "../materials";
import {
  inspection,
  mm,
  positionsOf,
  axleLayouts,
} from "../../../../packages/domain/frota";

const samples: [number, number, number, number][] = [
  [82, 79, 80, 106],
  [47, 42, 45, 99],
  [72, 74, 73, 104],
  [65, 68, 65, 105],
  [13, 15, 18, 92],
  [75, 78, 74, 102],
  [72, 73, 72, 103],
  [52, 44, 46, 96],
  [63, 60, 59, 102],
  [80, 79, 76, 107],
  [91, 90, 92, 105],
  [54, 51, 50, 101],
  [86, 85, 89, 104],
];
const labels = ["Regular", "Atenção", "Crítico"];
const colors = ["#007557", "#985200", "#b52732"];
export function reading(i: number) {
  const [a, b, c, psi] = samples[i],
    { minGroove, belowLegal } = inspection([a, b, c], psi);
  const rank = belowLegal ? 2 : minGroove < 50 ? 1 : 0;
  return {
    psi,
    values: [a, b, c],
    min: mm(minGroove),
    label: labels[rank],
    color: colors[rank],
    rank,
  };
}

export function DemoMap() {
  const reduced = useReducedMotion();
  const [layout, change] = useState("cavalo_6x2"),
    [index, select] = useState(1);
  const positions = useMemo(() => positionsOf(layout, 1), [layout]),
    { spots, height } = useMemo(
      () => arrange(layout, positions),
      [layout, positions],
    ),
    drawing = useMemo(() => chassis(layout), [layout]);
  const priority = positions.reduce(
    (best, p, i) =>
      p.axle &&
      Math.min(...reading(i).values) < Math.min(...reading(best).values)
        ? i
        : best,
    0,
  );
  const current = positions[index],
    r = reading(index);
  const sameAxle = positions.flatMap((p, i) =>
    current.axle && current.axle === p.axle
      ? [{ code: p.code, index: i, depth: Math.min(...reading(i).values) }]
      : [],
  );
  const range = sameAxle.map((item) => item.depth);
  const spread = range.length ? Math.max(...range) - Math.min(...range) : null;
  return (
    <div className="sw-lab">
      <div className="sw-rig">
        <div className="sw-instrument-head">
          <b>Signature Map</b>
          <span>Vista superior</span>
        </div>
        <label>
          Configuração
          <select
            value={layout}
            onChange={(e) => {
              change(e.target.value);
              select(1);
            }}
          >
            {Object.entries(axleLayouts).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <div
          className="sw-drawing"
          style={{ aspectRatio: WIDTH + "/" + height }}
        >
          <svg viewBox={"0 0 " + WIDTH + " " + height} aria-hidden="true">
            <defs dangerouslySetInnerHTML={{ __html: paints }} />
            <g dangerouslySetInnerHTML={{ __html: drawing }} />
            {positions.map((p, i) => {
              const { x, y } = spots.get(p.code)!,
                active = index === i;
              const right = p.side === "D";
              const end = right ? 490 : 110,
                mid =
                  y +
                  TH / 2 +
                  (p.code.endsWith("I") ? 28 : p.code.length === 3 ? -28 : 0);
              return (
                <g
                  key={p.code}
                  onClick={() => select(i)}
                  style={{ cursor: "pointer" }}
                >
                  <rect
                    x={x - 2}
                    y={y}
                    width={TW + 4}
                    height={TH}
                    fill="transparent"
                  />
                  <path
                    d={
                      "M" +
                      (x + TW / 2) +
                      " " +
                      (y + TH / 2) +
                      " L" +
                      end +
                      " " +
                      mid
                    }
                    fill="none"
                    stroke={active ? "#095fc5" : "#99aec2"}
                    strokeWidth={active ? 3 : 1.5}
                  />
                  <g
                    transform={"translate(" + x + " " + y + ")"}
                    dangerouslySetInnerHTML={{ __html: tread }}
                  />
                  {active && (
                    <rect
                      x={x - 4}
                      y={y - 4}
                      width={TW + 8}
                      height={TH + 8}
                      rx={8}
                      fill="#0077ff30"
                      stroke="#095fc5"
                      strokeWidth={4}
                    />
                  )}
                </g>
              );
            })}
          </svg>
          {positions.map((p, i) => {
            const { y } = spots.get(p.code)!,
              val = reading(i);
            const mid =
              y +
              TH / 2 +
              (p.code.endsWith("I") ? 28 : p.code.length === 3 ? -28 : 0);
            return (
              <button
                key={p.code}
                type="button"
                aria-label={p.code + " · " + val.label}
                aria-pressed={i === index}
                onClick={() => select(i)}
                style={{
                  left: p.side === "D" ? "89%" : "11%",
                  top: (mid * 100) / height + "%",
                }}
              >
                <i style={{ background: val.color }} />
                {p.code}
              </button>
            );
          })}
        </div>
        <div className="sw-axle" aria-live="polite">
          <strong>
            {current.axle
              ? "Eixo " + current.axle + " · sulcos mínimos"
              : "Reserva · fora da comparação"}
          </strong>
          {spread !== null && (
            <>
              <div className="sw-positions">
                {sameAxle.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => select(item.index)}
                    aria-pressed={item.index === index}
                    aria-label={
                      "Analisar leitura " +
                      (sameAxle.indexOf(item) + 1) +
                      " do eixo " +
                      current.axle +
                      ", " +
                      mm(item.depth)
                    }
                  >
                    <b>{item.code}</b>
                    <span>{mm(item.depth)}</span>
                  </button>
                ))}
              </div>
              <small>
                Diferença entre extremos · {mm(spread)}.{" "}
                {spread >= 20
                  ? "Vale conferir as leituras do eixo."
                  : "Compare também a pressão."}
              </small>
            </>
          )}
        </div>
      </div>
      <div className="sw-diag">
        <div className="sw-kicker">Demonstração · dados sintéticos</div>
        <h2>Do sulco à decisão.</h2>
        <div className="sw-explore" role="group" aria-label="Explorar leituras">
          {[
            [0, "Dianteira"],
            [1, "Atenção"],
            [priority, "Menor sulco"],
          ].map(([i, title], step) => (
            <button
              key={step}
              aria-pressed={index === Number(i)}
              onClick={() => select(Number(i))}
            >
              <span>0{step + 1}</span> {title}
            </button>
          ))}
        </div>
        <p>
          Selecione uma posição no desenho. O mapa mostra as três medidas do
          pneu e a diferença entre os menores sulcos do eixo.
        </p>
        <motion.div className="sw-read" aria-live="polite" aria-atomic="true">
          <div>
            <strong>
              {current.axle ? "Eixo " + current.axle : "Estepe"} ·{" "}
              {current.code}
            </strong>
            <b style={{ color: r.color }}>{r.label}</b>
          </div>
          <dl>
            <div>
              <dt>Menor sulco</dt>
              <dd>{r.min}</dd>
            </div>
            <div>
              <dt>Pressão</dt>
              <dd>{r.psi} psi</dd>
            </div>
          </dl>
          {r.values.map((v, i) => (
            <div className="sw-bar" key={i}>
              {["Externo", "Central", "Interno"][i]}
              <span>
                <motion.i
                  initial={false}
                  transition={reduced ? { duration: 0 } : { duration: 0.24 }}
                  animate={{ width: v + "%" }}
                  style={{ background: r.color }}
                />
              </span>
              {mm(v)}
            </div>
          ))}
          <small>
            Escala de 0 a 10 mm. Neste exemplo, o menor sulco sinaliza atenção
            abaixo de 5 mm e condição crítica abaixo de 1,6 mm.
          </small>
        </motion.div>
        <div className="sw-guide">
          <b>
            {r.rank === 2
              ? "Confira antes de liberar"
              : r.rank === 1
                ? "Programe uma nova aferição"
                : "Acompanhe a próxima leitura"}
          </b>
          <button
            type="button"
            onClick={() => select(index === priority ? 0 : priority)}
          >
            {index === priority
              ? "Conferir a dianteira"
              : "Localizar menor sulco em rodagem"}{" "}
            →
          </button>
        </div>
      </div>
    </div>
  );
}
