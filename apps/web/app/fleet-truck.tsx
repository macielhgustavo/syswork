"use client";
import { useRouteFilter } from "./filters";
import { check, contrast } from "./signature";
import {
  memo,
  useCallback,
  type RefObject,
  useMemo,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Crosshair,
  Plus,
  Minus,
  Maximize2,
  Minimize2,
  ArrowLeftRight,
  ArrowUp,
  ScanLine,
  RotateCcw,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { axleLayouts, formatCpk } from "../../../packages/domain/frota";
import {
  arrange,
  WIDTH,
  CX,
  TH,
  TW,
  chassis,
  paints,
  tread,
} from "./materials";
import { can } from "../../../packages/domain";
import { useWork, useRead } from "../lib/context";
import {
  Action,
  Km,
  Cpk,
  distance,
  eventName,
  dateTime,
  type Tire,
  type VehicleMap,
} from "./fleet-shared";
import type { Detail } from "./fleet-tire";

type Slot = VehicleMap["positions"][number];
const labels: Record<string, string> = {
  ok: "Regular",
  atencao: "Atenção",
  critico: "Crítico",
  none: "Sem leitura",
  free: "Livre",
};
const modes = [
  "Condição geral",
  "Sulcos",
  "Pressão",
  "Quilometragem",
  "CPK",
  "Criticidade",
  "Movimentações",
  "Vida",
  "Variação",
  "Inspeção",
];
const layers: Record<string, string> = {
  "Condição geral": "Número de fogo em cada posição",
  Sulcos: "Menor dos três sulcos aferidos · mm",
  Pressão: "Última pressão registrada · psi",
  Quilometragem: "Rodagem acumulada da carcaça · km",
  CPK: "Custos aprovados por km · todas as vidas",
  Criticidade: "Classificação pelo menor sulco",
  Movimentações: "Eventos registrados por pneu",
  Vida: "Pneu novo ou número de recapagens",
  Variação: "Amplitude transversal · mm",
  Inspeção: "Próxima conferência sugerida",
};
const mm = (n: number | null) =>
  n == null ? "—" : (n / 10).toFixed(1).replace(".", ",") + " mm";
const state = (t: Tire | null) => (t ? (t.level ?? "none") : "free");
const metric = (t: Tire | null, m: string) => {
  if (!t) return "Livre";
  switch (m) {
    case "Vida":
      return t.life ? t.life + "ª recap." : "Nova";
    case "Variação":
      return mm(t.spread ?? null);
    case "Inspeção":
      return check(t)?.label ?? "Sem sinal";
    case "Sulcos":
      return mm(t.min_groove);
    case "Pressão":
      return t.pressure_psi == null ? "—" : t.pressure_psi + " psi";
    case "Quilometragem":
      return t.km_incomplete ? "Incompleta" : distance(t.km);
    case "CPK":
      if (t.unverified) return "Revisar";
      if (t.km_incomplete) return "Km parcial";
      if (t.cost === 0) return "Sem aprov.";
      return t.cpk == null ? "—" : formatCpk(t.cpk);
    case "Criticidade":
      return labels[state(t)];
    case "Movimentações":
      return t.movement_count == null ? "—" : t.movement_count + " mov.";
    default:
      return t.fire_number;
  }
};
function History({ data, t }: { data: Detail; t: Tire }) {
  const { me } = useWork();
  const rows = data.inspections
    .filter((i) => i.life === t.life)
    .sort(
      (a, b) =>
        Date.parse(b.observed_at ?? b.at) - Date.parse(a.observed_at ?? a.at),
    )
    .slice(0, 5);
  const depths = rows.map((x) =>
    Math.min(x.groove_ext, x.groove_center, x.groove_int),
  );
  const last = rows[0];
  const previous = rows[1];
  const reviewed = data.lives.filter((l) => l.cpk != null && l.reconciled);
  return (
    <section className="tireTrend" aria-label="Evolução de sulco por posição">
      {last &&
        Math.max(last.groove_ext, last.groove_center, last.groove_int) -
          depths[0] >=
          20 && (
          <b>Diferença de pelo menos 2 mm. Repita a aferição transversal.</b>
        )}
      {rows.length > 1 && (
        <>
          <strong>Sulco mínimo · mais recente primeiro</strong>
          <p>
            {mm(depths[1])} → {mm(depths[0])} · {previous.pressure_psi} →{" "}
            {last.pressure_psi} psi
          </p>
          {previous.position !== last.position && (
            <small>As posições mudaram entre aferições.</small>
          )}
          {rows.map((x, i) => (
            <div
              key={x.id}
              title={dateTime(x.observed_at ?? x.at, me.timezone)}
            >
              <span>{x.position ?? "—"}</span>
              <i
                style={{
                  width: (100 * depths[i]) / Math.max(1, ...depths) + "%",
                }}
              />
              <span>{mm(depths[i])}</span>
            </div>
          ))}
        </>
      )}
      {can(me.role, "fleet_cost_view") &&
        reviewed.map((l) => (
          <span key={l.life}>
            Vida {l.life} · CPK aprovado {formatCpk(l.cpk!)}
          </span>
        ))}
    </section>
  );
}
function Reading({ t }: { t: Tire }) {
  const [settled, show] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => show(true), 100);
    return () => clearTimeout(timer);
  }, []);
  return settled ? (
    <ReadingHistory t={t} />
  ) : (
    <p role="status">Consultando histórico…</p>
  );
}
export function TreadSection({ data, t }: { data: Detail; t: Tire }) {
  const ins = data.inspections
    .filter((i) => i.life === t.life)
    .sort(
      (a, b) =>
        Date.parse(b.observed_at ?? b.at) - Date.parse(a.observed_at ?? a.at),
    )[0];
  const grooves = ins
    ? [ins.groove_ext, ins.groove_center, ins.groove_int]
    : [];
  const scale = Math.max(100, ...grooves);
  return (
    <>
      <div className="rubberCut">
        <svg
          viewBox="0 0 320 108"
          role="img"
          aria-label="Corte transversal do pneu, profundidade em milímetros"
        >
          <defs>
            <linearGradient id="compound" x2="0%" y2="100%">
              <stop stopColor="#36404b" />
              <stop offset="1" stopColor="#171d24" />
            </linearGradient>
          </defs>
          <path
            fill="url(#compound)"
            d="M10 105L12 64Q14 30 44 30H276Q306 30 308 64L310 105H288Q284 87 261 86H59Q36 87 32 105Z"
          />
          {Array.from({ length: 10 }, (_, i) => (
            <path
              key={i}
              stroke="#515a64"
              fill="none"
              d={`M${15 + i * 30} 78l14 -6 12 6`}
            />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <path
              key={"ply" + i}
              d={`M26 ${87 + i * 2}Q33 ${75 + i * 2} 58 ${75 + i * 2}H262Q287 ${75 + i * 2} 294 ${87 + i * 2}`}
              stroke={i % 2 ? "#465360" : "#637283"}
              strokeWidth=".7"
              fill="none"
            />
          ))}
          <path
            d="M20 96Q24 82 57 82H263Q296 82 300 96"
            stroke="#80accb"
            fill="none"
            strokeWidth="2"
          />
          {grooves.map((g, i) => {
            const x = 74 + i * 86,
              h = (39 * g) / scale;
            return (
              <g key={i}>
                <path
                  d={`M${x - 10} 29l4 ${h}h12l4 -${h}`}
                  fill="var(--bg)"
                  stroke="var(--bg)"
                />
                <path
                  d={`M${x} 28v${h}m-5 0h10`}
                  stroke={g === t.min_groove ? "var(--tone)" : "var(--primary)"}
                  strokeWidth={2}
                />
                <text
                  x={x}
                  y={18}
                  textAnchor="middle"
                  fontSize={14}
                  fill="var(--text)"
                >
                  {mm(g)}
                </text>
              </g>
            );
          })}
        </svg>
        {ins ? (
          <div className="flex justify-around text-xs text-subtle">
            <span>Externo</span>
            <span>Central</span>
            <span>Interno</span>
          </div>
        ) : (
          <p>Sem aferição nesta vida</p>
        )}
      </div>
    </>
  );
}
function ReadingHistory({ t }: { t: Tire }) {
  const { me } = useWork();
  const { data, error } = useRead<Detail>("frota/tires/" + t.id);
  if (!data) return <p role="status">{error || "Consultando histórico…"}</p>;
  return (
    <>
      <TreadSection data={data} t={t} />
      <History data={data} t={t} />
      <details>
        <summary>Aferições recentes · {data.inspections.length}</summary>
        {data.inspections.map((i) => (
          <p key={i.id}>
            {dateTime(i.observed_at ?? i.at, me.timezone)} · {i.position}
            <br />
            {[i.groove_ext, i.groove_center, i.groove_int]
              .map(mm)
              .join(" / ")}{" "}
            · {i.pressure_psi} psi
          </p>
        ))}
      </details>
      <details>
        <summary>Movimentações recentes · {data.movements.length}</summary>
        {data.movements.map((i) => (
          <p key={i.id}>
            {eventName(i.type)} · {dateTime(i.at, me.timezone)}
            <br />
            {i.from_position ?? "—"} → {i.to_position ?? "—"}
          </p>
        ))}
      </details>
    </>
  );
}
function Compare({ a, b, close }: { a: Slot; b: Slot; close: () => void }) {
  const { me } = useWork();
  const diff = contrast(a, b);
  return (
    <div className="sigCompare">
      <div className="sigFlex">
        <b>Referência · {a.code}</b>
        <button onClick={close}>Encerrar comparação</button>
      </div>
      {a.code === b.code || !b.tire ? (
        <p>Escolha outro pneu montado. Prefira o mesmo eixo, medida e vida.</p>
      ) : (
        <>
          {diff != null && (
            <div
              className="groovePair"
              aria-label="Comparativo de sulco mínimo"
            >
              {[a, b].map((x) => (
                <div key={x.code}>
                  <b>{x.code}</b>
                  <span>
                    <i
                      className={state(x.tire)}
                      style={{
                        width:
                          (100 * x.tire!.min_groove!) /
                            Math.max(
                              a.tire!.min_groove!,
                              b.tire!.min_groove!,
                              16,
                            ) +
                          "%",
                      }}
                    />
                  </span>
                  <strong>{mm(x.tire!.min_groove)}</strong>
                </div>
              ))}
            </div>
          )}
          <table>
            <thead>
              <tr>
                <th>Posição</th>
                {[a, b].map((p) => (
                  <th key={p.code} scope="col">
                    {p.code}
                    <br />
                    <a href={"#/pneus/" + p.tire!.id}>{p.tire!.fire_number}</a>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {["Sulcos", "Variação", "Pressão", "Vida", "Quilometragem"].map(
                (m) => (
                  <tr
                    key={m}
                    className={
                      m === "Sulcos" && diff != null && diff >= 20
                        ? "compareFlag"
                        : undefined
                    }
                  >
                    <th scope="row">{m === "Quilometragem" ? "Rodagem" : m}</th>
                    {[a, b].map((p) => (
                      <td key={p.code}>{metric(p.tire, m)}</td>
                    ))}
                  </tr>
                ),
              )}
              <tr>
                <th scope="row">Aferição</th>
                {[a, b].map((p) => (
                  <td key={p.code}>
                    {p.tire?.inspected_at ? (
                      <time
                        dateTime={p.tire.inspected_at}
                        title={dateTime(p.tire.inspected_at, me.timezone)}
                      >
                        {new Date(p.tire.inspected_at).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: me.timezone,
                        })}
                      </time>
                    ) : (
                      "—"
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
          {can(me.role, "inspect") && (
            <div className="odActions">
              {[a, b].map(
                (s) =>
                  s.tire &&
                  s.tire.status !== "descartado" && (
                    <a
                      key={s.code}
                      className="odInspect"
                      href={"#/pneus/" + s.tire.id + "/aferir"}
                    >
                      Aferir {s.code} · {s.tire.fire_number}
                    </a>
                  ),
              )}
            </div>
          )}
          {diff === null ? (
            <p>
              Sem diferença calculada. Confira eixo, medida, vida e origem das
              aferições nas posições atuais.
            </p>
          ) : (
            <div className="sigNote">
              <b>Diferença entre mínimos · {mm(diff)}</b>
              <p>
                {diff >= 20 ? "Confira os dois pneus no pátio. " : ""}As
                leituras podem ser de datas diferentes. A diferença não
                determina a causa do desgaste.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
function Diagnostic({ p, move }: { p: Slot; move?: () => void }) {
  const t = p.tire;
  const { me } = useWork();
  const advice = t && check(t);
  return (
    <div className={"diag " + state(t)} key={p.code}>
      <div className="flex items-center justify-between">
        <b>Posição {p.code}</b>
        <span className="levelTag">{labels[state(t)]}</span>
      </div>
      {t ? (
        <>
          <strong className="serial">{t.fire_number}</strong>
          <p>
            {t.brand} · {t.model} · {t.size}
          </p>
          <div className="readout">
            {[
              ["Vida", t.life === 0 ? "Nova" : t.life + "ª recap."],
              ["Sulco mínimo", mm(t.min_groove)],
              ["Pressão", metric(t, "Pressão")],
              ["Rodagem", metric(t, "Quilometragem")],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <Cpk tire={t} />
          {!advice && (
            <p className="readDate">
              {t.inspected_at
                ? "Aferido em " + dateTime(t.inspected_at, me.timezone)
                : "Data não registrada"}{" "}
              ·{" "}
              {t.inspected_position === p.code &&
              t.vehicle &&
              t.inspected_vehicle === t.vehicle
                ? "Posição correspondente"
                : "Conferir origem da leitura"}
            </p>
          )}
          {advice && (
            <div className="sigNote">
              <b>
                {advice.priority} · {advice.label} {t.fire_number}
              </b>
              <p>{advice.reason}</p>
              <small>
                {t.inspected_at
                  ? dateTime(t.inspected_at, me.timezone) +
                    " · " +
                    (t.inspected_position ?? "sem posição")
                  : "Sem data de aferição"}{" "}
                · Triagem por leitura manual
              </small>
              {can(me.role, "inspect") && (
                <a className="sigAction" href={"#/pneus/" + t.id + "/aferir"}>
                  Iniciar aferição →
                </a>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <a className="button primary" href={"#/pneus/" + t.id}>
              Abrir pneu
            </a>
            {move && (
              <button onClick={move}>
                <ArrowLeftRight size={16} />
                Rodízio
              </button>
            )}
          </div>
          <div className="readReserve">
            <Reading key={t.id} t={t} />
          </div>
        </>
      ) : (
        <p>Posição livre, sem pneu montado.</p>
      )}
    </div>
  );
}
const Wheel = memo(function Wheel({
  p,
  i,
  positions,
  s,
  dual,
  pinned,
  on,
  mode,
  zoom,
  board,
  reset,
  choose,
  tip,
}: {
  p: Slot;
  i: number;
  positions: Slot[];
  s: { x: number; y: number };
  dual: boolean;
  pinned: boolean;
  on: boolean;
  mode: string;
  zoom: number;
  board: RefObject<HTMLDivElement | null>;
  reset: () => void;
  choose: (p: Slot) => void;
  tip: (p?: Slot) => void;
}) {
  const x = s.x + TW / 2,
    y = s.y + TH / 2,
    left = x < CX,
    inner = p.code.endsWith("I"),
    X = left ? 110 : 490,
    Y = y + (p.axle && dual ? (inner ? 26 : -26) : 0);
  const text = metric(p.tire, mode);
  return (
    <g
      className={
        "tireGroup " +
        state(p.tire) +
        (on ? " on" : "") +
        (pinned ? " pinned" : "")
      }
      key={p.code}
      onClick={() => choose(p)}
      onPointerEnter={() => tip(p)}
      onPointerLeave={() => tip(undefined)}
    >
      <g
        className="slot"
        role="button"
        tabIndex={0}
        onFocus={(e) => {
          // Não deixe o foco do teclado fora do recorte ampliado.
          if (
            zoom <= 1 ||
            !board.current ||
            !e.currentTarget.matches(":focus-visible")
          )
            return;
          const frame = board.current.getBoundingClientRect();
          const tire = e.currentTarget.getBoundingClientRect();
          if (
            tire.left < frame.left ||
            tire.right > frame.right ||
            tire.top < frame.top ||
            tire.bottom > frame.bottom
          )
            reset();
        }}
        aria-pressed={on}
        aria-label={`Posição ${p.code}, ${pinned ? "referência, " : ""} ${p.tire?.fire_number ?? "livre"}, ${text}`}
        onKeyDown={(e) => {
          if (["Enter", " "].includes(e.key)) {
            e.preventDefault();
            choose(p);
          }
          if (e.key.startsWith("Arrow")) {
            e.preventDefault();
            const dir = ["ArrowRight", "ArrowDown"].includes(e.key) ? 1 : -1;
            const j = (i + dir + positions.length) % positions.length;
            board.current?.querySelectorAll<SVGGElement>(".slot")[j].focus();
            choose(positions[j]);
          }
        }}
      >
        <title>
          {p.code} ·{" "}
          {p.tire
            ? p.tire.fire_number + " · " + mm(p.tire.min_groove)
            : "Livre"}
        </title>
        <g transform={`translate(${s.x} ${s.y})`}>
          <rect
            className="halo"
            x={-4}
            y={-4}
            width={TW + 8}
            height={TH + 8}
            rx={10}
          />
          <g
            className="rubber"
            opacity={p.tire ? 1 : 0.2}
            dangerouslySetInnerHTML={{ __html: tread }}
          />
          <path d={`M7 1H${TW - 7}`} stroke="var(--tone)" strokeWidth={3} />
          <rect
            width={TW}
            height={TH}
            rx={7}
            fill="transparent"
            stroke="var(--tone)"
            strokeDasharray={p.tire ? undefined : "4 3"}
          />
        </g>
      </g>
      <path
        pointerEvents="none"
        d={`M${x + (left ? -18 : 18)} ${Y} H${X}`}
        stroke="var(--tone)"
        opacity={inner ? 0.6 : 1}
        strokeWidth="1.2"
        fill="none"
      />
      <g
        className="leader"
        transform={`translate(${left ? X - 49 : X + 49} ${Y})`}
      >
        <rect x={-50} y={-22} rx={4} width={100} height={44} />
        <circle cx={-36} cy={-8} r={4} fill="var(--tone)" />
        <text x={-25} y={-4}>
          {p.code}
          {pinned ? " · Ref." : !p.axle ? " · Reserva" : ""}
        </text>
        <text
          className="readingValue"
          key={mode}

          x={-40}
          y={14}
          fontSize={text.length > 11 ? 11 : 13}
        >
          {text}
        </text>
      </g>
    </g>
  );
});
const Chassis = memo(function Chassis({ drawing }: { drawing: string }) {
  return (
    <>
      <defs dangerouslySetInnerHTML={{ __html: paints }} />
      <g className="frame" dangerouslySetInnerHTML={{ __html: drawing }} />
    </>
  );
});
function AxleScan({
  positions,
  current,
  choose,
  mode,
}: {
  positions: Slot[];
  current: Slot;
  choose: (s: Slot) => void;
  mode: string;
}) {
  const rows = positions.filter((s) => s.axle === current.axle);
  const peer = rows
    .flatMap((slot) => {
      const delta = contrast(current, slot);
      return delta == null ? [] : [{ slot, delta }];
    })
    .sort((a, b) => b.delta - a.delta)[0];
  const max = Math.max(...rows.map((r) => r.tire?.min_groove ?? 0), 16);
  return (
    <section className="scan" aria-label="Diagnóstico por eixo">
      <div>
        <b>{current.axle ? "Eixo " + current.axle : "Reserva"}</b>
        <small>
          {mode} · {rows.length} posições
        </small>
      </div>
      {rows.map((s) => (
        <button
          key={s.code}
          aria-pressed={s === current}
          onClick={() => choose(s)}
        >
          <b>{s.code}</b>
          <span>{s.tire?.fire_number ?? "Livre"}</span>
          <strong>{metric(s.tire, mode)}</strong>
          {mode === "Sulcos" && s.tire?.min_groove != null && (
            <i
              className={state(s.tire)}
              style={{ width: (100 * s.tire.min_groove) / max + "%" }}
            />
          )}
        </button>
      ))}
      {peer && (
        <p>
          {current.code} ↔ {peer.slot.code} · diferença máxima de sulco mínimo{" "}
          <b>{mm(peer.delta)}</b>.{" "}
          {peer.delta >= 20 ? "Confira as leituras e a montagem." : ""}
        </p>
      )}
      {!peer && (
        <p>
          Sem outro pneu com leitura comparável nesta posição de referência.
        </p>
      )}
    </section>
  );
}
export function TruckMap({
  data,
  focus,
  peer,
}: {
  data: VehicleMap;
  focus?: string;
  peer?: string;
}) {
  const { vehicle: v, positions } = data,
    { me, online } = useWork();
  const layout = v.axle_layout,
    spec = axleLayouts[layout],
    { spots, height, ys } = useMemo(
      () => arrange(layout, positions),
      [layout, positions],
    ),
    drawing = useMemo(() => chassis(layout), [layout]);
  const initial = focus
    ? positions.find((p) => p.tire?.id === focus)
    : undefined;
  const second = peer ? positions.find((p) => p.tire?.id === peer) : undefined;
  const pair = initial && second && contrast(initial, second) !== null;
  const [savedMode, setMode] = useRouteFilter(
      "layer-" + v.id,
      pair ? "Sulcos" : modes[0],
    ),
    [code, pick] = useRouteFilter(
      "position-" + v.id,
      (pair ? second : initial)?.code ??
        positions.find((p) => p.tire?.level === "critico")?.code ??
        positions[0].code,
    );
  const [expanded, expand] = useState(false),
    [zoom, scale] = useState(1),
    [pan, offset] = useState({ x: 0, y: 0 }),
    [hover, tip] = useState<Slot>(),
    [origin, start] = useState<string>(),
    [pinned, rememberPair] = useRouteFilter(
      "pair-" + v.id,
      pair ? initial?.tire?.id : "",
    );
  const anchor = pinned || undefined;
  const pin = useCallback(
    (id?: string) => rememberPair(id ?? ""),
    [rememberPair],
  );
  const reference = anchor
    ? positions.find((p) => p.tire?.id === anchor)
    : undefined;
  const board = useRef<HTMLDivElement>(null),
    drag = useRef<{ x: number; y: number } | undefined>(undefined),
    reduce = useReducedMotion();
  const selected = positions.find((p) => p.code === code) ?? positions[0],
    from = positions.find((p) => p.code === origin);
  const active = from?.tire,
    target = selected.tire;
  const canMove = can(me.role, "tire_move");
  const reset = useCallback(() => {
    scale(1);
    offset({ x: 0, y: 0 });
  }, []);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        pin(undefined);
        expand(false);
        start(undefined);
        reset();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [reset, pin]);
  const choose = useCallback(
    (p: Slot) => {
      pick(p.code);
      tip(undefined);
    },
    [pick],
  );
  const critical = positions.filter((p) => p.tire?.level === "critico");
  const allowed = modes.filter(
    (m) =>
      m !== "CPK" ||
      (can(me.role, "fleet_cost_view") &&
        online &&
        positions.some((p) => p.tire?.cpk !== undefined)),
  );
  const mode = allowed.includes(savedMode) ? savedMode : modes[0];
  const changeZoom = (n: number) => {
    if (n <= 1) return reset();
    const next = Math.min(3, n);
    // Reduz o deslocamento na mesma proporção da margem disponível.
    if (next < zoom) {
      const ratio = (next - 1) / (zoom - 1);
      offset(({ x, y }) => ({ x: x * ratio, y: y * ratio }));
    }
    scale(next);
  };
  const occupant = (t: Tire) => ({
    id: t.id,
    baseVersion: t.version,
    position: t.position,
  });
  const a = from && spots.get(from.code)!,
    b = spots.get(selected.code)!;
  const point = (k: string) => {
    const s = spots.get(k)!;
    return [s.x + TW / 2, s.y + TH / 2];
  };
  return (
    <div
      className={"instrument " + (expanded ? "expanded" : "")}
      data-skin="alloy"
      data-layer={mode}
    >
      {expanded && (
        <div className="layerRail">
          <div>
            <small>ESTAÇÃO DE DIAGNÓSTICO</small>
            <b>{v.plate}</b>
            <span>{spec.label}</span>
          </div>
          <div role="group" aria-label="Camadas de análise">
            {allowed.map((m, i) => (
              <button
                key={m}
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                {m}
              </button>
            ))}
          </div>
          {critical.length > 0 && !origin && (
            <button
              className="criticalJump"
              onClick={() => {
                reset();
                choose(
                  critical[(critical.indexOf(selected) + 1) % critical.length],
                );
              }}
            >
              Localizar crítico · {critical.length}
            </button>
          )}
        </div>
      )}
      <div className="panel mapPlot">
        <div className="plotHead">
          <h2>
            <ScanLine size={18} /> {expanded ? mode : "Mapa de eixos"}
          </h2>
          <select
            aria-label="Modo de diagnóstico"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {allowed.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <button
            className="icon"
            aria-label={expanded ? "Recolher mapa" : "Expandir mapa"}
            onClick={() => {
              expand(!expanded);
              reset();
            }}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
        <div
          ref={board}
          className="chartWell"
          style={{
            touchAction: zoom > 1 ? "none" : "pan-y",
            cursor: zoom > 1 ? "grab" : "default",
          }}
          onPointerDown={(e) => {
            if (zoom <= 1 || (e.target as Element).closest(".slot,button"))
              return;
            drag.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const dx = (e.currentTarget.clientWidth * (zoom - 1)) / 2,
              dy = (e.currentTarget.clientHeight * (zoom - 1)) / 2;
            offset({
              x: Math.min(dx, Math.max(-dx, e.clientX - drag.current.x)),
              y: Math.min(dy, Math.max(-dy, e.clientY - drag.current.y)),
            });
          }}
          onLostPointerCapture={() => (drag.current = undefined)}
          onPointerUp={() => (drag.current = undefined)}
        >
          <div className="north">
            <ArrowUp size={15} /> Frente
          </div>
          <motion.svg
            key={layout}
            className="blueprint"
            viewBox={`0 0 ${WIDTH} ${height}`}
            role="group"
            aria-label={spec.label + " em vista superior"}
            animate={{ x: pan.x, y: pan.y, scale: zoom, opacity: 1 }}
            initial={reduce ? false : { opacity: 0 }}
            transition={{ duration: reduce || drag.current ? 0 : 0.2 }}
          >
            <Chassis drawing={drawing} />
            {ys.map((y, i) => (
              <g
                key={i}
                className="axleId"
                transform={`translate(300 ${y + 37})`}
              >
                <rect x={-33} y={-9} width={66} height={17} rx={4} />
                <text textAnchor="middle" y={3}>
                  {i + 1} ·{" "}
                  {
                    { direcional: "Dir.", tracao: "Tração", livre: "Livre" }[
                      spec.axles[i].kind
                    ]
                  }
                </text>
              </g>
            ))}
            {positions.map((p, i) => (
              <Wheel
                key={p.code}
                p={p}
                i={i}
                positions={positions}
                s={spots.get(p.code)!}
                dual={!!p.axle && spec.axles[p.axle - 1].dual}
                pinned={reference === p}
                on={p === selected || origin === p.code || reference === p}
                mode={mode}
                zoom={zoom}
                board={board}
                reset={reset}
                choose={choose}
                tip={tip}
              />
            ))}
            {a && from && from !== selected && (
              <g pointerEvents="none">
                <defs>
                  <marker
                    id="moveHead"
                    orient="auto"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                  >
                    <path d="M0 0L8 4L0 8Z" fill="var(--primary)" />
                  </marker>
                </defs>
                <path
                  d={`M${point(from.code).join(" ")} Q300 ${Math.min(a.y, b.y) - 55} ${point(code).join(" ")}`}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth={2.6}
                  strokeDasharray="7 5"
                  markerEnd="url(#moveHead)"
                  className="routeLine"
                />
                {target && (
                  <path
                    d={`M${point(code).join(" ")} Q300 ${Math.max(a.y, b.y) + 110} ${point(from.code).join(" ")}`}
                    stroke="var(--primary)"
                    opacity=".75"
                    fill="none"
                    strokeWidth="2"
                    strokeDasharray="5 5"
                    markerEnd="url(#moveHead)"
                    className="routeLine"
                  />
                )}
                {!reduce && (
                  <g key={from.code + code}>
                    {[false, ...(target ? [true] : [])].map((reverse) => (
                      <g key={String(reverse)}>
                        <animateMotion
                          dur="0.85s"
                          repeatCount="2"
                          path={`M${point(reverse ? code : from.code).join(" ")} Q300 ${reverse ? Math.max(a.y, b.y) + 110 : Math.min(a.y, b.y) - 55} ${point(reverse ? from.code : code).join(" ")}`}
                        />
                        <circle
                          r={6}
                          fill="var(--primary)"
                          stroke="white"
                          strokeWidth={1.6}
                        >
                          <animate
                            attributeName="opacity"
                            dur=".85s"
                            values="0;1;1;0"
                            repeatCount="2"
                            fill="freeze"
                          />
                        </circle>
                      </g>
                    ))}
                  </g>
                )}
                <circle
                  cx={b.x + 18}
                  cy={b.y + 45}
                  r={8}
                  fill="var(--primary)"
                  stroke="white"
                  strokeWidth={2}
                />
              </g>
            )}
          </motion.svg>
          <div className="zoomRack">
            {[
              [Minus, "Reduzir", () => changeZoom(zoom - 0.25)],
              [Plus, "Ampliar", () => changeZoom(zoom + 0.25)],
              [Crosshair, "Centralizar", reset],
            ].map(([I, l, fn]: any) => (
              <button
                key={l}
                title={l}
                aria-label={l}
                className="icon"
                onClick={fn}
              >
                <I size={16} />
              </button>
            ))}
            <small>{Math.round(zoom * 100)}%</small>
          </div>
          {hover?.tire && (
            <div className="probe">
              {hover.tire.fire_number} · {mm(hover.tire.min_groove)} ·{" "}
              {metric(hover.tire, "Pressão")}
            </div>
          )}
        </div>
        <div className="layerRead" aria-live="polite">
          <b>{v.plate}</b> <span key={mode}>{layers[mode]}</span>
        </div>
        <div className="pickSummary">
          <select
            aria-label={
              origin
                ? "Escolher posição de destino"
                : "Escolher posição do pneu"
            }
            value={code}
            onChange={(e) => {
              const p = positions.find((p) => p.code === e.target.value);
              if (p) choose(p);
            }}
          >
            {positions.map((p) => (
              <option key={p.code} value={p.code}>
                {p.code} · {p.tire?.fire_number ?? "Livre"}
              </option>
            ))}
          </select>{" "}
          {origin
            ? "Destino do rodízio"
            : reference
              ? "Ref. " + reference.code
              : metric(target, "Sulcos")}{" "}
          <button
            onClick={() =>
              document
                .getElementById("slotDetail")
                ?.scrollIntoView({ block: "start" })
            }
          >
            Detalhes ↓
          </button>
        </div>
        <div className="axleTrack" role="group" aria-label="Localizar no eixo">
          {Array.from(new Set(positions.map((p) => p.axle))).map((axle) => (
            <div key={axle}>
              <small>{axle ? "Eixo " + axle : "Reserva"}</small>
              <div>
                {positions
                  .filter((p) => p.axle === axle)
                  .map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      aria-pressed={p === selected}
                      data-state={state(p.tire)}
                      title={p.code + " · " + metric(p.tire, mode)}
                      aria-label={
                        "Localizar " + p.code + " · " + metric(p.tire, mode)
                      }
                      onClick={() => {
                        reset();
                        choose(p);
                      }}
                    >
                      {p.code}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
        <div className="sigLegend">
          {mode === "Variação"
            ? "Maior menos menor sulco da mesma leitura. A partir de 2 mm, confira a medição."
            : mode === "Inspeção"
              ? "Triagem pelo sulco da vida atual. Sem sinal não equivale a liberação."
              : "Cores por sulco mínimo · crítico abaixo de 1,6 mm"}
        </div>
        <div className="keyRow">
          {Object.entries(labels).map(([key, l]) => (
            <span key={key} className={key}>
              <i />
              {l} {positions.filter((p) => state(p.tire) === key).length}
            </span>
          ))}
        </div>
      </div>
      <div className="desk">
        {focus && (!initial || (peer && !pair)) && (
          <p role="status">
            A composição ou as leituras mudaram. Selecione as posições atuais
            para comparar.
          </p>
        )}
        <section className="panel" id="slotDetail" aria-live="polite">
          <div className="sigFlex">
            <h2>{reference ? "Comparação" : "Pneu selecionado"}</h2>
            {!active && !reference && target && (
              <button
                onClick={() => {
                  pin(target.id);
                  const item =
                    board.current?.querySelectorAll<SVGGElement>(".slot")[
                      positions.indexOf(selected)
                    ];
                  item?.focus({ preventScroll: true });
                  board.current?.scrollIntoView({
                    block: "nearest",
                    behavior: reduce ? "instant" : "smooth",
                  });
                }}
              >
                Comparar
              </button>
            )}
          </div>
          {active && from ? (
            <>
              <div className="flex justify-between items-center">
                <b>Rodízio · {origin}</b>
                <button
                  onClick={() => {
                    start(undefined);
                    pick(from.code);
                  }}
                >
                  <RotateCcw size={15} /> Cancelar
                </button>
              </div>
              <p>
                {selected === from
                  ? active.fire_number + " · Selecione o destino no mapa."
                  : "Prévia da movimentação · confira as posições antes de confirmar."}
              </p>
              {selected !== from && (
                <Action
                  label="Confirmar rodízio"
                  build={(f) => {
                    const odometerKm = Number(f.get("km"));
                    return target
                      ? {
                          path: "frota/vehicles/" + v.id + "/tire-swaps",
                          body: {
                            first: occupant(active),
                            second: occupant(target),
                            odometerKm,
                          },
                        }
                      : {
                          path: "frota/tires/" + active.id + "/movements",
                          body: {
                            type: "rodizio",
                            vehicle: v.id,
                            baseVersion: active.version,
                            position: code,
                            odometerKm,
                          },
                        };
                  }}
                >
                  <div className="preview" key={code}>
                    <div className="swapRoute" aria-hidden="true">
                      <b>{origin}</b>
                      <span>{target ? "⇄" : "→"}</span>
                      <b>{code}</b>
                    </div>
                    {active.fire_number} · {origin} → {code}
                    <br />
                    {target
                      ? target.fire_number + " · " + code + " → " + origin
                      : "Destino livre"}
                    <p>
                      {!selected.axle && !from.axle
                        ? "Os dois estepes continuam sem acumular km."
                        : selected.axle === 0
                          ? "Na reserva, o pneu deixa de acumular km."
                          : from.axle === 0
                            ? "Ao sair da reserva, o pneu passa a acumular km."
                            : "O hodômetro fecha os trechos anteriores e inicia os novos."}{" "}
                      Nada será gravado até confirmar.
                    </p>
                  </div>
                  <Km
                    initial={v.odometer_km ?? undefined}
                    label="Hodômetro do rodízio (km)"
                  />
                </Action>
              )}
            </>
          ) : reference ? (
            <>
              {positions.some((p) => contrast(reference, p) != null) && (
                <div
                  className="peerPick"
                  role="group"
                  aria-label="Pneus comparáveis no eixo"
                >
                  <small>Mesmo eixo, medida e vida</small>
                  {positions
                    .filter((p) => contrast(reference, p) != null)
                    .map((p) => (
                      <button
                        key={p.code}
                        aria-pressed={p === selected}
                        onClick={() => {
                          reset();
                          choose(p);
                        }}
                      >
                        {p.code} · {mm(p.tire!.min_groove)}
                      </button>
                    ))}
                </div>
              )}
              <Compare
                a={reference}
                b={selected}
                close={() => pin(undefined)}
              />
            </>
          ) : (
            <Diagnostic
              p={selected}
              move={
                canMove && online && target
                  ? () => start(selected.code)
                  : undefined
              }
            />
          )}
        </section>
        {expanded && !active && !reference && (
          <AxleScan
            positions={positions}
            current={selected}
            mode={mode}
            choose={(p) => {
              reset();
              choose(p);
            }}
          />
        )}
        <section className="panel">
          <h2>Hodômetro · {distance(v.odometer_km)}</h2>
          {canMove && (
            <Action
              reading
              label="Registrar KM"
              build={(d) => ({
                path: "frota/readings",
                body: { target: v.id, kind: "km", km: Number(d.get("km")) },
              })}
            >
              <Km label="Nova leitura (km)" />
            </Action>
          )}
        </section>
      </div>
    </div>
  );
}

function Unit({ unit }: { unit: VehicleMap }) {
  const layout = unit.vehicle.axle_layout,
    { height, spots } = arrange(layout, unit.positions);
  const tires = unit.positions
    .map((p) => {
      const xy = spots.get(p.code)!;
      return `<g transform="translate(${xy.x} ${xy.y})" opacity="${p.tire ? 1 : 0.17}">${tread}</g>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}"><defs>${paints}</defs>${chassis(layout)}${tires}</svg>`;
  return (
    <a className="pairUnit" href={"#/painel/" + unit.vehicle.id}>
      <img
        width="220"
        height={(height * 220) / WIDTH}
        src={"data:image/svg+xml," + encodeURIComponent(svg)}
        alt={axleLayouts[layout].label}
      />
      <b>{unit.vehicle.plate}</b>
      <small>{unit.positions.filter((p) => p.tire).length} montados</small>
    </a>
  );
}
function Pair({ current, id }: { current: VehicleMap; id: string }) {
  const { data, error } = useRead<VehicleMap>("frota/vehicles/" + id);
  if (!data) return <p role="status">{error ?? "Consultando conjunto…"}</p>;
  return (
    <div className="pair">
      {(current.vehicle.axle_layout.startsWith("carreta")
        ? [data, current]
        : [current, data]
      ).map((d) => (
        <Unit key={d.vehicle.id} unit={d} />
      ))}
    </div>
  );
}
export function Composition({ data }: { data: VehicleMap }) {
  const { data: vehicles } = useRead<{ rows: VehicleMap["vehicle"][] }>(
    "frota/vehicles",
  );
  const [id, set] = useState("");
  const type = axleLayouts[data.vehicle.axle_layout].vehicle;
  if (type === "truck") return null;
  const others = vehicles?.rows.filter(
    (v) =>
      v.active &&
      axleLayouts[v.axle_layout].vehicle ===
        (type === "cavalo" ? "carreta" : "cavalo"),
  );
  if (!others?.length) return null;
  return (
    <details className="panel composition">
      <summary>Visualizar composição</summary>
      <label>
        Simular conjunto sem alterar vínculos
        <select value={id} onChange={(e) => set(e.target.value)}>
          <option value="">Escolha a outra placa</option>
          {others.map((v) => (
            <option key={v.id} value={v.id}>
              {v.plate} · {axleLayouts[v.axle_layout].label}
            </option>
          ))}
        </select>
      </label>
      {id && <Pair current={data} id={id} />}
    </details>
  );
}
