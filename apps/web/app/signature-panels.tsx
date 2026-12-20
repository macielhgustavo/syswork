import { useRouteFilter } from "./filters";
import { useState } from "react";
import { brl } from "../../../packages/domain";
import { formatCpk, mm } from "../../../packages/domain/frota";
import { useRead, useWork } from "../lib/context";
import { dateTime, distance, eventName } from "./fleet-shared";
import type { Detail } from "./fleet-tire";

const reasons = {
  incluido: "Incluído",
  parcial: "KM parcial",
  distancia: "Sem km positivos",
  evidencia: "Falta comprovação",
};
type Basis = {
  updated: string;
  total: number;
  matches: number;
  eligible: number;
  unpaid: number;
  pending: number;
  amount: number;
  distance: number;
  cpk: number | null;
  rows: {
    id: string;
    fire_number: string;
    brand: string;
    model: string;
    size: string;
    life: number;
    cost: number;
    km: number;
    basis: keyof typeof reasons;
  }[];
};
export function BasisPanel() {
  const [index, go] = useRouteFilter("cpkPage", "1");
  const page = Number(index);
  const setPage = (n: number) => go(String(n));
  const [group, filter] = useRouteFilter("cpkGroup", "todos");
  const { me } = useWork();
  const { data: d, error } = useRead<Basis>(
    "frota/cpk-basis?page=" + page + "&group=" + group,
  );
  if (!d)
    return <p role="status">{error || "Consultando a composição do CPK…"}</p>;
  const quality =
    !d.distance || !d.amount
      ? "Indisponível"
      : d.pending || d.eligible !== d.total || d.unpaid
        ? "Parcial"
        : "Base completa nos registros atuais";
  return (
    <section className="panel sigBasis" aria-label="Memória de cálculo">
      <div className="sigFlex">
        <h2>CPK acumulado · {quality}</h2>
        <small>
          Filial · todas as vidas até {dateTime(d.updated, me.timezone)}
        </small>
      </div>
      <p>
        <strong>
          {!d.total
            ? "Ainda não há pneus nesta filial."
            : !d.distance
              ? "Não há quilômetros elegíveis para o cálculo."
              : !d.amount
                ? "Sem custos aprovados na base elegível de " +
                  distance(d.distance) +
                  "."
                : brl(d.amount) +
                  " ÷ " +
                  distance(d.distance) +
                  " = " +
                  formatCpk(d.cpk)}
        </strong>{" "}
        · {d.eligible} de {d.total} pneus
      </p>
      <p>
        Somente movimentos aprovados de carcaças com histórico comprovado e km
        positivos. {d.unpaid} com km incluídos e nenhum custo aprovado. Sem
        rateio ao veículo atual.
      </p>
      <p>
        <a href="#/custos">Revisar decisões · {d.pending} pendentes</a> ·
        Valores pendentes, rejeitados e sem evidência ficam fora do numerador.
      </p>
      <div className="sigFlex">
        <label>
          Conferir pneus{" "}
          <select
            value={group}
            onChange={(e) => {
              setPage(1);
              filter(e.target.value);
            }}
          >
            <option value="todos">Todos ({d.total})</option>
            <option value="incluidos">Incluídos ({d.eligible})</option>
            <option value="sem_custo">Incluídos sem custo ({d.unpaid})</option>
            <option value="excluidos">
              Excluídos ({d.total - d.eligible})
            </option>
          </select>
        </label>
        <small>O filtro não altera o cálculo da filial.</small>
      </div>
      {!d.rows.length && <p role="status">Nenhum pneu nesta seleção.</p>}
      <div className="sigList">
        {d.rows.map((r) => (
          <div key={r.id} className="odBasis">
            <a href={"#/pneus/" + r.id}>
              <b>{r.fire_number}</b>
              <span>
                {r.brand} {r.model} · {r.size} · Vida {r.life}
              </span>
              <span>
                {r.basis === "incluido"
                  ? (r.cost ? brl(r.cost) : "Sem custo aprovado") +
                    " / " +
                    distance(r.km)
                  : reasons[r.basis]}
              </span>
            </a>
            <a
              className="odDecision"
              aria-label={"Decisões de " + r.fire_number}
              href={"#/custos/" + r.id}
            >
              Decisões ↗
            </a>
          </div>
        ))}
      </div>
      <div className="sigFlex">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Anterior
        </button>
        <small aria-live="polite">
          Página {page} de {Math.max(1, Math.ceil(d.matches / 20))}
        </small>
        <button
          disabled={page * 20 >= d.matches}
          onClick={() => setPage(page + 1)}
        >
          Próxima
        </button>
      </div>
    </section>
  );
}

export function Journey({
  data,
  financial,
}: {
  data: Detail;
  financial: boolean;
}) {
  const { me } = useWork();
  const [pressure, showPressure] = useState(false);
  const [highlight, mark] = useState("");
  const [kind, setKind] = useState("Todos");
  const [life, choose] = useState(data.tire.life);
  const readings = data.inspections.filter((x) => x.life === life);
  const ordered = [...readings].sort(
    (a, b) =>
      Date.parse(a.observed_at ?? a.at) - Date.parse(b.observed_at ?? b.at),
  );
  const point = ordered.find((r) => r.id === highlight) ?? ordered.at(-1);
  const measurement = (r: (typeof readings)[number]) =>
    pressure
      ? r.pressure_psi
      : Math.min(r.groove_ext, r.groove_center, r.groove_int);
  const maximum = Math.max(1, ...readings.map(measurement));
  const valueLabel = (n: number) => (pressure ? n + " psi" : mm(n));
  const endpoints = data.endpoints?.filter((row) => row.life === life);
  const earliest =
    endpoints?.find((row) => row.boundary === "first") ?? readings.at(-1);
  const latest =
    endpoints?.find((row) => row.boundary === "last") ?? readings[0];
  const time = (v: string) => dateTime(v, me.timezone);
  const events = [
    ...readings.map((i) => ({
      id: i.id,
      type: "Aferições",
      at: i.observed_at ?? i.at,
      title: "Aferição · " + (i.position ?? "sem posição"),
      info:
        [i.groove_ext, i.groove_center, i.groove_int].map(mm).join(" / ") +
        " · " +
        i.pressure_psi +
        " psi",
      actor: i.actor,
    })),
    ...data.movements
      .filter((m) => m.life === life)
      .map((m) => ({
        id: m.id,
        type: "Movimentações",
        at: m.at,
        title:
          (m.type === "cadastro" ? "Cadastro" : eventName(m.type)) +
          " · " +
          [m.plate, m.from_position, m.to_position].filter(Boolean).join(" → "),
        info: [
          m.reason,
          financial &&
            m.cost_state &&
            brl(m.cost_cents!) + " · " + m.cost_state.replaceAll("_", " "),
        ]
          .filter(Boolean)
          .join(" · "),
        actor: m.actor,
      })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const limited =
    data.inspections.length === 20 ||
    data.movements.length === 100 ||
    data.tire.km_incomplete;
  return (
    <section className="panel sigJourney">
      <div className="sigFlex">
        <h2>Trajetória do pneu</h2>
        <select
          aria-label="Vida na trajetória"
          value={life}
          onChange={(e) => {
            choose(Number(e.target.value));
            setKind("Todos");
            mark("");
          }}
        >
          {data.lives.map((l) => (
            <option value={l.life} key={l.life}>
              Vida {l.life} · {distance(l.km)}
            </option>
          ))}
        </select>
      </div>
      <small>
        {limited ? "Histórico possivelmente parcial. " : ""}Até 20 aferições por
        data de coleta e 100 movimentações por pneu. Leituras em mm.
      </small>
      {earliest && latest && latest.id !== earliest.id ? (
        <div className="sigTrend">
          <p>
            {endpoints?.length
              ? "Primeira e última registradas"
              : "Primeira e última disponíveis"}
            <br />
            <small>
              {time(earliest.observed_at ?? earliest.at)} →{" "}
              {time(latest.observed_at ?? latest.at)}
            </small>
          </p>
          <div>
            Pressão
            <br />
            <strong>
              {earliest.pressure_psi} → {latest.pressure_psi} psi
            </strong>
          </div>
          {(["groove_ext", "groove_center", "groove_int"] as const).map(
            (k, i) => (
              <div key={k}>
                {["Externo", "Central", "Interno"][i]}
                <br />
                <strong>
                  {mm(earliest[k])} → {mm(latest[k])}
                </strong>
                <meter
                  aria-label={
                    "Sulco recente " + ["externo", "central", "interno"][i]
                  }
                  min={0}
                  max={30}
                  value={latest[k] / 10}
                />
              </div>
            ),
          )}
        </div>
      ) : (
        <p>
          São necessárias duas aferições na mesma vida para comparar o desgaste.
        </p>
      )}
      {events.length > 0 && (
        <details>
          <summary>Ver sequência · {events.length} eventos disponíveis</summary>
          <div
            className="traceFilters"
            role="group"
            aria-label="Filtrar trajetória"
          >
            {["Todos", "Aferições", "Movimentações"].map((k) => (
              <button
                key={k}
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
              >
                {k} ·{" "}
                {events.filter((e) => k === "Todos" || e.type === k).length}
              </button>
            ))}
          </div>
          {!events.some((e) => kind === "Todos" || e.type === kind) && (
            <p>Nenhum evento desta categoria na vida selecionada.</p>
          )}
          {point && kind !== "Movimentações" && (
            <section className="lifeChart">
              <div className="sigFlex">
                <b>
                  {time(point.observed_at ?? point.at)} ·{" "}
                  {point.position ?? "Posição não registrada"}
                </b>
                <div className="traceFilters">
                  <button
                    aria-pressed={!pressure}
                    onClick={() => showPressure(false)}
                  >
                    Sulco mínimo
                  </button>
                  <button
                    aria-pressed={pressure}
                    onClick={() => showPressure(true)}
                  >
                    Pressão
                  </button>
                </div>
              </div>
              <div className="lifeSeries">
                <div>
                  <strong>{valueLabel(measurement(point))}</strong>
                  <small>Externo · central · interno</small>
                  <b>
                    {[point.groove_ext, point.groove_center, point.groove_int]
                      .map(mm)
                      .join(" / ")}
                  </b>
                  <small>
                    {point.pressure_psi} psi · {point.actor}
                  </small>
                </div>
                <div className="lifeBars">
                  {ordered.map((r) => {
                    const n = measurement(r);
                    const label =
                      time(r.observed_at ?? r.at) + " · " + valueLabel(n);
                    return (
                      <button
                        key={r.id}
                        title={label}
                        aria-label={label}
                        aria-pressed={point.id === r.id}
                        onClick={() => {
                          mark(r.id);
                          document
                            .getElementById("event-" + r.id)
                            ?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        <span style={{ height: (n * 100) / maximum + "%" }} />
                        <small>{valueLabel(n)}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
              <small>
                {ordered.length === 1
                  ? "Apenas uma aferição nesta vida."
                  : "Aferições em ordem de coleta, sem interpolar os intervalos."}{" "}
                Escala de zero a {valueLabel(maximum)}.
              </small>
            </section>
          )}
          <ol>
            {events
              .filter((e) => kind === "Todos" || e.type === kind)
              .map((e) => (
                <li
                  key={e.id}
                  id={"event-" + e.id}
                  data-type={e.type}
                  data-highlight={point?.id === e.id}
                >
                  <time dateTime={e.at}>{time(e.at)}</time>
                  <div>
                    {e.type === "Aferições" ? (
                      <button
                        className="eventJump"
                        onClick={() => {
                          mark(e.id);
                          document
                            .querySelector(".lifeChart")
                            ?.scrollIntoView({ block: "nearest" });
                        }}
                      >
                        {e.title} ↑
                      </button>
                    ) : (
                      <b>{e.title}</b>
                    )}{" "}
                    {e.info}
                    <br />
                    <small>{e.actor}</small>
                  </div>
                </li>
              ))}
          </ol>
        </details>
      )}
    </section>
  );
}
