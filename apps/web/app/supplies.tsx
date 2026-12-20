"use client";
import { useRouteFilter, useInvestigation } from "./filters";
import { useState, type ReactNode } from "react";
import { intervals, type Fill } from "../../../packages/contracts/supplies";
import { useRead, useWork } from "../lib/context";
import { Action } from "./fleet-shared";

const path = "frota/supplies";
type Ref = { id: string; name: string };
type Location = { item: string; depot: string; qty: number };
type LogFill = Fill & { reason?: string; driver_name?: string };
type Board = {
  shifts: { id: string; vehicle: string; plate: string; driver_name: string }[];
  orders: { id: string; plate: string; title: string; status: string }[];
  fills: LogFill[];
  vendors: Ref[];
  depots: Ref[];
  materials: (Ref & { category: string; minimum: number })[];
  balances: (Location & { held: number; minimum: number })[];
  purchases: (Location & {
    id: string;
    vendor: string;
    received: number;
    approved: boolean;
    mine: boolean;
    cents: number;
    at: string;
  })[];
  entries: (Location & {
    id: string;
    kind: string;
    original?: string;
    correction?: string;
    reason?: string;
    work: string | null;
    purchase: string | null;
    held: number;
    cents: number | null;
    at: string;
  })[];
};
const money = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const date = (s: string) =>
  new Date(s).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
const num = (n: number) =>
  n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const event: Record<string, string> = {
  reserve: "Reserva",
  release: "Liberação",
  in: "Entrada",
  out: "Saída",
  consume: "Baixa de reserva",
  receive: "Recebimento",
};
function Stats({ d }: { d: Board }) {
  const valid = intervals(d.fills),
    km = valid.reduce((a, v) => a + v.km, 0),
    ml = valid.reduce((a, v) => a + v.ml, 0);
  return (
    <section className="panel strip" aria-label="Indicadores de suprimentos">
      <div>
        <a href="#/abastecimentos">Consumo conciliado</a>
        <strong>{ml ? num((km * 1000) / ml) + " km/L" : "—"}</strong>
        <small>
          {valid.length} {valid.length === 1 ? "intervalo" : "intervalos"} entre
          tanques cheios
        </small>
      </div>
      <div>
        <a href="#/abastecimentos">Abastecimentos</a>
        <strong>{d.fills.filter((f) => f.state === "pendente").length}</strong>
        <small>Aguardando aprovação</small>
      </div>
      <div>
        <a href="#/estoque">Abaixo do mínimo</a>
        <strong>
          {d.balances.filter((b) => b.qty - b.held < b.minimum).length}
        </strong>
        <small>Itens por depósito</small>
      </div>
      <div>
        <a href="#/compras">Compras abertas</a>
        <strong>{d.purchases.filter((p) => p.qty > p.received).length}</strong>
        <small>Até o recebimento integral</small>
      </div>
    </section>
  );
}
export function SupplyPulse() {
  const { data, error } = useRead<Board>(path);
  return data ? (
    <Stats d={data} />
  ) : (
    <p role="status">{error || "Consultando suprimentos…"}</p>
  );
}
function Proof({ id }: { id: string }) {
  const { data, error } = useRead<{ data: string }>(path + "/proof/" + id);
  return data ? (
    <img
      style={{ maxWidth: "100%", maxHeight: 360 }}
      alt="Comprovante de abastecimento"
      src={"data:image/jpeg;base64," + data.data}
    />
  ) : (
    <p>{error || "Carregando…"}</p>
  );
}
function Send({
  label,
  body,
  children,
}: {
  label: string;
  body:
    | Record<string, unknown>
    | ((v: Record<string, string>) => Record<string, unknown>);
  children?: ReactNode;
}) {
  return (
    <Action
      label={label}
      build={(f) => ({
        path,
        body:
          typeof body === "function"
            ? body(Object.fromEntries(f) as Record<string, string>)
            : body,
      })}
    >
      {children}
    </Action>
  );
}
function pick(
  name: string,
  label: string,
  rows: Ref[],
  required = true,
  initial = "",
) {
  return (
    <label>
      {label}
      <select name={name} required={required} defaultValue={initial}>
        <option value="">{required ? "Selecionar" : "Sem vínculo"}</option>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </label>
  );
}
function field(name: string, label: string, step?: number, min = step) {
  return (
    <label>
      {label}
      <input
        type={step ? "number" : "text"}
        name={name}
        min={min}
        step={step}
        maxLength={120}
        required
      />
    </label>
  );
}
const cents = (s: string) => Math.round(Number(s) * 100);
function Refuel({ d }: { d: Board }) {
  if (!d.shifts.length)
    return (
      <p>
        Vincule um motorista a um veículo em{" "}
        <a href="#/motoristas">Motoristas</a> para registrar o abastecimento.
      </p>
    );
  return (
    <Send
      label="Registrar abastecimento"
      body={(v) => ({
        kind: "fuel",
        shift: v.shift,
        target: d.shifts.find((s) => s.id === v.shift)?.vehicle,
        observedAt: new Date(v.time).toISOString(),
        supplier: v.supplier,
        receipt: v.receipt,
        km: +v.km,
        ml: Math.round(+v.l * 1000),
        cents: cents(v.total),
        full: v.full === "sim",
      })}
    >
      {pick(
        "shift",
        "Veículo e motorista",
        d.shifts.map((s) => ({
          id: s.id,
          name: s.plate + " · " + s.driver_name,
        })),
      )}
      <label>
        Data e hora local
        <input type="datetime-local" name="time" step="1" required />
      </label>
      {field("km", "Hodômetro (km)", 1, 0)}
      {field("l", "Litros", 0.001)}
      {field("total", "Total (R$)", 0.01)}
      {field("supplier", "Fornecedor")}
      {field("receipt", "Comprovante")}
      <label>
        Tanque
        <select name="full">
          <option>Parcial</option>
          <option value="sim">Cheio</option>
        </select>
      </label>
    </Send>
  );
}
function StockForm({ d, buy }: { d: Board; buy: boolean }) {
  const warehouse = useWork().me.role === "almoxarife";
  const [item] = useRouteFilter("restockItem"),
    [depot] = useRouteFilter("restockDepot");
  const match =
    buy && d.balances.find((b) => b.item === item && b.depot === depot);
  const [kind, set] = useState(warehouse ? "reserve" : "in");
  const work = ["reserve", "consume", "release"].includes(kind);
  return (
    <>
      {!buy && (
        <label>
          Movimento
          <select value={kind} onChange={(e) => set(e.target.value)}>
            {Object.entries(event)
              .filter(([k]) =>
                warehouse
                  ? ["reserve", "release"].includes(k)
                  : k !== "receive",
              )
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
        </label>
      )}
      <Send
        key={kind}
        label={buy ? "Solicitar compra" : "Registrar movimento"}
        body={(v) => ({
          item: v.item,
          depot: v.depot,
          qty: +v.qty,
          kind: buy ? "buy" : kind,
          ...(v.order ? { order: v.order } : {}),
          ...(buy ? { vendor: v.vendor } : {}),
          ...(v.price ? { cents: cents(v.price) } : {}),
        })}
      >
        {match && (
          <p>
            Reposição · {match.qty - match.held} disponíveis. Confira material e
            depósito antes de solicitar.
          </p>
        )}
        {pick("item", "Material", d.materials, true, match ? item : "")}
        {pick("depot", "Depósito", d.depots, true, match ? depot : "")}
        {buy
          ? pick("vendor", "Fornecedor", d.vendors)
          : (work || kind === "out") &&
            pick(
              "order",
              "Ordem de manutenção",
              d.orders
                .filter((o) => o.status !== "concluida")
                .map((o) => ({ id: o.id, name: o.plate + " · " + o.title })),
              work,
            )}
        {field("qty", "Quantidade", 1)}
        {(buy || !["reserve", "release"].includes(kind)) &&
          field("price", "Valor unitário (R$)", 0.01)}
      </Send>
    </>
  );
}
function Log({ f, warning }: { f: LogFill; warning: boolean }) {
  const [show, set] = useState(false);
  const { me } = useWork();
  return (
    <article>
      <header>
        <b>
          {f.plate} · {num(f.ml / 1000)} L
        </b>
        <span>{f.state}</span>
      </header>
      {f.reason && <small>Estorno integral · {f.reason}</small>}
      {f.state === "conciliado" &&
        ["admin", "gestor_frota"].includes(me.role) && (
          <details>
            <summary>Estornar abastecimento</summary>
            <Action
              label="Confirmar estorno integral"
              build={(form) => ({
                path: path + "/reversals",
                body: { fuel: true, entry: f.id, reason: form.get("reason") },
              })}
            >
              <p>
                O estorno compensará {money(f.cents)} e interromperá o intervalo
                de consumo.
              </p>
              <label>
                Motivo do estorno
                <input required minLength={5} maxLength={300} name="reason" />
              </label>
            </Action>
          </details>
        )}
      <p>
        {date(f.observed)} · {num(f.km)} km · {f.full ? "Cheio" : "Parcial"}
      </p>
      <p>
        {f.driver_name && f.driver_name + " · "}
        {f.supplier} · Doc. {f.receipt} · {money(f.cents)} · R${" "}
        {num((10 * f.cents) / f.ml)}/L
      </p>
      {warning && (
        <p role="alert">Verifique o hodômetro e o horário antes de aprovar.</p>
      )}
      {f.proof && (
        <button onClick={() => set(!show)}>
          {show ? "Ocultar" : "Ver comprovante"}
        </button>
      )}
      {show && <Proof id={f.id} />}
      <div className="decisions">
        {(f.state === "pendente"
          ? ["aprovado", "rejeitado"]
          : f.state === "aprovado"
            ? ["conciliado"]
            : []
        ).map((state) => (
          <Send
            key={state}
            body={{ kind: "reviewFuel", id: f.id, state }}
            label={
              state === "aprovado"
                ? "Aprovar"
                : state === "rejeitado"
                  ? "Rejeitar"
                  : "Conciliar"
            }
          />
        ))}
      </div>
    </article>
  );
}
export default function Supplies({ section }: { section: string }) {
  const link = useInvestigation();
  const { data: d, error } = useRead<Board>(path),
    { me, reload } = useWork(),
    [text, set] = useRouteFilter(section + "-text"),
    [focus, toggle] = useRouteFilter(section + "-focus");
  const fuel = section === "abastecimentos",
    buy = section === "compras",
    admin = ["gestor_frota", "admin"].includes(me.role),
    buyer = me.role === "comprador",
    warehouse = me.role === "almoxarife";
  if (error)
    return (
      <p role="alert">
        {error} <button onClick={() => void reload()}>Tentar novamente</button>
      </p>
    );
  if (!d)
    return (
      <div className="commandWait" role="status">
        Consultando a filial…
      </div>
    );
  const find = (list: Ref[], id: string) => list.find((x) => x.id === id)?.name;
  const title = (r: Location) =>
    find(d.materials, r.item) + " · " + find(d.depots, r.depot);
  const matches = (v: string) =>
    v.toLowerCase().includes(text.toLowerCase().trim());
  const records = fuel
    ? d.fills
        .filter(
          (f) =>
            (!focus || f.state === "pendente") &&
            matches([f.plate, f.receipt, f.supplier, f.state].join(" ")),
        )
        .map((f) => (
          <Log
            key={f.id}
            f={f}
            warning={
              f.state === "pendente" &&
              d.fills.some(
                (g) =>
                  g.vehicle === f.vehicle &&
                  g.id !== f.id &&
                  !["rejeitado", "estornado"].includes(g.state) &&
                  (Date.parse(g.observed) - Date.parse(f.observed)) *
                    (g.km - f.km) <=
                    0,
              )
            }
          />
        ))
    : buy
      ? d.purchases
          .filter(
            (p) =>
              (!focus || p.received < p.qty) &&
              matches(title(p) + " " + find(d.vendors, p.vendor)),
          )
          .map((p) => (
            <article key={p.id}>
              <header>
                <b>{title(p)}</b>
                <span>
                  {p.received === p.qty
                    ? "Recebido"
                    : p.approved
                      ? "A receber"
                      : "Em aprovação"}
                </span>
              </header>
              <p>
                {find(d.vendors, p.vendor)} · {date(p.at)}{" "}
                {p.cents != null && " · " + money(p.qty * p.cents)}
              </p>
              <progress
                aria-label="Recebimento"
                value={p.received}
                max={p.qty}
              />{" "}
              {p.received} de {p.qty}
              <p>
                <a {...link("estoque", { "estoque-text": title(p) })}>
                  Conferir saldo no depósito ↗
                </a>
              </p>
              {!p.approved && (p.mine || buyer) ? (
                <p>Aguardando aprovação de outro responsável.</p>
              ) : !p.approved ? (
                <Send
                  body={{ kind: "approve", id: p.id }}
                  label="Aprovar compra"
                />
              ) : (
                (admin || warehouse) &&
                p.qty > p.received && (
                  <Send
                    body={(v) => ({ kind: "receive", id: p.id, qty: +v.qty })}
                    label="Receber"
                  >
                    <label>
                      Unidades recebidas
                      <input
                        required
                        type="number"
                        min="1"
                        max={p.qty - p.received}
                        name="qty"
                      />
                    </label>
                  </Send>
                )
              )}
            </article>
          ))
      : d.balances
          .filter(
            (b) => (!focus || b.qty - b.held < b.minimum) && matches(title(b)),
          )
          .map((b) => (
            <article key={b.item + b.depot}>
              <header>
                <b>{title(b)}</b>
                <span>{b.qty - b.held} disponíveis</span>
              </header>
              <p>
                {b.qty} em estoque · {b.held} reservados · mínimo {b.minimum}
              </p>
              {b.qty - b.held < b.minimum && (
                <a
                  {...link("compras", {
                    "compras-text": title(b),
                    restockItem: b.item,
                    restockDepot: b.depot,
                  })}
                >
                  Abaixo do mínimo · abrir compras
                </a>
              )}
              <History b={b} d={d} admin={admin} />
            </article>
          ));
  return (
    <div className="command">
      <div className="pageHead">
        <div>
          <div className="eyebrow">{me.unit}</div>
          <h1>{fuel ? "Abastecimentos" : buy ? "Compras" : "Estoque"}</h1>
        </div>
        <input
          aria-label="Buscar registros"
          placeholder={
            fuel ? "Placa, fornecedor ou situação" : "Material ou depósito"
          }
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </div>
      {!buyer && !warehouse && <Stats d={d} />}
      <div className="filterRail">
        <span aria-live="polite">{records.length} registros na seleção</span>
        <button aria-pressed={!!focus} onClick={() => toggle(focus ? "" : "1")}>
          {fuel
            ? "Só pendentes"
            : buy
              ? "Recebimento em aberto"
              : "Só abaixo do mínimo"}
        </button>
        {(focus || text) && (
          <button
            onClick={() => {
              toggle("");
              set("");
            }}
          >
            Limpar filtros
          </button>
        )}
      </div>
      <div className="supplies">
        <section className="panel">
          <h2>
            {fuel
              ? "Histórico da frota"
              : buy
                ? "Pedidos e recebimentos"
                : "Posição por depósito"}
          </h2>
          {records.length ? (
            records
          ) : (
            <p>
              {text || focus
                ? "Nenhum resultado para os filtros."
                : fuel
                  ? "Sem abastecimentos nesta filial."
                  : buy
                    ? "Nenhum pedido registrado."
                    : "Cadastre material e depósito para acompanhar saldos."}
            </p>
          )}
        </section>
        <div className="supplyTools">
          {(admin || (buy && buyer) || (!buy && warehouse)) && (
            <section className="panel">
              <h2>
                {fuel
                  ? "Novo abastecimento"
                  : buy
                    ? "Nova solicitação"
                    : "Movimentar estoque"}
              </h2>
              {fuel ? <Refuel d={d} /> : <StockForm d={d} buy={buy} />}
            </section>
          )}
          {fuel ? (
            <section className="panel">
              <h2>Intervalos conciliados</h2>
              <p>
                Entre dois tanques cheios, incluindo parciais e excluindo a
                primeira carga.
              </p>
              {intervals(d.fills)
                .reverse()
                .filter((i) => matches(i.plate))
                .map((i) => (
                  <article key={i.vehicle + i.start}>
                    <b>
                      {i.plate} · {num((i.km * 1000) / i.ml)} km/L
                    </b>
                    <p>
                      {date(i.start)} — {date(i.end)}
                    </p>
                    {num(i.km)} km · R$ {num(i.cents / 100 / i.km)}/km
                  </article>
                ))}
            </section>
          ) : (
            (admin || (buy && buyer)) && (
              <section className="panel">
                <h2>{buy ? "Fornecedores" : "Cadastros"}</h2>
                {buy ? (
                  <Send
                    label="Adicionar fornecedor"
                    body={(v) => ({ kind: "vendor", name: v.name })}
                  >
                    {field("name", "Nome do fornecedor")}
                  </Send>
                ) : (
                  <>
                    <Send
                      label="Adicionar depósito"
                      body={(v) => ({ kind: "depot", name: v.name })}
                    >
                      {field("name", "Nome do depósito")}
                    </Send>
                    <Send
                      label="Adicionar material"
                      body={(v) => ({
                        kind: "item",
                        name: v.name,
                        minimum: +v.minimum,
                        category: v.category,
                      })}
                    >
                      {field("name", "Nome do material")}
                      {pick("category", "Categoria", [
                        { id: "peca", name: "Peça" },
                        { id: "insumo", name: "Insumo" },
                        { id: "produto", name: "Produto" },
                      ])}
                      {field("minimum", "Mínimo por depósito", 1, 0)}
                    </Send>
                  </>
                )}
              </section>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function History({ b, d, admin }: { b: Location; d: Board; admin: boolean }) {
  const [visible, open] = useState(false);
  return (
    <details onToggle={(e) => open(e.currentTarget.open)}>
      <summary>Movimentações e custos</summary>
      {visible && <Entries b={b} d={d} admin={admin} />}
    </details>
  );
}
function Entries({ b, d, admin }: { b: Location; d: Board; admin: boolean }) {
  const canOpenMaintenance = useWork().me.role !== "almoxarife";
  const [page, go] = useState(0);
  const { data, error } = useRead<{ rows: Board["entries"]; more: boolean }>(
    path + "/entries?item=" + b.item + "&depot=" + b.depot + "&page=" + page,
  );
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Consultando histórico…</p>}
      {data?.rows.length === 0 && <p>Sem movimentos nesta página.</p>}
      {data?.rows.map((e) => {
        const o = d.orders.find((o) => o.id === e.work);
        return (
          <div key={e.id}>
            <p>
              {date(e.at)} · {event[e.kind]} · {Math.abs(e.qty || e.held)} un.{" "}
              {e.cents && "× " + money(e.cents)}{" "}
              {o &&
                (canOpenMaintenance ? (
                  <a href={"#/manutencao/" + o.id}>
                    {o.plate} · {o.title}
                  </a>
                ) : (
                  <span>
                    {o.plate} · {o.title}
                  </span>
                ))}
            </p>
            {e.reason ? (
              <small>
                {e.original ? "Estorno" : "Estornado"} · {e.reason}
              </small>
            ) : (
              admin &&
              ["in", "out", "receive", "consume"].includes(e.kind) && (
                <details>
                  <summary>
                    {e.purchase
                      ? "Estornar recebimento"
                      : e.work
                        ? "Estornar material da ordem"
                        : "Estornar lançamento avulso"}
                  </summary>
                  <Action
                    label="Confirmar estorno integral"
                    build={(f) => ({
                      path: path + "/reversals",
                      body: {
                        entry: e.id,
                        reason: f.get("reason"),
                      },
                    })}
                  >
                    <p>
                      O saldo disponível mudará em {-e.qty} un. O histórico
                      original será mantido.
                    </p>
                    <label>
                      Motivo do estorno
                      <input
                        name="reason"
                        required
                        minLength={5}
                        maxLength={300}
                      />
                    </label>
                  </Action>
                </details>
              )
            )}
          </div>
        );
      })}
      {(page > 0 || data?.more) && (
        <nav aria-label="Páginas de movimentos">
          <button disabled={!page} onClick={() => go(page - 1)}>
            Anterior
          </button>{" "}
          {page + 1}{" "}
          <button disabled={!data?.more} onClick={() => go(page + 1)}>
            Próxima
          </button>
        </nav>
      )}
    </>
  );
}
