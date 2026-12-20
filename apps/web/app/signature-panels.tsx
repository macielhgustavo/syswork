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
  eligible: number;
  unpaid: number;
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
export function BasisPanel({ pending }: { pending: number }) {
  const [page, setPage] = useState(1);
  const { me } = useWork();
  const { data: d, error } = useRead<Basis>("frota/cpk-basis?page=" + page);
  if (!d)
    return <p role="status">{error || "Consultando a composição do CPK…"}</p>;
  const quality =
    !d.distance || !d.amount
      ? "Indisponível"
      : pending || d.eligible !== d.total || d.unpaid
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
          {brl(d.amount)} ÷ {distance(d.distance)} ={" "}
          {d.amount ? formatCpk(d.cpk) : "—"}
        </strong>{" "}
        · {d.eligible} de {d.total} pneus
      </p>
      <p>
        Somente movimentos aprovados de carcaças com histórico comprovado e km
        positivos. {d.unpaid} com km incluídos e nenhum custo aprovado. Sem
        rateio ao veículo atual.
      </p>
      <p>
        <a href="#/custos">Revisar decisões · {pending} pendentes</a> · Valores
        pendentes, rejeitados e sem evidência ficam fora do numerador.
      </p>
      <div className="sigList">
        {d.rows.map((r) => (
          <a key={r.id} href={"#/pneus/" + r.id}>
            <b>{r.fire_number}</b>
            <span>
              {r.brand} {r.model} · {r.size} · Vida {r.life}
            </span>
            <span>
              {r.basis === "incluido"
                ? brl(r.cost) + " / " + distance(r.km)
                : reasons[r.basis]}
            </span>
          </a>
        ))}
      </div>
      <div className="sigFlex">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Anterior
        </button>
        <small aria-live="polite">
          Página {page} de {Math.max(1, Math.ceil(d.total / 20))}
        </small>
        <button
          disabled={page * 20 >= d.total}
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
  const [life, choose] = useState(data.tire.life);
  const readings = data.inspections.filter((x) => x.life === life);
  const latest = readings[0],
    earliest = readings.at(-1);
  const time = (v: string) => dateTime(v, me.timezone);
  const events = [
    ...readings.map((i) => ({
      id: i.id,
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
          onChange={(e) => choose(Number(e.target.value))}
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
      {earliest && latest && latest !== earliest ? (
        <div className="sigTrend">
          <p>
            Primeira e última disponíveis
            <br />
            <small>
              {time(earliest.observed_at ?? earliest.at)} →{" "}
              {time(latest.observed_at ?? latest.at)}
            </small>
          </p>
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
          <ol>
            {events.map((e) => (
              <li key={e.id}>
                <time dateTime={e.at}>{time(e.at)}</time>
                <div>
                  <b>{e.title}</b> {e.info}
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
