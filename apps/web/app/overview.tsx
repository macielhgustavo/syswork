"use client";
import { useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  CheckCheck,
  ClipboardList,
  Download,
  ListFilter,
  Search,
  Wallet,
} from "lucide-react";
import { useRead, useWork } from "../lib/context";
import { date, navigate, type Dashboard, type Row } from "../lib/model";
import {
  brl,
  can,
  osNumber,
  states,
  type State,
} from "../../../packages/domain";
import { Badge, Busy, Empty } from "../../../packages/ui";
export function OrderTable({ rows }: { rows: Row[] }) {
  const { me } = useWork();
  if (!rows.length)
    return <Empty>Nenhuma ordem encontrada para esta consulta.</Empty>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {[
              "Ordem",
              "Cliente / veículo",
              "Responsável",
              "Status",
              "Total",
              "Abertura",
            ].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id}>
              <td>
                <a className="idLink" href={"#/os/" + o.id}>
                  {osNumber(o.number)}
                </a>
              </td>
              <td>
                <strong>{o.customer_name || "Sem cliente"}</strong>
                <small>{o.plate || "Sem placa"}</small>
              </td>
              <td>{o.assignee_name || "Sem atribuição"}</td>
              <td>
                <Badge state={o.status} />
              </td>
              <td className="nums">{brl(o.total)}</td>
              <td>{date(o.opened_at, me.timezone)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Overview() {
  const [days, setDays] = useState(7);
  const { me } = useWork(),
    { data: d, error } = useRead<
      Dashboard & { distribution: { status: State; n: number }[] }
    >("dashboard?days=" + days),
    recent = useRead<{ rows: Row[] }>("orders");
  const palette: Record<State, string> = {
    rascunho: "#9fb0c0",
    aberta: "#6598da",
    atribuida: "#4fb3c9",
    execucao: "#1590e8",
    revisao: "#e4aa50",
    concluida: "#43a88e",
    cancelada: "#dc8790",
  };
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> OPERAÇÃO
          </div>
          <h1>Visão geral</h1>
          <p>Acompanhe o movimento e os resultados da oficina.</p>
        </div>
        <label className="range">
          <CalendarDays size={16} />
          <select
            aria-label="Período do painel"
            value={days}
            onChange={(e) => setDays(+e.target.value)}
          >
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                Últimos {n} dias
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <p role="alert" className="alert">
          {error}
        </p>
      ) : !d ? (
        <Busy />
      ) : (
        <>
          <div className="metrics">
            {[
              {
                label: "OS abertas",
                n: d.metrics.opened,
                icon: ClipboardList,
                style: "crystal",
                caption: "Aberturas no período",
              },
              {
                label: "Em andamento",
                n: d.metrics.active,
                icon: ChartNoAxesColumnIncreasing,
                style: "amber",
                caption: "Carteira atual da unidade",
              },
              {
                label: "Concluídas",
                n: d.metrics.completed,
                icon: CheckCheck,
                style: "green",
                caption: "Conclusões no período",
              },
              {
                label: "Valor concluído",
                n: brl(d.metrics.billed),
                icon: Wallet,
                style: "blue",
                caption: "Total líquido das conclusões",
              },
            ].map((m) => (
              <article className="metric" key={m.label}>
                <div>
                  <span>{m.label}</span>
                  <b className={"tile " + m.style}>
                    <m.icon size={17} />
                  </b>
                </div>
                <strong>{m.n}</strong>
                <small>{m.caption}</small>
              </article>
            ))}
          </div>
          <div className="charts">
            <section className="panel">
              <div className="panelHead">
                <div>
                  <h2>Movimento de ordens</h2>
                  <p>Aberturas e conclusões por dia</p>
                </div>
                <ChartNoAxesColumnIncreasing size={18} />
              </div>
              <div className="legend">
                <span>
                  <i style={{ background: "#1590e8" }} />
                  Abertas
                </span>
                <span>
                  <i style={{ background: "#b9dcf8" }} />
                  Concluídas
                </span>
              </div>
              <div className="plotScroll">
                <div
                  className="plot"
                  style={{ minWidth: days > 7 ? days * 17 : 0 }}
                >
                  {d.series.map((s) => {
                    const max = Math.max(
                      1,
                      ...d.series.flatMap((k) => [k.opened, k.completed]),
                    );
                    return (
                      <div
                        className="bars"
                        key={s.day}
                        title={
                          s.day +
                          " · " +
                          s.opened +
                          " abertas, " +
                          s.completed +
                          " concluídas"
                        }
                      >
                        <div>
                          <i style={{ height: (s.opened / max) * 100 + "%" }} />
                          <i
                            style={{ height: (s.completed / max) * 100 + "%" }}
                          />
                        </div>
                        <small>
                          {new Date(s.day + "T12:00:00Z").toLocaleDateString(
                            "pt-BR",
                            {
                              day: "2-digit",
                              month: "2-digit",
                              timeZone: "UTC",
                            },
                          )}
                        </small>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
            <section className="panel">
              <div className="panelHead">
                <div>
                  <h2>Distribuição por status</h2>
                  <p>Ordens abertas no período</p>
                </div>
              </div>
              {d.distribution.length ? (
                <div className="dist">
                  {d.distribution.map((s) => (
                    <div key={s.status}>
                      <span>
                        <i style={{ background: palette[s.status] }} />
                        {states[s.status]}
                      </span>
                      <b>{s.n}</b>
                      <meter
                        aria-label={states[s.status]}
                        value={s.n}
                        min="0"
                        max={Math.max(1, d.metrics.opened)}
                        style={
                          { "--bar": palette[s.status] } as React.CSSProperties
                        }
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>Nenhuma abertura no período.</Empty>
              )}
            </section>
          </div>
          {me.role !== "tecnico" && (
            <div className="financial">
              <span>
                Recebido no período <b>{brl(d.metrics.received)}</b>
              </span>
              <span>
                Saldo a receber da carteira <b>{brl(d.metrics.outstanding)}</b>
              </span>
            </div>
          )}
        </>
      )}
      <section className="panel">
        <div className="panelHead">
          <div>
            <h2>Ordens recentes</h2>
            <p>Últimos registros da unidade</p>
          </div>
          <button className="link" onClick={() => navigate("ordens")}>
            Ver todas <ArrowRight size={15} />
          </button>
        </div>
        {recent.error ? (
          <Empty>{recent.error}</Empty>
        ) : recent.data ? (
          <OrderTable rows={recent.data.rows.slice(0, 5)} />
        ) : (
          <Busy />
        )}
      </section>
    </>
  );
}
export function OrdersList() {
  const { me, resources } = useWork();
  const [q, setQ] = useState(""),
    [status, setStatus] = useState(""),
    [extra, setExtra] = useState(false),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [svc, setSvc] = useState(""),
    [assignee, setAssignee] = useState(""),
    [cursors, setCursors] = useState<number[]>([]);
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({
    q,
    status,
    from,
    to,
    service: svc,
    assignee,
  }))
    if (v) p.set(k, v);
  const page = new URLSearchParams(p);
  if (cursors.length) page.set("cursor", String(cursors.at(-1)));
  const { data, error } = useRead<{ rows: Row[]; cursor: number | null }>(
    "orders?" + page,
  );
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> OPERAÇÃO
          </div>
          <h1>Ordens de serviço</h1>
          <p>Consulte o andamento, os responsáveis e os valores de cada OS.</p>
        </div>
        {can(me.role, "export") && (
          <a
            className="button"
            href={"/api/v1/exports/orders.xlsx?" + p}
            download
          >
            <Download size={16} /> Exportar XLSX
          </a>
        )}
      </div>
      <section className="panel">
        <div className="filters">
          <label className="search">
            <Search size={16} />
            <input
              aria-label="Buscar ordens"
              placeholder="Buscar por OS, placa ou cliente"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setCursors([]);
              }}
            />
          </label>
          <select
            aria-label="Filtrar status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setCursors([]);
            }}
          >
            <option value="">Todos os status</option>
            {Object.entries(states).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button onClick={() => setExtra(!extra)} aria-expanded={extra}>
            <ListFilter size={16} /> Filtros
          </button>
        </div>
        {extra && (
          <div className="filters">
            <label>
              De
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setCursors([]);
                }}
              />
            </label>
            <label>
              Até
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setCursors([]);
                }}
              />
            </label>
            <label>
              Serviço
              <select
                value={svc}
                onChange={(e) => {
                  setSvc(e.target.value);
                  setCursors([]);
                }}
              >
                <option value="">Todos</option>
                {resources.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Responsável
              <select
                value={assignee}
                onChange={(e) => {
                  setAssignee(e.target.value);
                  setCursors([]);
                }}
              >
                <option value="">Todos</option>
                {resources.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {error ? (
          <p role="alert" className="alert">
            {error}
          </p>
        ) : data ? (
          <OrderTable rows={data.rows} />
        ) : (
          <Busy />
        )}
        <div className="pagination">
          {cursors.length > 0 && (
            <button onClick={() => setCursors(cursors.slice(0, -1))}>
              Anterior
            </button>
          )}
          {data?.cursor && (
            <button onClick={() => setCursors([...cursors, data.cursor!])}>
              Próxima página
            </button>
          )}
        </div>
      </section>
    </>
  );
}
