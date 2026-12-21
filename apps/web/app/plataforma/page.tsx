"use client";
import {live,liveEmail} from "../../lib/live";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Building2,
  Layers3,
  BookOpenCheck,
  History,
  LogOut,
  Plus,
  ArrowUpRight,
  SunMoon,
  ShieldCheck,
  Activity,
} from "lucide-react";
import { Requests } from "./requests";
import { Retention, type RetentionBoard } from "./retention";
import { Inbox } from "lucide-react";
import { Brand } from "../../../../packages/ui";
import { api, message, ApiError } from "../../lib/model";
import "./control.css";
type Named = { id: string; name: string };
type Unit = Named & { active: boolean; tenant: string };
type Plan = Named & {
  version: number;
  monthly_cents: number | null;
  trial_days: number;
  capacity: number;
  intelligence: boolean;
};
type Client = Named & {
  status: string;
  revision: number;
  slug: string;
  used: number;
  eligible: boolean;
  plan: string;
  trial_end: string;
};
type Invite = {
  id: string;
  email: string;
  expires_at: string;
  redeemed_at: string;
};
type Board = {
  plans: Plan[];
  clients: Client[];
  units: Unit[];
  brands: Named[];
  models: Named[];
  queue: (Named & { kind: string; brand: string })[];
  grants: {
    id: string;
    tenant: string;
    branch: string;
    reason: string;
    expires_at: string;
  }[];
  events: (Named & {
    kind: string;
    email: string;
    at: string;
    detail: Record<string, string>;
    result: { previous?: { status: string; plan: string } };
  })[];
  retention: RetentionBoard;
  operations: {
    source:"worker"|"cron"; checked:string; success:string|null; failures:number; late:boolean;
    outboxFailed:number; outboxLate:number; alertsFailed:number; alertsLate:number; retention:string;
  };
};
function Operations({report:r,refresh}:{report:Board["operations"];refresh:()=>void}){
  const stamp=(date:string)=>new Date(date).toLocaleString("pt-BR");
  const problems=[
    r.late && (r.success?"Processamento atrasado.":"Nenhum ciclo concluído registrado."),
    r.failures>0 && `${r.failures} ciclo(s) consecutivo(s) com falha.`,
    (r.outboxFailed+r.outboxLate)>0 && "Confira a fila de integração antes de reenviar.",
    (r.alertsFailed+r.alertsLate)>0 && "Verifique o processamento dos alertas.",
    ["falha","atrasada"].includes(r.retention) && "Confira a última execução na aba Retenção.",
  ].filter(Boolean);
  return <section className="panel formPanel">
    <div className="biSplit">
      <h2>Saúde da operação</h2>
      <button type="button" onClick={refresh}>Atualizar indicadores</button>
    </div>
    <p>{r.source==="cron"?"Cron diário · tolerância de 26 h":"Worker local · tolerância de 5 min"} · Consulta: {stamp(r.checked)}</p>
    <p>Último ciclo concluído: {r.success?stamp(r.success):"sem registro"}</p>
    <div className="meter">
      {Object.entries({"Integrações com falha":r.outboxFailed,"Integrações atrasadas":r.outboxLate,
        "Alertas com falha":r.alertsFailed,"Alertas atrasados":r.alertsLate}).map(([name,n])=>
        <div key={name}><small>{name}</small><strong>{n}</strong></div>)}
    </div>
    <p>Retenção: {r.retention==="rascunho"?"sem política aprovada · expurgo inativo":r.retention}</p>
    {problems.length?<ul role="alert">{problems.map(p=><li key={String(p)}>{p}</li>)}</ul>:<p role="status">Nenhum alerta operacional nesta consulta.</p>}
  </section>;
}
const tabs = [
  ["Transportadoras", Building2],
  ["Planos", Layers3],
  ["Catálogo", BookOpenCheck],
  ["Auditoria", History],
  ["Comercial", Inbox],
  ["Retenção", ShieldCheck],
  ["Operação", Activity],
] as const;
const labels: Record<string, string> = {
  demoRead: "Consulta comercial",
  avaliacao: "Avaliação",
  ativa: "Ativa",
  suspensa: "Suspensa",
  encerrada: "Encerrada",
  brands: "Marca",
  models: "Modelo",
  sizes: "Medida",
  retreaders: "Recapadora",
  create: "Cliente cadastrado",
  unit: "Filial criada",
  unitState: "Estado da filial",
  contract: "Contrato atualizado",
  invite: "Convite reemitido",
  cancel: "Convite revogado",
  diagnosis: "Diagnóstico de suporte",
  moderate: "Moderação",
  publish: "Publicação",
  plan: "Versão de plano",
  retentionNewDraft: "Rascunho de retenção",
  retentionSaveDraft: "Rascunho de retenção atualizado",
  retentionApprove: "Política de retenção aprovada",
  retentionHold: "Bloqueio de retenção",
  retentionRelease: "Bloqueio de retenção liberado",
  retentionRun: "Execução de retenção",
};
const date = (v: string) =>
  new Date(v).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
const title = (p: Plan) => p.name + " · v" + p.version;
const status = (c: Client) =>
  !c.plan
    ? "Legado"
    : c.status === "avaliacao" && !c.eligible
      ? "Expirada"
      : labels[c.status];
const reason = (
  <label>
    Justificativa
    <input name="reason" required minLength={8} maxLength={240} />
  </label>
);
const email = (
  <label>
    E-mail do responsável
    <input type="email" name="email" required />
  </label>
);
const send = (label: string) => <button className="primary">{label}</button>;
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
}
export default function Control() {
  const [board, set] = useState<Board>(),
    [ready, loaded] = useState(false),
    [error, fail] = useState(""),
    [notice, tell] = useState(""),
    [busy, wait] = useState(false),
    [tab, choose] = useState(0),
    [selected, pick] = useState(""),
    [search, query] = useState(""),
    [catalogSearch, searchCatalog] = useState(""),
    [filter, change] = useState(""),
    [order, sort] = useState(false),
    [page, go] = useState(0),
    [kind, category] = useState("brands"),
    [link, show] = useState(""),
    [invitations, list] = useState<Record<string, Invite[]>>({});
  function reset() {
    show("");
    tell("");
    fail("");
    list({});
  }
  function denied(e: unknown) {
    if (e instanceof ApiError && e.status === 401) {
      set(undefined);
      query("");
      searchCatalog("");
      change("");
      reset();
    }
    fail(message(e));
  }
  async function read(n = 0, releases = 0) {
    const b = await api<Board>(`platform?page=${n}&releases=${releases}`);
    set(b);
    go(n);
  }
  useEffect(() => {
    document.documentElement.dataset.theme =
      localStorage.getItem("syswork-theme") || "light";
    void read()
      .catch((e) => {
        if (!(e instanceof ApiError && e.status === 401)) fail(message(e));
      })
      .finally(() => loaded(true));
  }, []);
  async function command(data: object, path = "platform") {
    if (busy) return;
    reset();
    wait(true);
    try {
      const r = await api(
        path,
        "POST",
        path === "platform"
          ? { ...data, mutationId: crypto.randomUUID() }
          : data,
      );
      if (path.endsWith("logout")) {
        query("");
        searchCatalog("");
        change("");
        set(undefined);
        pick("");
        choose(0);
        return;
      }
      if (r.token)
        show(
          location.origin +
            "/#/convite?" +
            new URLSearchParams({
              tenant: r.tenant,
              branch: r.branch,
              token: r.token,
            }),
        );
      if (r.tenant) pick(r.tenant);
      if (path === "platform")
        tell(
          r.counts
            ? "Conflitos em aberto · " +
                r.counts.conflicts +
                " / Automações com falha do autorizador · " +
                r.counts.failures
            : "Alteração registrada na auditoria.",
        );
      await read();
    } catch (e) {
      denied(e);
    } finally {
      wait(false);
    }
  }
  const alerts = (
    <>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {link && (
        <div className="panel">
          <label>
            Convite pessoal · copie agora e envie por canal privado. Válido por
            24 horas.
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
          <button onClick={() => show("")}>Ocultar</button>
        </div>
      )}
    </>
  );
  if (!board)
    return (
      <main className="controlGate">
        <section className="panel">
          <Brand />
          <div className="eyebrow">Administração interna</div>
          <h1>Console Syswork{live && " · Dados sintéticos"}</h1>
          {ready ? (
            <form onSubmit={(e) => {
              const credentials = fields(e);
              credentials.email = liveEmail(credentials.email, true);
              void command(credentials, "platform/login");
            }}>
              <label>
                {live ? "Usuário ou e-mail · Live" : "E-mail interno"}
                <input
                  type={live ? "text" : "email"}
                  name="email"
                  autoComplete="username"
                  required
                />
              </label>
              <label>
                Senha
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                Código de uso único
                <input
                  type="password"
                  name="code"
                  autoComplete="one-time-code"
                  required
                />
              </label>
              {alerts}
              <button className="primary" disabled={busy}>
                Acessar console
              </button>
              <a href="/">Entrar como cliente</a>
            </form>
          ) : (
            <p role="status">Verificando acesso…</p>
          )}
        </section>
      </main>
    );
  const { plans, clients, units, events, grants, queue } = board;
  const plan = (id: string) => plans.find((p) => p.id === id);
  const options = plans.map((p) => (
    <option value={p.id} key={p.id}>
      {title(p)} · até {p.capacity}
    </option>
  ));
  const shown = clients
    .filter(
      (c) =>
        (c.name + " " + c.slug)
          .toLowerCase()
          .includes(search.toLowerCase().trim()) &&
        (!filter || status(c) === filter),
    )
    .sort((a, b) =>
      order ? b.used - a.used : a.name.localeCompare(b.name, "pt-BR"),
    );
  const c = clients.find((x) => x.id === selected);
  function form(body: ReactNode, build: (v: Record<string, string>) => object) {
    return <form onSubmit={(e) => void command(build(fields(e)))}>{body}</form>;
  }
  const unit = (b: Unit) => (
    <details key={b.id}>
      <summary>
        {b.name} · {b.active ? "Ativa" : "Suspensa"}
      </summary>
      {form(
        <>
          {reason}
          {send(b.active ? "Suspender filial" : "Reativar filial")}
        </>,
        (v) => ({
          ...v,
          kind: "unitState",
          branch: b.id,
          tenant: b.tenant,
          active: !b.active,
        }),
      )}
      <button
        onClick={async () => {
          try {
            const rows = await api(
              "platform/invitations/" + b.tenant + "/" + b.id,
            );
            list((x) => ({ ...x, [b.id]: rows }));
          } catch (e) {
            denied(e);
          }
        }}
      >
        Consultar convites
      </button>
      {invitations[b.id]?.length === 0 && (
        <p>Sem convites emitidos pelo console.</p>
      )}
      {invitations[b.id]?.map((i, index) => (
        <section key={i.id}>
          <p>
            {i.email} ·{" "}
            {i.redeemed_at
              ? "Aceito"
              : Date.parse(i.expires_at) > Date.now()
                ? "Até " + date(i.expires_at)
                : "Expirado ou cancelado"}
          </p>
          {!i.redeemed_at && index === 0 && (
            <>
              <button
                onClick={() =>
                  command({
                    kind: "invite",
                    email: i.email,
                    branch: b.id,
                    tenant: b.tenant,
                  })
                }
              >
                Reemitir e invalidar anterior
              </button>
              {Date.parse(i.expires_at) > Date.now() && (
                <button
                  onClick={() =>
                    command({
                      kind: "cancel",
                      branch: b.id,
                      tenant: b.tenant,
                      id: i.id,
                    })
                  }
                >
                  Cancelar convite
                </button>
              )}
            </>
          )}
        </section>
      ))}
    </details>
  );
  return (
    <main className="console">
      <header>
        <Brand />
        <span>Plataforma</span>
        <div className="grow" />
        <button
          aria-label="Alternar tema"
          onClick={() => {
            const t =
              document.documentElement.dataset.theme === "dark"
                ? "light"
                : "dark";
            document.documentElement.dataset.theme = t;
            localStorage.setItem("syswork-theme", t);
          }}
        >
          <SunMoon size={17} />
        </button>
        <button onClick={() => command({}, "platform/logout")}>
          <LogOut size={15} /> Sair
        </button>
      </header>
      <div className="bi">
        <nav aria-label="Administração">
          {tabs.map(([name, Icon], i) => (
            <button
              key={name}
              aria-pressed={tab === i}
              onClick={() => {
                reset();
                choose(i);
              }}
            >
              <Icon size={16} />
              {name}
            </button>
          ))}
        </nav>
        <div className="biSplit">
          <h1>{tabs[tab][0]}</h1>
          <span className="simulation">
            <ShieldCheck size={15} /> Simulação comercial · sem cobranças
          </span>
        </div>
        {alerts}
        <fieldset disabled={busy} key={tab}>
          {tab === 4 && <Requests />}
          {tab === 6 && <Operations report={board.operations} refresh={()=>read(page).catch(denied)} />}
          {tab === 5 && (
            <Retention
              data={board.retention}
              releases={(index) => {
                wait(true);
                void read(page,index).catch(denied).finally(()=>wait(false));
              }}
              tenants={clients}
              busy={busy}
              command={(data) => command(data)}
            />
          )}
          {tab === 0 && (
            <>
              <div className="meter">
                {[
                  ["Organizações", clients.length],
                  ["Filiais ativas", units.filter((x) => x.active).length],
                  ["Veículos ativos", clients.reduce((n, x) => n + x.used, 0)],
                  [
                    "Em avaliação",
                    clients.filter((x) => status(x) === "Avaliação").length,
                  ],
                ].map(([label, n]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{n}</strong>
                  </div>
                ))}
              </div>
              <div className="workbench">
                <section className="panel">
                  <div className="biSplit">
                    <input
                      aria-label="Buscar cliente"
                      placeholder="Nome ou identificador"
                      value={search}
                      onChange={(e) => query(e.target.value)}
                    />
                    <select
                      aria-label="Situação"
                      value={filter}
                      onChange={(e) => change(e.target.value)}
                    >
                      <option value="">Todas as situações</option>
                      {[...new Set(clients.map(status))].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </div>
                  <p className="consoleCount" role="status">
                    {shown.length} de {clients.length} transportadoras
                    {(search || filter) && (
                      <button
                        onClick={() => {
                          query("");
                          change("");
                        }}
                      >
                        Limpar filtros
                      </button>
                    )}
                  </p>
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Cliente</th>
                          <th>Contrato</th>
                          <th aria-sort={order ? "descending" : "none"}>
                            <button onClick={() => sort(!order)}>
                              Frota {order ? "↓" : "↕"}
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {shown.map((x) => (
                          <tr key={x.id} data-active={x === c}>
                            <td>
                              <button
                                onClick={() => {
                                  reset();
                                  pick(x.id);
                                }}
                              >
                                {x.name}
                                <ArrowUpRight size={14} />
                              </button>
                              <small>{x.slug}</small>
                            </td>
                            <td>
                              {status(x)}
                              <small>
                                {plan(x.plan)?.name ?? "Sem contrato"}
                              </small>
                            </td>
                            <td>
                              {x.used}
                              {plan(x.plan) && (
                                <>
                                  {" "}
                                  / {plan(x.plan)?.capacity}
                                  <progress
                                    aria-label={"Uso de " + x.name}
                                    value={x.used}
                                    max={plan(x.plan)?.capacity}
                                  />
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!shown.length && <p>Nenhum cliente encontrado.</p>}
                </section>
                <section className="panel" key={selected}>
                  {c ? (
                    <>
                      <div className="biSplit">
                        <h2>{c.name}</h2>
                        <button
                          onClick={() => {
                            reset();
                            pick("");
                          }}
                        >
                          <Plus size={15} />
                          Novo cliente
                        </button>
                      </div>
                      <p>
                        {status(c)}{" "}
                        {c.status === "avaliacao" &&
                          c.trial_end &&
                          "até " + date(c.trial_end)}
                      </p>
                      {plans.length > 0 && c.status !== "encerrada" && (
                        <details key={c.revision}>
                          <summary>
                            {c.plan
                              ? "Alterar contrato"
                              : "Vincular plano ativo"}
                          </summary>
                          {form(
                            <>
                              <label>
                                Versão
                                <select name="plan" defaultValue={c.plan}>
                                  {options}
                                </select>
                              </label>
                              <label>
                                Situação
                                <select
                                  name="status"
                                  defaultValue={c.status || "ativa"}
                                >
                                  {[
                                    ...(c.status === "avaliacao"
                                      ? ["avaliacao"]
                                      : []),
                                    "ativa",
                                    "suspensa",
                                    "encerrada",
                                  ].map((k) => (
                                    <option key={k} value={k}>
                                      {labels[k]}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              {reason}
                              <small>
                                Encerrar é definitivo. Suspender revoga as
                                sessões.
                              </small>
                              {send("Confirmar alteração")}
                            </>,
                            (v) => ({
                              ...v,
                              kind: "contract",
                              tenant: c.id,
                              revision: c.revision ?? 0,
                            }),
                          )}
                        </details>
                      )}
                      <h3>Filiais</h3>
                      {units
                        .filter((b) => b.tenant === c.id)
                        .map((b) =>
                          c.plan ? unit(b) : <p key={b.id}>{b.name}</p>,
                        )}
                      {c.plan && c.eligible && (
                        <details>
                          <summary>Nova filial</summary>
                          {form(
                            <>
                              <label>
                                Nome
                                <input name="name" required />
                              </label>
                              {email}
                              <small>
                                Use um administrador ativo da empresa.
                              </small>
                              {send("Criar e convidar")}
                            </>,
                            (v) => ({ ...v, kind: "unit", tenant: c.id }),
                          )}
                        </details>
                      )}
                      <h3>Suporte autorizado</h3>
                      {!grants.some((g) => g.tenant === c.id) && (
                        <p>Nenhuma autorização ativa.</p>
                      )}
                      {grants
                        .filter((g) => g.tenant === c.id)
                        .map((g) => (
                          <section key={g.id}>
                            <p>
                              {units.find((b) => b.id === g.branch)?.name} · até{" "}
                              {date(g.expires_at)} · {g.reason}
                            </p>
                            {form(
                              <>
                                {reason}
                                {send("Consultar contadores")}
                              </>,
                              (v) => ({
                                ...v,
                                kind: "diagnosis",
                                grant: g.id,
                                tenant: c.id,
                              }),
                            )}
                          </section>
                        ))}
                    </>
                  ) : (
                    <>
                      <h2>Ativar transportadora</h2>
                      {plans.length ? (
                        form(
                          <>
                            <label>
                              Razão social
                              <input name="name" required />
                            </label>
                            <label>
                              Identificador
                              <input
                                name="slug"
                                placeholder="rota-norte"
                                required
                              />
                            </label>
                            <label>
                              Primeira filial
                              <input name="unit" required />
                            </label>
                            {email}
                            <label>
                              Plano<select name="plan">{options}</select>
                            </label>
                            {send("Criar e gerar convite")}
                          </>,
                          (v) => ({ ...v, kind: "create" }),
                        )
                      ) : (
                        <p>
                          Crie uma faixa em{" "}
                          <button onClick={() => choose(1)}>Planos</button> para
                          começar.
                        </p>
                      )}
                    </>
                  )}
                </section>
              </div>
            </>
          )}
          {tab === 1 && (
            <div className="workbench">
              <section className="panel">
                <h2>Condições comerciais</h2>
                {!plans.length && <p>Nenhuma faixa cadastrada.</p>}
                {plans.map((p) => (
                  <article key={p.id}>
                    <strong>{title(p)}</strong>
                    <p>
                      {p.capacity} veículos · {p.trial_days} dias de avaliação ·{" "}
                      {p.intelligence ? "com" : "sem"} Intelligence
                    </p>
                    {p.monthly_cents === null
                      ? "Mensalidade a definir"
                      : (p.monthly_cents / 100).toLocaleString("pt-BR", {
                          style: "currency",
                          currency: "BRL",
                        }) + " / mês"}
                  </article>
                ))}
              </section>
              <section className="panel">
                <h2>Nova versão</h2>
                <p>
                  Repita o nome para versionar. Contratos existentes mantêm sua
                  versão.
                </p>
                {form(
                  <>
                    <label>
                      Nome da faixa
                      <input name="name" required />
                    </label>
                    <label>
                      Veículos ativos
                      <input type="number" min="1" name="capacity" required />
                    </label>
                    <label>
                      Avaliação em dias
                      <input
                        type="number"
                        name="days"
                        required
                        min="0"
                        max="90"
                      />
                    </label>
                    <label>
                      Mensalidade simulada em R$
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        name="monthly"
                        placeholder="A definir"
                      />
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        name="intelligence"
                        defaultChecked
                      />{" "}
                      Intelligence e relatórios
                    </label>
                    {send("Salvar versão")}
                  </>,
                  (v) => ({
                    ...v,
                    kind: "plan",
                    capacity: +v.capacity,
                    days: +v.days,
                    monthly: v.monthly ? Math.round(+v.monthly * 100) : null,
                    intelligence: !!v.intelligence,
                  }),
                )}
              </section>
            </div>
          )}
          {tab === 2 && (
            <div className="workbench">
              <section className="panel">
                <details>
                  <summary>
                    Catálogo publicado · {board.brands.length} marcas e{" "}
                    {board.models.length} modelos
                  </summary>
                  <input
                    placeholder="Buscar marca ou modelo"
                    aria-label="Buscar marca ou modelo"
                    value={catalogSearch}
                    onChange={(e) => searchCatalog(e.target.value)}
                  />
                  {board.models
                    .filter((m) =>
                      m.name
                        .toLowerCase()
                        .includes(catalogSearch.trim().toLowerCase()),
                    )
                    .map((m) => (
                      <p key={m.id}>{m.name}</p>
                    ))}
                </details>
                <h2>Sugestões em análise</h2>
                {queue.length === 0 && <p>Sem sugestões pendentes.</p>}
                {queue.map((q) => (
                  <article key={q.id}>
                    <strong>
                      {labels[q.kind]} · {q.brand} {q.name}
                    </strong>
                    {form(
                      <>
                        {reason}
                        <label>
                          Decisão
                          <select name="decision" required defaultValue="">
                            <option value="">Selecione</option>
                            <option value="approve">Publicar</option>
                            <option value="reject">Recusar</option>
                          </select>
                        </label>
                        {send("Confirmar decisão")}
                      </>,
                      (v) => ({
                        kind: "moderate",
                        id: q.id,
                        approve: v.decision === "approve",
                        reason: v.reason,
                      }),
                    )}
                  </article>
                ))}
              </section>
              <section className="panel">
                <h2>Publicar no catálogo</h2>
                {form(
                  <>
                    <label>
                      Especificação
                      <select
                        value={kind}
                        onChange={(e) => category(e.target.value)}
                      >
                        {["brands", "models", "sizes", "retreaders"].map(
                          (k) => (
                            <option key={k} value={k}>
                              {labels[k]}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    {kind === "models" && (
                      <label>
                        Marca
                        <select name="brand" required>
                          {board.brands.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Nome ou medida
                      <input name="name" required />
                    </label>
                    {send("Publicar")}
                  </>,
                  (v) => ({ ...v, kind: "publish", category: kind }),
                )}
              </section>
            </div>
          )}
          {tab === 3 && (
            <section className="panel">
              {!events.length && <p>Sem alterações nesta página.</p>}
              {events.map((e) => (
                <article key={e.id}>
                  <div className="biSplit">
                    <strong>
                      {labels[e.kind]} · {e.name || e.detail.name}
                    </strong>
                    <small>
                      {date(e.at)} · {e.email}
                    </small>
                  </div>
                  {e.detail.reason && <p>{e.detail.reason}</p>}
                  {e.result.previous && (
                    <small>
                      {labels[e.result.previous.status]} ·{" "}
                      {plan(e.result.previous.plan)?.name} →{" "}
                      {labels[e.detail.status]} ·{" "}
                      {plan(e.detail.plan) && title(plan(e.detail.plan)!)}
                    </small>
                  )}
                </article>
              ))}
              <button
                disabled={!page}
                onClick={() => read(page - 1).catch(denied)}
              >
                Anterior
              </button>{" "}
              {page + 1}{" "}
              <button
                disabled={events.length < 25}
                onClick={() => read(page + 1).catch(denied)}
              >
                Próxima
              </button>
            </section>
          )}
        </fieldset>
      </div>
    </main>
  );
}
