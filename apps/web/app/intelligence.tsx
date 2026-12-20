"use client";
import { useRouteFilter } from "./filters";
import { BasisPanel } from "./signature-panels";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Sheet,
  Info,
  ChartNoAxesCombined,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import { useRead, useWork } from "../lib/context";
import {
  reports,
  dimensions,
  tireDimensions,
  type Filters,
  type Result,
} from "../../../packages/intelligence/contracts";
type Report = Filters["report"];
const axes: Record<Report, number> = {
  fleet: 5,
  costs: 3,
  fuel: 5,
  maintenance: 2,
  checks: 2,
  stock: 2,
  tires: 4,
  cpk: 7,
  allocation: 6,
  attribution: 7,
  readings: 5,
  suppliers: 4,
};
const numeric = (v: string | number | null) =>
  v === null
    ? "—"
    : typeof v === "number"
      ? v.toLocaleString("pt-BR", { maximumFractionDigits: 5 })
      : v;
const formatted = (v: string | number | null, label: string) =>
  typeof v === "number" && /R\$|CPK/i.test(label)
    ? v.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
        maximumFractionDigits: /CPK|km/i.test(label) ? 5 : 2,
      })
    : numeric(v);
const options = (o: Record<string, string>) =>
  Object.entries(o).map(([v, l]) => (
    <option key={v} value={v}>
      {l}
    </option>
  ));
function PlateComparison({
  query,
  result,
  metric,
}: {
  query: string;
  result: Result;
  metric: number;
}) {
  const { data, error } = useRead<Result>(
    "frota/intelligence?" + query + "&page=0",
  );
  const dates = new URLSearchParams(query);
  const date = (key: string) => dates.get(key)?.split("-").reverse().join("/");
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Consultando período anterior…</p>;
  if (data.total > data.rows.length)
    return <p>Filtre uma placa para comparar o período completo.</p>;
  const label = result.columns[metric];
  return (
    <div className="periodDiff">
      <div>
        <b>Período anterior</b> · {date("from")} a {date("to")} · {label}
      </div>
      {result.rows.map((row) => {
        const old = data.rows.find((v) => v[0] === row[0])?.[metric] ?? null;
        const value = row[metric];
        const delta =
          typeof old === "number" && typeof value === "number"
            ? value - old
            : null;
        return (
          <div key={String(row[0])}>
            <b>{row[0]}</b>
            <span>
              {formatted(old, label)} → {formatted(value, label)}
            </span>
            <strong
              data-direction={
                delta == null
                  ? ""
                  : delta > 0
                    ? "up"
                    : delta < 0
                      ? "down"
                      : "steady"
              }
            >
              {delta === null
                ? "Sem par"
                : (delta > 0 ? "↑ +" : delta < 0 ? "↓ " : "") +
                  formatted(delta, label) +
                  (label.includes("%") ? " p.p." : "")}
            </strong>
          </div>
        );
      })}
      <small>
        Diferença absoluta por placa. Ausências ficam sem comparação. Confira a
        cobertura de km e custos antes de interpretar a variação.
      </small>
    </div>
  );
}

function Visualization({
  plateQuery,
  result: r,
  report,
  page,
}: {
  plateQuery?: string;
  result: Result;
  report: Report;
  page: number;
}) {
  const [savedPlate, remember] = useRouteFilter(
    "detail-" + plateQuery + "-" + page,
  );
  const picked =
    plateQuery && savedPlate
      ? r.rows.findIndex((row) => row[0] === savedPlate)
      : -1;
  const pick = (index?: number) =>
    remember(index === undefined ? "" : String(r.rows[index][0]));
  const chosen = picked >= 0 ? r.rows[picked] : null;
  const [metric, choose] = useState(axes[report]);
  const [comparison, rememberComparison] = useRouteFilter(
    "comparison-" + plateQuery + "-" + page,
  );
  const compare = comparison === "yes";
  const showComparison = (on: boolean) => rememberComparison(on ? "yes" : "");
  const reduced = useReducedMotion();
  const values = r.rows.map((row) => ({
    name:
      report === "readings"
        ? row[0] + " · " + row[2]
        : report === "fuel"
          ? row[0] + " · " + row[1]
          : report === "attribution"
            ? row[0] + " · " + row[3]
            : row[0],
    amount: row[metric],
  }));
  const sample = values.filter((x) => typeof x.amount === "number");
  const nums = sample.map((x) => Number(x.amount));
  const columns = r.columns.filter(
    (_, i) =>
      i === axes[report] || r.rows.some((row) => typeof row[i] === "number"),
  );
  return (
    <motion.section
      className="panel biPlot"
      initial={reduced ? false : { y: 5 }}
      animate={{ y: 0 }}
    >
      <div className="biSplit">
        <div>
          <div className="eyebrow">Análise · página {page + 1}</div>
          <h2>{r.title}</h2>
        </div>
        <select
          aria-label="Indicador do gráfico"
          value={metric}
          onChange={(e) => choose(Number(e.target.value))}
        >
          {columns.map((label) => (
            <option key={label} value={r.columns.indexOf(label)}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {sample.length ? (
        <>
          <div className="biStats">
            {[
              ["Maior valor", formatted(Math.max(...nums), r.columns[metric])],
              ["Menor valor", formatted(Math.min(...nums), r.columns[metric])],
              ["Com informação", sample.length + " / " + values.length],
            ].map(([label, n]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{n}</strong>
              </div>
            ))}
          </div>
          {plateQuery && values.length <= 8 ? (
            <div className="barLedger">
              {values.map(({ name, amount }, index) => {
                const vehicle = r.vehicles.find((v) => v.plate === name);
                const max = Math.max(...nums.map(Math.abs), 0);
                return (
                  <div key={String(name)}>
                    {vehicle ? (
                      <a href={"#/painel/" + vehicle.id}>{name} ↗</a>
                    ) : (
                      <b>{name}</b>
                    )}
                    <button
                      className="measureBar"
                      aria-label={
                        "Detalhar " + name + " · " + r.columns[metric]
                      }
                      aria-pressed={picked === index}
                      onClick={() => pick(index === picked ? undefined : index)}
                      title={"Detalhar " + name + " · " + r.columns[metric]}
                    >
                      <span aria-hidden="true">
                        <i
                          style={{
                            width:
                              typeof amount === "number" && max
                                ? (Math.abs(amount) * 100) / max + "%"
                                : "0%",
                          }}
                        />
                      </span>
                    </button>
                    <strong>
                      {amount === null
                        ? "Sem dado"
                        : formatted(amount, r.columns[metric])}
                    </strong>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="biChart"
              role="group"
              aria-label={r.columns[metric] + ". Valores na tabela abaixo."}
            >
              <ResponsiveContainer width="100%" height={218}>
                <BarChart data={values} margin={{ left: 0, right: 8, top: 10 }}>
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--line)"
                    strokeDasharray="3 4"
                  />
                  <XAxis
                    dataKey="name"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={18}
                    tickFormatter={(v) => String(v).slice(0, 16)}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) =>
                      v.toLocaleString("pt-BR", { notation: "compact" })
                    }
                  />
                  <Tooltip
                    cursor={{ fill: "var(--soft)" }}
                    contentStyle={{
                      background: "var(--panel)",
                      borderColor: "var(--line)",
                      borderRadius: 8,
                    }}
                    formatter={(n) => formatted(Number(n), r.columns[metric])}
                  />
                  <Bar
                    dataKey="amount"
                    name={r.columns[metric]}
                    fill="var(--primary)"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={54}
                    isAnimationActive={false}
                    animationDuration={280}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          {sample.length < 2 && (
            <p className="coverageText">
              Apenas um valor disponível nesta página. Não há base para comparar
              grupos.
            </p>
          )}
          {chosen && plateQuery && (
            <div className="rowLens">
              <div className="biSplit">
                <b>
                  {chosen[0]} · {r.title}
                </b>
                <button onClick={() => pick(undefined)}>Fechar detalhe</button>
              </div>
              <dl>
                {r.columns.slice(1).map((col, i) => (
                  <div key={col}>
                    <dt>{col}</dt>
                    <dd>{formatted(chosen[i + 1], col)}</dd>
                  </div>
                ))}
              </dl>
              {r.vehicles
                .filter((v) => v.plate === chosen[0])
                .map((v) => (
                  <a key={v.id} href={"#/painel/" + v.id}>
                    Investigar eixos de {v.plate} ↗
                  </a>
                ))}
            </div>
          )}
          {plateQuery && (
            <>
              <button
                aria-expanded={compare}
                onClick={() => showComparison(!compare)}
              >
                {compare ? "Ocultar comparação" : "Comparar período anterior"}
              </button>
              {compare && (
                <PlateComparison
                  metric={metric}
                  query={plateQuery}
                  result={r}
                />
              )}
            </>
          )}
        </>
      ) : (
        <p className="biQuiet">
          Sem base para {r.columns[metric]} nesta página. Consulte a cobertura
          na tabela ou selecione outro indicador.
        </p>
      )}
      <div className="biCriteria">
        <Info size={16} />
        <span>{r.definition}</span>
      </div>
    </motion.section>
  );
}
export default function Intelligence({
  library = false,
}: {
  library?: boolean;
}) {
  const { me } = useWork();
  const date = (offset: number) =>
    new Intl.DateTimeFormat("sv-SE", { timeZone: me.timezone }).format(
      Date.now() + offset * 86400000,
    );
  const [order, sort] = useState<{ key: string; col: number; dir: number }>();
  const [memory, toggle] = useState(false);
  const scope = library ? "reports." : "bi.";
  const [savedReport, select] = useRouteFilter(scope + "report", "fleet");
  const report: Report = Object.hasOwn(reports, savedReport)
    ? (savedReport as Report)
    : "fleet";
  const [group, setGroup] = useRouteFilter(scope + "setGroup", "plate"),
    [from, start] = useRouteFilter(scope + "start", date(-89)),
    [to, end] = useRouteFilter(scope + "end", date(0)),
    [unit, branch] = useRouteFilter(scope + "branch", ""),
    [vehicle, setVehicle] = useRouteFilter(scope + "setVehicle", ""),
    [category, setCat] = useRouteFilter(scope + "setCat", ""),
    [page, setPage] = useState(0),
    [error, setError] = useState(""),
    [busy, wait] = useState(false);
  const tire = report === "cpk" || report === "tires",
    comparison = group === "unit",
    withPlate = !tire && report !== "stock" && !comparison;
  const selection = {
    report,
    from,
    to,
    ...(group && { group }),
    ...(unit && !comparison && { unit }),
    ...(vehicle && withPlate && { vehicle }),
    ...(category && report === "maintenance" && { category }),
  };
  const since = Date.parse(from),
    until = Date.parse(to),
    day = 86400000;
  const plateQuery =
    report === "fleet" &&
    group === "plate" &&
    !unit &&
    since <= until &&
    until - since <= 366 * day &&
    /^\d{4}-/.test(from)
      ? new URLSearchParams({
          ...selection,
          from: new Date(2 * since - until - day).toISOString().slice(0, 10),
          to: new Date(since - day).toISOString().slice(0, 10),
        }).toString()
      : undefined;
  const params = new URLSearchParams(selection).toString();
  const { data: r, error: problem } = useRead<Result>(
    "frota/intelligence?" + params + "&page=" + page,
  );
  const activeOrder = order?.key === params + page ? order : undefined;
  const rows = r?.rows.slice() ?? [];
  if (activeOrder) {
    const { col, dir } = activeOrder;
    rows.sort((a, b) => {
      const x = a[col],
        y = b[col];
      return x === null
        ? y === null
          ? 0
          : 1
        : y === null
          ? -1
          : dir *
            (typeof x === "number" && typeof y === "number"
              ? x - y
              : String(x).localeCompare(String(y), "pt-BR", { numeric: true }));
    });
  }
  const [lists, remember] = useState<Result>();
  if (r && r !== lists) remember(r);
  const visible = Object.entries(reports).filter(
    ([k]) => k !== "checks" || me.role !== "financeiro",
  );
  function change(k: Report) {
    select(k);
    setPage(0);
    setGroup(
      k === "fleet"
        ? "plate"
        : k === "cpk"
          ? "month"
          : k === "tires"
            ? "model"
            : "",
    );
    setCat("");
    setError("");
    setVehicle("");
  }
  async function download(fmt: string) {
    wait(true);
    setError("");
    try {
      const res = await fetch(
        "/api/v1/frota/intelligence/" + fmt + "?" + params,
        {
          headers: { "x-syswork-request": "1", "x-syswork-member": me.member },
          cache: "no-store",
        },
      );
      if (!res.ok) throw Error((await res.json()).message);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = "Syswork-" + report + "-" + to + "." + fmt;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao exportar.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="bi">
      <div className="biSplit">
        <div>
          <div className="eyebrow">{me.org} · Gestão</div>
          <h1>{library ? "Relatórios da frota" : "Syswork Intelligence"}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={!r || busy} onClick={() => void download("pdf")}>
            <FileText size={16} />
            PDF
          </button>
          <button disabled={!r || busy} onClick={() => void download("xlsx")}>
            <Sheet size={16} />
            XLSX
          </button>
          <Dialog>
            <DialogTrigger asChild>
              <button aria-label="Como interpretar">
                <Info size={17} />
              </button>
            </DialogTrigger>
            <DialogContent>
              <DialogTitle>Como interpretar</DialogTitle>
              <DialogDescription>
                {r?.definition ?? "Selecione uma análise."}
              </DialogDescription>
              <p>
                O traço indica falta de base. O gráfico usa os registros da
                página. Cada exportação inclui toda a seleção, respeitando o
                limite de 1.500 linhas no PDF e 10 mil no XLSX.
              </p>
            </DialogContent>
          </Dialog>
        </div>
      </div>
      {library ? (
        <div className="biCatalog">
          {visible.map(([k, v]) => (
            <button
              key={k}
              aria-pressed={report === k}
              onClick={() => change(k as Report)}
            >
              <FileText size={16} />
              {v}
            </button>
          ))}
        </div>
      ) : null}
      <div className="explore">
        <div
          className="traceFilters"
          role="group"
          aria-label="Períodos rápidos"
        >
          {[30, 90, 365].map((n) => (
            <button
              key={n}
              aria-pressed={from === date(1 - n) && to === date(0)}
              onClick={() => {
                start(date(1 - n));
                end(date(0));
                setPage(0);
              }}
            >
              {n} dias
            </button>
          ))}
        </div>
        <button aria-expanded={memory} onClick={() => toggle(!memory)}>
          CPK acumulado da filial ativa · memória de cálculo
        </button>
      </div>
      {memory && (
        <div>
          <p>
            Base independente dos filtros e do período da análise · {me.unit}
          </p>
          <BasisPanel />
        </div>
      )}
      <div className="biFilters panel" onChange={() => setPage(0)}>
        {!library && (
          <label>
            Análise
            <select
              className="biReport"
              value={report}
              onChange={(e) => change(e.target.value as Report)}
            >
              {options(Object.fromEntries(visible))}
            </select>
          </label>
        )}
        {!comparison && (
          <label>
            Filial
            <select
              value={unit}
              onChange={(e) => {
                branch(e.target.value);
                setVehicle("");
              }}
            >
              <option value="">{me.unit}</option>
              {lists?.units
                .filter((u) => u.id !== me.branch)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {(report === "fleet" || tire) && (
          <label>
            Comparar por
            <select
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                setVehicle("");
                if (e.target.value === "unit") branch("");
              }}
            >
              {options(
                tire
                  ? tireDimensions
                  : Object.fromEntries(
                      Object.entries(dimensions).filter(
                        ([key]) => key !== "month",
                      ),
                    ),
              )}
            </select>
          </label>
        )}
        {withPlate && (
          <label>
            Veículo
            <select
              value={vehicle}
              disabled={!r && !vehicle}
              onChange={(e) => setVehicle(e.target.value)}
            >
              <option value="">Todas as placas</option>
              {lists?.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate}
                </option>
              ))}
            </select>
          </label>
        )}
        {report === "maintenance" && (
          <label>
            Categoria
            <select value={category} onChange={(e) => setCat(e.target.value)}>
              <option value="">Todas</option>
              <option value="corretiva">Corretiva</option>
              <option value="preventiva">Preventiva</option>
            </select>
          </label>
        )}
        <label>
          De
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => start(e.target.value)}
          />
        </label>
        <label>
          Até
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => end(e.target.value)}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {problem ? (
        <p role="alert">{problem} Escolha um período de até 366 dias.</p>
      ) : !r ? (
        <div className="panel biQuiet" role="status">
          Consultando a filial…
        </div>
      ) : !r.rows.length ? (
        <div className="panel biQuiet">
          <ChartNoAxesCombined size={24} />
          <h2>Sem registros para esta seleção</h2>
          <p>{r.definition}</p>
          <button
            onClick={() => {
              start(date(-365));
              end(date(0));
              setPage(0);
            }}
          >
            Consultar último ano
          </button>
        </div>
      ) : (
        <>
          {!library && (
            <Visualization
              key={params + page}
              plateQuery={plateQuery}
              report={report}
              result={r}
              page={page}
            />
          )}
          <section className="panel biData">
            <div className="biSplit">
              <h2>{library ? r.title : "Dados da análise"}</h2>
              <span>{r.total} registros · ordenação por página</span>
            </div>
            {tire && (
              <p className="biCriteria">
                Nesta página,{" "}
                {r.rows.filter((row) => Number(row[2]) < Number(row[1])).length}{" "}
                de {r.rows.length} grupos têm cobertura parcial e{" "}
                {r.rows.filter((row) => Number(row[2]) < 2).length} têm menos de
                duas vidas elegíveis. Confira medida, vida e aplicação antes de
                comparar. Menor custo observado não comprova superioridade.
              </p>
            )}
            {library && <p className="biCriteria">{r.definition}</p>}
            <div
              className="biScroll"
              tabIndex={0}
              role="region"
              aria-label="Dados por indicador"
            >
              <table>
                <thead>
                  <tr>
                    {r.columns.map((c, col) => (
                      <th
                        scope="col"
                        key={c}
                        aria-sort={
                          activeOrder?.col === col
                            ? activeOrder.dir === 1
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                      >
                        <button
                          title="Ordenar esta página"
                          onClick={() =>
                            sort({
                              key: params + page,
                              col,
                              dir:
                                activeOrder?.col === col ? -activeOrder.dir : 1,
                            })
                          }
                        >
                          {c}{" "}
                          <span aria-hidden="true">
                            {activeOrder?.col === col
                              ? activeOrder.dir === 1
                                ? "↑"
                                : "↓"
                              : "↕"}
                          </span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i}>
                      {row.map((v, j) => (
                        <td key={j}>
                          {j === 0 &&
                          report === "fleet" &&
                          group === "plate" &&
                          !unit &&
                          r.vehicles.some((a) => a.plate === v) ? (
                            <a
                              href={
                                "#/painel/" +
                                r.vehicles.find((a) => a.plate === v)!.id
                              }
                            >
                              {v} ↗
                            </a>
                          ) : (
                            formatted(v, r.columns[j])
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="biSplit">
              <small>{r.scope}</small>
              <div className="flex gap-2">
                <button
                  aria-label="Página anterior"
                  disabled={!page}
                  onClick={() => setPage(page - 1)}
                >
                  <ArrowLeft size={15} />
                </button>
                <button
                  aria-label="Página seguinte"
                  disabled={(page + 1) * 25 >= r.total}
                  onClick={() => setPage(page + 1)}
                >
                  <ArrowRight size={15} />
                </button>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
