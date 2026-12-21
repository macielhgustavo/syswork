"use client";
import { TreadSection } from "./fleet-truck";
import { Journey } from "./signature-panels";
import { TireLabel } from "./tire-label";
import { useState } from "react";
import { brl, can } from "../../../packages/domain";
import {
  formatCpk,
  movementTypes,
  nextStatus,
  tireStatuses,
  type MovementType,
} from "../../../packages/domain/frota";
import { Busy, Empty } from "../../../packages/ui";
import { useRead, useWork } from "../lib/context";
import { api, message } from "../lib/model";
import {
  Action,
  Amount,
  cents,
  Cpk,
  dateTime,
  distance,
  eventName,
  Km,
  value,
  type Catalog,
  type Tire,
  type Vehicle,
  type Rows,
  type VehicleMap,
} from "./fleet-shared";

export type Detail = {
  nextMovement?: string | null;
  nextInspection?: string | null;
  cpkHistory?: Array<{
    id:string; at:string; actor:string; life:number;
    kind:"leitura"|"aprovacao"|"estorno"|"compensacao"|"correcao_km";
    before:number|null; after:number|null;
    cost_before:number; cost_after:number; km_before:number; km_after:number;
    reason:string|null; review:string|null;
  }>;
  endpoints?: Array<{
    id: string;
    life: number;
    boundary: "first" | "last";
    at: string;
    observed_at: string | null;
    groove_ext: number;
    groove_center: number;
    groove_int: number;
    pressure_psi: number;
  }>;
  tire: Tire;
  lives: {
    life: number;
    km: number;
    costCents?: number;
    cpk?: number | null;
    legacy?: number;
    unverified?: boolean;
    reconciled?: boolean;
  }[];
  movements: {
    id: string;
    at: string;
    life: number;
    type: MovementType | "cadastro";
    from_position: string | null;
    to_position: string | null;
    plate: string | null;
    odometer_km: number | null;
    km_run: number | null;
    actor: string;
    reason: string;
    cost_cents?: number;
    cost_state?: string;
    reversals?: {
      id: string;
      decision: string;
      note: string;
      reviewer: string;
      decided_at: string;
      reason: string;
      actor: string;
      at: string;
    }[];
  }[];
  inspections: {
    id: string;
    life: number;
    at: string;
    observed_at: string | null;
    position: string | null;
    groove_ext: number;
    groove_center: number;
    groove_int: number;
    pressure_psi: number;
    actor: string;
    odometer_km: number | null;
  }[];
};
export default function TireDetail({
  id,
  inspect,
}: {
  id: string;
  inspect?: boolean;
}) {
  const { data, error } = useRead<Detail>("frota/tires/" + id);
  if (!data) return error ? <Empty>{error}</Empty> : <Busy />;
  return <TireProfile key={id+":"+data.tire.version} data={data} inspect={inspect} />;
}

function useHistory<T>(id: string, kind: "movements"|"inspections", initial: T[], cursor?: string|null) {
  const { me, online } = useWork();
  const [rows, setRows] = useState(initial);
  const [next, setNext] = useState(cursor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    if (!next || busy || !online) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{rows:T[];next:string|null}>(
        `frota/tires/${id}/history?kind=${kind}&before=${next}`, "GET", undefined, me.member,
      );
      setRows(previous=>previous.concat(result.rows));
      setNext(result.next);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return {rows, next, footer: next && <>
    <button type="button" disabled={busy || !online} onClick={load}>
      {busy ? "Carregando…" : kind==="movements" ? "Carregar movimentações anteriores" : "Carregar aferições anteriores"}
    </button>
    {!online && <p>Conecte-se para consultar os registros anteriores.</p>}
    {error && <p role="alert">{error}</p>}
  </>};
}

function TireProfile({ data, inspect }: { data: Detail; inspect?: boolean }) {
  const { me, online, reload } = useWork();
  const [operation, choose] = useState<MovementType | "afericao" | "">(
    inspect && can(me.role, "inspect") && data.tire.status !== "descartado"
      ? "afericao"
      : "",
  );
  const { tire: t, lives } = data;
  const moves = useHistory(t.id,"movements",data.movements,data.nextMovement);
  const readings = useHistory(t.id,"inspections",data.inspections,data.nextInspection);
  const movements = moves.rows, inspections = readings.rows;
  const financial = can(me.role, "fleet_cost_view") && t.cost !== undefined;
  const run = lives.reduce((total, l) => total + l.km, 0);
  const types = (Object.keys(movementTypes) as MovementType[]).filter(
    (type) => {
      try {
        nextStatus(t.status, type);
        return true;
      } catch {
        return false;
      }
    },
  );
  return (
    <>
      <a className="back" href="#/pneus">
        ← Pneus
      </a>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i />
            {tireStatuses[t.status]} · Vida {t.life}
          </div>
          <h1>{t.fire_number}</h1>
          <p>
            {t.brand} {t.model} · {t.size}{" "}
            {t.vehicle && (
              <a href={"#/painel/" + t.vehicle + "/" + t.id}>
                {t.plate} · {t.position}
              </a>
            )}
          </p>
        </div>
        <TireLabel id={t.id} fire={t.fire_number} />
        <button
          disabled={!online}
          onClick={() => {
            choose("");
            void reload().catch(() => location.reload());
          }}
        >
          Atualizar mapa
        </button>
      </div>
      <div className="passport">
        <div className={"sectionCut " + (t.level ?? "none")}>
          <TreadSection data={data} t={t} />
        </div>
        <section className="assetLine" aria-label="Condição e uso">
          <div>
            <small>Sulco mínimo</small>
            <strong>
              {t.min_groove == null
                ? "—"
                : (t.min_groove / 10).toFixed(1).replace(".", ",") + " mm"}
            </strong>
          </div>
          <div>
            <small>Pressão</small>
            <strong>
              {t.pressure_psi == null ? "—" : t.pressure_psi + " psi"}
            </strong>
          </div>
          <div>
            <small>Rodagem {t.km_incomplete ? "parcial" : "acumulada"}</small>
            <strong>{distance(t.km)}</strong>
          </div>
          {financial && (
            <div>
              <small>Investimento aprovado</small>
              <strong>{t.cost ? brl(t.cost) : "Sem custo aprovado"}</strong>
            </div>
          )}
        </section>
      </div>
      <div className="odEvidence" aria-label="Qualidade dos registros">
        <strong>
          {t.min_groove == null
            ? "Sem aferição nesta vida"
            : !t.inspected_at
              ? "Data ausente"
              : t.vehicle &&
                  (t.inspected_vehicle !== t.vehicle ||
                    t.inspected_position !== t.position)
                ? "Leitura de outra montagem"
                : "Última aferição"}
        </strong>
        {t.inspected_at && (
          <span>
            {dateTime(t.inspected_at, me.timezone)} ·{" "}
            {t.inspected_position ?? "Sem posição"}
          </span>
        )}
        {t.km_incomplete && <span>Quilometragem parcial</span>}
        {financial && (
          <a href={"#/custos/" + t.id}>
            {t.unverified
              ? "Revisar origem dos custos"
              : !t.cost
                ? "Conferir lançamentos"
                : "Ver base financeira"}{" "}
            ↗
          </a>
        )}
      </div>
      <div className="fleetSplit assetWork">
        <section className="panel formPanel">
          <h2>Carcaça</h2>
          {run > 0 && (
            <div
              className="runShare"
              role="img"
              aria-label="Participação de cada vida na rodagem registrada"
            >
              {lives
                .filter((l) => l.km > 0)
                .map((l) => (
                  <i
                    key={l.life}
                    style={{ flex: l.km }}
                    title={"Vida " + l.life + " · " + distance(l.km)}
                  />
                ))}
            </div>
          )}
          {t.km_incomplete && <p>KM incompleto</p>}
          {t.min_groove == null && <p>Sem aferição nesta vida</p>}
          {financial && (
            <>
              <b>
                Aprovado · {brl(t.cost!)} · <Cpk tire={t} />
              </b>
              <a href={"#/custos/" + t.id}>Consultar decisões</a>
            </>
          )}
          {lives.map((l) => (
            <div className="fleetLine" key={l.life}>
              <b>
                Vida {l.life} · {distance(l.km)}
                {run > 0 && lives.length > 1 && (
                  <small>
                    {" "}
                    · {Math.round((100 * l.km) / run)}% da rodagem registrada
                  </small>
                )}
              </b>
              {financial && (
                <p>
                  {brl(l.costCents!)} ·{" "}
                  {l.unverified
                    ? "Histórico sem comprovação · " + brl(l.legacy ?? 0)
                    : l.costCents === 0
                      ? "Sem custo aprovado"
                      : formatCpk(l.cpk ?? null)}
                </p>
              )}
            </div>
          ))}
        </section>
        {can(me.role, "tire_move") && t.status !== "descartado" && (
          <section className="panel formPanel">
            <h2>Operação</h2>
            <div className="actions">
              {types.map((type) => (
                <button
                  key={type}
                  disabled={!online}
                  aria-pressed={operation === type}
                  onClick={() => choose(type)}
                >
                  {movementTypes[type]}
                </button>
              ))}
              <button
                aria-pressed={operation === "afericao"}
                onClick={() => choose("afericao")}
              >
                Aferir
              </button>
            </div>
            {operation === "afericao" ? (
              <Inspection tire={t} />
            ) : operation && types.includes(operation) && online ? (
              <Movement key={operation + t.version} tire={t} type={operation} />
            ) : (
              <p>
                {online
                  ? "Selecione a operação para preencher os dados."
                  : "Movimentações exigem conexão."}
              </p>
            )}
          </section>
        )}
      </div>
      <Journey data={{...data,movements,inspections,nextMovement:moves.next,nextInspection:readings.next}} financial={financial} />
      {financial && data.cpkHistory && (
        <details className="panel formPanel">
          <summary>Histórico de CPK por vida · {data.cpkHistory.length} registros</summary>
          <p>Desde a implantação do histórico. Sem rodagem, o CPK ainda não é calculado.</p>
          {data.cpkHistory.map(h=><article key={h.id} className="fleetLine">
            <b>Vida {h.life} · {({leitura:"Leitura",aprovacao:"Aprovação",estorno:"Estorno",compensacao:"Compensação",correcao_km:"Correção de km"})[h.kind]}</b>
            <p>CPK {formatCpk(h.before)} → {formatCpk(h.after)}</p>
            <p>{brl(h.cost_before)} → {brl(h.cost_after)} · {distance(h.km_before)} → {distance(h.km_after)}</p>
            <small>{dateTime(h.at,me.timezone)} · {h.actor}</small>
            {h.reason && <p>{h.reason}{h.review && ` · Conferência: ${h.review}`}</p>}
          </article>)}
        </details>
      )}
      <div className="fleetSplit">
        <section className="panel formPanel">
          <h2>Histórico de movimentações</h2>
          {movements.map((m) => (
            <article key={m.id} className="fleetLine">
              <b>
                {m.type === "cadastro" ? "Cadastro" : eventName(m.type)} · Vida{" "}
                {m.life}
              </b>
              {m.plate && (
                <p>
                  {m.plate} · {m.from_position ?? "Estoque"} →{" "}
                  {m.to_position ?? "Estoque"}
                </p>
              )}
              <p>
                {m.odometer_km !== null && distance(m.odometer_km)}{" "}
                {m.km_run !== null && " · Percurso " + distance(m.km_run)}
              </p>
              {financial && m.cost_state && (
                <p>
                  {brl(m.cost_cents!)} ·{" "}
                  {m.cost_state === "sem_evidencia"
                    ? "Sem comprovação"
                    : m.cost_state}
                </p>
              )}
              {financial &&
                m.reversals?.map((r) => (
                  <p key={r.id}>
                    Estorno: {r.reason} · {r.actor} ·{" "}
                    {dateTime(r.at, me.timezone)} · Decisão anterior:{" "}
                    {r.decision} por {r.reviewer} em{" "}
                    {dateTime(r.decided_at, me.timezone)} · {r.note}
                  </p>
                ))}
              {m.reason && <p>{m.reason}</p>}
              <small>
                {dateTime(m.at, me.timezone)} · {m.actor}
              </small>
            </article>
          ))}
          {moves.footer}
        </section>
        <section className="panel formPanel">
          <h2>Aferições</h2>
          {!inspections.length && <p>Nenhuma aferição registrada.</p>}
          {inspections.map((i) => (
            <article className="fleetLine" key={i.id}>
              <b>
                Vida {i.life} · {i.position ?? "Fora do veículo"} ·{" "}
                {i.pressure_psi} psi
              </b>
              <p>
                {[i.groove_ext, i.groove_center, i.groove_int]
                  .map((g) => g / 10)
                  .join(" / ")}{" "}
                mm {i.odometer_km !== null && " · " + distance(i.odometer_km)}
              </p>
              <small>
                {dateTime(i.observed_at ?? i.at, me.timezone)} · {i.actor}
              </small>
            </article>
          ))}
          {readings.footer}
        </section>
      </div>
    </>
  );
}

function Inspection({ tire: t }: { tire: Tire }) {
  return (
    <Action
      reading
      label="Salvar aferição"
      build={(d) => ({
        path: "frota/readings",
        body: {
          target: t.id,
          kind: "afericao",
          baseVersion: t.version,
          grooveExt: Math.round(Number(d.get("ext")) * 10),
          grooveCenter: Math.round(Number(d.get("center")) * 10),
          grooveInt: Math.round(Number(d.get("int")) * 10),
          pressurePsi: Number(d.get("psi")),
          ...(value(d, "km") ? { odometerKm: Number(d.get("km")) } : {}),
        },
      })}
    >
      <div className="fields">
        {Object.entries({
          ext: "Externo",
          center: "Central",
          int: "Interno",
        }).map(([k, name]) => (
          <label key={k}>
            {name} (mm)
            <input
              name={k}
              type="number"
              required
              step="0.1"
              min={0}
              max={30}
            />
          </label>
        ))}
        <label>
          Pressão (psi)
          <input name="psi" required type="number" min={0} max={200} />
        </label>
        {t.vehicle && <Km optional label="Hodômetro opcional (km)" />}
      </div>
    </Action>
  );
}

function Movement({ tire: t, type }: { tire: Tire; type: MovementType }) {
  if (type === "montagem") return <Mount tire={t} />;
  if (type === "rodizio" || type === "retirada")
    return <PositionForm tire={t} type={type} vehicle={t.vehicle!} />;
  return <Service type={type} tire={t} />;
}

function Service({ tire: t, type }: { tire: Tire; type: MovementType }) {
  const charge = type === "conserto" || type === "retorno_recapagem";
  const { data } = useRead<Catalog>("frota/catalog");
  return (
    <Action
      label="Confirmar operação"
      success={
        charge
          ? "Operação registrada. Valor enviado para aprovação."
          : "Operação registrada."
      }
      build={(d) => ({
        path: "frota/tires/" + t.id + "/movements",
        body: {
          baseVersion: t.version,
          type,
          reason: value(d, "note"),
          ...(charge ? { costCents: cents(d) } : {}),
          ...(value(d, "retreader")
            ? { retreader: value(d, "retreader") }
            : {}),
        },
      })}
    >
      {charge && (
        <>
          <Amount />
          <p>O gestor ou financeiro vai conferir este valor.</p>
        </>
      )}
      {type.includes("recapagem") && (
        <label>
          Recapadora
          <select name="retreader">
            <option value="">Não informada</option>
            {data?.retreaders.map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Motivo
        <input name="note" required={type === "descarte"} maxLength={500} />
      </label>
    </Action>
  );
}

function Mount({ tire }: { tire: Tire }) {
  const { data, error } = useRead<Rows<Vehicle>>("frota/vehicles");
  const [vehicle, select] = useState("");
  if (!data) return error ? <Empty>{error}</Empty> : <Busy />;
  return (
    <>
      <label>
        Veículo
        <select value={vehicle} onChange={(e) => select(e.target.value)}>
          <option value="">Selecione a placa</option>
          {data.rows
            .filter((v) => v.active)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate}
              </option>
            ))}
        </select>
      </label>
      {vehicle && (
        <PositionForm
          key={vehicle}
          tire={tire}
          vehicle={vehicle}
          type="montagem"
        />
      )}
    </>
  );
}

function PositionForm({
  tire: t,
  vehicle,
  type,
}: {
  tire: Tire;
  vehicle: string;
  type: "montagem" | "retirada" | "rodizio";
}) {
  const { data, error } = useRead<VehicleMap>("frota/vehicles/" + vehicle);
  const [position, choose] = useState("");
  if (!data) return error ? <Empty>{error}</Empty> : <Busy />;
  const options = data.positions.filter(
    (p) => p.tire?.id !== t.id && (type === "rodizio" || !p.tire),
  );
  const other = options.find((p) => p.code === position)?.tire;
  const occupant = (item: Tire) => ({
    id: item.id,
    baseVersion: item.version,
    position: item.position,
  });
  return (
    <Action
      label={other ? "Confirmar troca" : "Confirmar operação"}
      build={(d) => {
        const odometerKm = Number(d.get("km"));
        if (other)
          return {
            path: "frota/vehicles/" + vehicle + "/tire-swaps",
            body: { first: occupant(t), second: occupant(other), odometerKm },
          };
        return {
          path: "frota/tires/" + t.id + "/movements",
          body: {
            type,
            baseVersion: t.version,
            vehicle,
            odometerKm,
            position: type === "retirada" ? t.position : position,
          },
        };
      }}
    >
      {type !== "retirada" && (
        <label>
          Posição de destino
          <select
            required
            value={position}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Selecione a posição</option>
            {options.map((p) => (
              <option key={p.code} value={p.code}>
                {p.code} · {p.tire?.fire_number ?? "Livre"}
              </option>
            ))}
          </select>
        </label>
      )}
      {other && (
        <p>
          Troca simultânea de {t.fire_number} em {t.position} com{" "}
          {other.fire_number} em {position}.
        </p>
      )}
      <Km initial={data.vehicle.odometer_km} />
    </Action>
  );
}
