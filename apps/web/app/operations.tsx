"use client";
import { useRouteFilter } from "./filters";
import { useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  ChevronLeft,
  Plus,
  ArrowUpRight,
  CalendarDays,
  Clock3,
  ClipboardCheck,
  Wrench,
  ContactRound,
  Truck,
} from "lucide-react";
import {
  blocked,
  missing,
  latest,
  type Operations,
  type WorkOrder,
  type Template,
  type Question,
  type Shift,
} from "../../../packages/contracts/operations";
import { can, brl } from "../../../packages/domain";
import { useRead, useWork } from "../lib/context";
import { api, message, navigate } from "../lib/model";
import { discard } from "../lib/offline";

const path = "frota/operations";
const value = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const number = (f: FormData, k: string) =>
  value(f, k) ? Number(value(f, k)) : undefined;
const date = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const labels: Record<string, string> = {
  baixa: "Baixa",
  media: "Média",
  critica: "Crítica",
  ok: "Conforme",
  aberta: "Aberta",
  entrada: "Em pátio",
  execucao: "Em execução",
  revisao: "Em revisão",
  concluida: "Concluída",
  disponivel: "Disponível",
  inativo: "Inativo",
  afastado: "Afastado",
  aprovada: "Aprovada",
  rejeitada: "Rejeitada",
  pre: "Pré-viagem",
  pos: "Pós-viagem",
};
const time = (iso: string, zone: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "short",
  });
const options = (codes: string[]) =>
  codes.map((x) => (
    <option key={x} value={x}>
      {labels[x] ?? x}
    </option>
  ));
function Tag({ code }: { code: string }) {
  return <span className={"opTag " + code}>{labels[code] ?? code}</span>;
}
const adminRoles = ["admin", "gestor_frota"];
function Form({
  children,
  build,
  label,
  done,
  offline = false,
}: {
  children?: ReactNode;
  build: (f: FormData) => object;
  label: string;
  done?: (id: string) => void;
  offline?: boolean;
}) {
  const { me, notice, online, reload, save } = useWork();
  const [error, err] = useState(""),
    [busy, set] = useState(false);
  const intent = useRef<{
    key: string;
    mutationId: string;
    observedAt: string;
  } | null>(null);
  const lock = useRef(false);
  return (
    <form
      className="opForm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (lock.current) return;
        const form = e.currentTarget;
        lock.current = true;
        set(true);
        err("");
        try {
          const body = build(new FormData(form));
          const key = JSON.stringify(body);
          if (intent.current?.key !== key)
            intent.current = {
              key,
              mutationId: crypto.randomUUID(),
              observedAt: new Date().toISOString(),
            };
          const { mutationId, observedAt } = intent.current;
          if (offline) {
            const sent = await save(
              path,
              "POST",
              (body as { shift: string }).shift,
              { ...body, mutationId, observedAt },
            );
            notice(
              sent
                ? "Inspeção registrada"
                : "Inspeção salva no dispositivo. Confira a fila.",
            );
            done?.(mutationId);
          } else {
            const result = await api(
              path,
              "POST",
              { ...body, mutationId },
              me.member,
            );
            notice("Alteração registrada.");
            form.reset();
            done?.(result.id);
            await reload();
          }
          intent.current = null;
        } catch (error) {
          err(message(error));
        } finally {
          lock.current = false;
          set(false);
        }
      }}
    >
      {children}
      {error && (
        <p role="alert" className="opError">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy || (!online && !offline)}>
        {busy ? "Salvando…" : label}
      </button>
    </form>
  );
}
function Empty({ children }: { children: ReactNode }) {
  return <p className="opEmpty">{children}</p>;
}
function Search({
  set,
  label,
  initial,
}: {
  initial?: string;
  set: (s: string) => void;
  label: string;
}) {
  return (
    <input
      type="search"
      aria-label={label}
      defaultValue={initial}
      placeholder={label}
      onChange={(e) => set(e.target.value.toLowerCase().trim())}
    />
  );
}
function Priority() {
  return (
    <label>
      Criticidade
      <select name="severity" defaultValue="media">
        {options(["baixa", "media", "critica"])}
      </select>
    </label>
  );
}
function Vehicles({ d }: { d: Operations }) {
  return (
    <label>
      Veículo
      <select name="vehicle" required defaultValue="">
        <option value="">Selecione a placa</option>
        {d.vehicles.map((v) => (
          <option key={v.id} value={v.id}>
            {v.plate}
          </option>
        ))}
      </select>
    </label>
  );
}
function stats(d: Operations) {
  const open = d.orders.filter((o) => o.status !== "concluida");
  const stopped = new Set(open.filter(blocked).map((o) => o.vehicle)).size;
  const overdue = open.filter((o) => o.scheduled < d.today).length;
  const cost = d.orders.reduce((n, o) => n + (o.cost ?? 0), 0);
  return { open, stopped, overdue, cost };
}
export function OperationsPulse() {
  const { data: d, error } = useRead<Operations>(path);
  const { me } = useWork();
  if (error) return <p role="alert">{error}</p>;
  if (!d || d.offline) return null;
  const { open, stopped, overdue, cost } = stats(d);
  const recent = d.orders
    .filter((o) => o.finished && o.status === "concluida")
    .sort((a, b) => Date.parse(b.finished) - Date.parse(a.finished))
    .slice(0, 3);
  const priorities = open
    .filter((o) => o.severity === "critica" || o.scheduled < d.today)
    .slice(0, 3);
  return (
    <section className="panel pulse" aria-label="Intervenções">
      <a href="#/manutencao">
        <Wrench />
        <div>
          <b>{open.length} ordens pendentes</b>
          <span>
            {overdue} vencidas · {stopped} veículos parados
          </span>
        </div>
      </a>
      {can(me.role, "fleet_admin") && (
        <>
          <a href="#/inspecoes">
            <ClipboardCheck />
            <div>
              <b>{missing(d).length} inspeções a realizar</b>
              <span>
                {
                  open.filter((o) => o.inspection && o.severity === "critica")
                    .length
                }{" "}
                ocorrências críticas em aberto
              </span>
            </div>
          </a>
          <a href="#/motoristas">
            <ContactRound />
            <div>
              <b>
                {
                  d.drivers.filter(
                    (p) =>
                      p.days <= 30 &&
                      p.days >= 0 &&
                      p.availability !== "inativo",
                  ).length
                }{" "}
                CNHs a vencer
              </b>
              <span>
                Próximos 30 dias ·{" "}
                {
                  d.drivers.filter(
                    (p) => p.days < 0 && p.availability !== "inativo",
                  ).length
                }{" "}
                vencidas
              </span>
            </div>
          </a>
        </>
      )}
      <a href="#/manutencao">
        <CalendarDays />
        <div>
          <b>{brl(cost)}</b>
          <span>Manutenção · lançamentos acumulados</span>
        </div>
      </a>
      {can(me.role, "fleet_admin") && d.plans.length > 0 && (
        <a className="opPulseLine" href="#/manutencao/planos">
          <b>Preventivas</b>
          <span>
            {d.plans.filter((p) => p.due).length} no limite ou vencidas ·{" "}
            {d.plans.filter((p) => p.near && !p.due).length} próximas
          </span>
          <ChevronRight />
        </a>
      )}
      {priorities.map((o) => (
        <a key={o.id} className="opPulseLine" href={"#/manutencao/" + o.id}>
          <b>
            {o.plate} · {o.severity === "critica" ? "Crítica" : "Atrasada"}
          </b>
          <span>{o.title}</span>
          <b>{date(o.scheduled)}</b>
        </a>
      ))}
      {!!recent.length && (
        <details className="opPulseLine">
          <summary>Últimas manutenções concluídas</summary>
          {recent.map((o) => (
            <a key={o.id} href={"#/manutencao/" + o.id}>
              <b>{o.plate}</b>
              <span>
                {time(o.finished, me.timezone)} · {o.title}
              </span>
              <b>{brl(o.cost ?? 0)}</b>
            </a>
          ))}
        </details>
      )}
    </section>
  );
}
type Task = { s: Shift; t: Template };
export default function OperationsPage({
  section,
  id,
}: {
  section: string;
  id?: string;
}) {
  const { me, reload, online } = useWork();
  const { data, error } = useRead<Operations>(path);
  const [task, select] = useState<Task>();
  const title =
    section === "motoristas"
      ? "Motoristas"
      : section === "inspecoes"
        ? "Inspeções"
        : "Manutenção";
  return (
    <div className="ops">
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i />
            {me.unit}
          </div>
          <h1>{title}</h1>
        </div>
        <button disabled={!online} onClick={() => void reload()}>
          {online ? "Atualizar" : "Sem rede"}
        </button>
      </div>
      {task && section === "inspecoes" ? (
        <Inspection {...task} done={() => select(undefined)} />
      ) : error ? (
        <p role="alert" className="opError">
          {error}
        </p>
      ) : !data ? (
        <div className="commandWait" role="status">
          Carregando operação…
        </div>
      ) : data.offline && section !== "inspecoes" ? (
        <Empty>Reconecte para consultar esta seção.</Empty>
      ) : section === "motoristas" ? (
        <Drivers d={data} id={id} />
      ) : section === "inspecoes" ? (
        <Checks d={data} select={select} />
      ) : (
        <Maintenance d={data} id={id} />
      )}
    </div>
  );
}

function Drivers({ d, id }: { d: Operations; id?: string }) {
  const { me } = useWork();
  const [q, search] = useState(""),
    [filter, choose] = useState("");
  const [editing, edit] = useState(false);
  const active = (driver: string) =>
    d.shifts.find((s) => s.driver === driver && !s.ended);
  const rows = d.drivers.filter(
    (p) =>
      (p.name + " " + p.category + " " + (active(p.id)?.plate ?? ""))
        .toLowerCase()
        .includes(q) &&
      (!filter ||
        (filter === "alert" ? p.days <= 30 : p.availability === filter)),
  );
  const p =
    id === "novo" ? undefined : (rows.find((r) => r.id === id) ?? rows[0]);
  const shift = p && active(p.id);
  return (
    <>
      <div className="opTools">
        <Search label="Buscar nome, categoria ou placa" set={search} />
        <select
          value={filter}
          aria-label="Filtrar disponibilidade"
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Todos os motoristas</option>
          {options(["disponivel", "afastado", "inativo"])}
          <option value="alert">CNH vencida ou até 30 dias</option>
        </select>
        <button
          aria-pressed={filter === "alert"}
          onClick={() => choose(filter === "alert" ? "" : "alert")}
        >
          CNH até 30 dias ou vencida ·{" "}
          {d.drivers.filter((r) => r.days <= 30).length}
        </button>
        <a className="button primary" href="#/motoristas/novo">
          <Plus size={16} />
          Novo motorista
        </a>
      </div>
      <div className="opSplit">
        <section className="panel opList">
          <h2>Equipe de condução · {rows.length}</h2>
          {rows.map((r) => (
            <a
              key={r.id}
              aria-current={p?.id === r.id}
              href={"#/motoristas/" + r.id}
            >
              <span className="opAvatar">
                {r.name.slice(0, 2).toUpperCase()}
              </span>
              <span>
                <b>{r.name}</b>
                <small>
                  {active(r.id)?.plate ?? labels[r.availability]} · CNH{" "}
                  {r.category}
                </small>
              </span>
              <Tag
                code={
                  r.days < 0
                    ? "Vencida"
                    : r.days <= 30
                      ? "Vence em " + r.days + " d"
                      : active(r.id)
                        ? "Em viagem"
                        : r.availability
                }
              />
            </a>
          ))}
          {!rows.length && (
            <Empty>Cadastre um motorista ou ajuste os filtros.</Empty>
          )}
        </section>
        <section className="panel opDetail" key={p?.id}>
          {id === "novo" || editing ? (
            <>
              <h2>{p ? "Editar motorista" : "Novo motorista"}</h2>
              <Form
                label="Salvar motorista"
                done={(key) => {
                  edit(false);
                  navigate("motoristas/" + key);
                }}
                build={(f) => ({
                  kind: "driver",
                  id: p?.id,
                  version: p?.version,
                  name: value(f, "name"),
                  operator: value(f, "operator") || null,
                  license: value(f, "license") || undefined,
                  category: value(f, "category"),
                  expires: value(f, "expires"),
                  availability: value(f, "availability"),
                })}
              >
                <label>
                  Nome completo
                  <input
                    required
                    name="name"
                    maxLength={160}
                    defaultValue={p?.name}
                  />
                </label>
                <label>
                  Conta de acesso
                  <select name="operator" defaultValue={p?.operator ?? ""}>
                    <option value="">Sem acesso ao app</option>
                    {d.people
                      .filter((x) => x.role === "motorista")
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="opPair">
                  <label>
                    Número da CNH
                    <input
                      name="license"
                      inputMode="numeric"
                      autoComplete="off"
                      required={!p}
                      pattern="[0-9]{11}"
                      placeholder={
                        p ? "Manter final " + p.suffix : "11 dígitos"
                      }
                    />
                  </label>
                  <label>
                    Categoria
                    <select name="category" defaultValue={p?.category ?? "E"}>
                      {options([
                        "A",
                        "B",
                        "C",
                        "D",
                        "E",
                        "AB",
                        "AC",
                        "AD",
                        "AE",
                      ])}
                    </select>
                  </label>
                  <label>
                    Vencimento da CNH
                    <input
                      name="expires"
                      type="date"
                      required
                      defaultValue={p?.expires}
                    />
                  </label>
                  <label>
                    Disponibilidade
                    <select name="availability" defaultValue={p?.availability}>
                      {options(["disponivel", "afastado", "inativo"])}
                    </select>
                  </label>
                </div>
              </Form>
              <a
                className="link"
                href={p ? "#/motoristas/" + p.id : "#/motoristas"}
                onClick={() => edit(false)}
              >
                Cancelar
              </a>
            </>
          ) : p ? (
            <>
              <div className="opTitle">
                <h2>{p.name}</h2>
                <button onClick={() => edit(true)}>Editar</button>
              </div>
              <div className="opBand">
                <b>
                  CNH {p.category} · •••••••{p.suffix}
                </b>
                <p className={p.days <= 30 ? "opError" : ""}>
                  {p.days < 0 ? "Vencida em " : "Válida até "}
                  {date(p.expires)}
                </p>
              </div>
              <h3>Veículo atribuído</h3>
              {shift ? (
                <>
                  <p>
                    {shift.plate} · desde {time(shift.at, me.timezone)}
                  </p>
                  <Form
                    label="Encerrar vínculo"
                    build={() => ({ kind: "release", id: shift.id })}
                  />
                </>
              ) : p.availability === "disponivel" && p.days >= 0 ? (
                <Form
                  label="Atribuir veículo"
                  build={(f) => ({
                    kind: "assign",
                    driver: p.id,
                    vehicle: value(f, "vehicle"),
                  })}
                >
                  <Vehicles
                    d={{
                      ...d,
                      vehicles: d.vehicles.filter(
                        (v) =>
                          !d.shifts.some(
                            (s) => s.vehicle === v.id && !s.ended,
                          ) &&
                          !d.orders.some(
                            (o) => o.vehicle === v.id && blocked(o),
                          ),
                      ),
                    }}
                  />
                </Form>
              ) : (
                <Empty>
                  Regularize a disponibilidade e a CNH antes de atribuir um
                  veículo.
                </Empty>
              )}
              <h3>Histórico operacional</h3>
              <ol className="opTimeline">
                {d.shifts
                  .filter((s) => s.driver === p.id)
                  .map((s) => (
                    <li key={s.id}>
                      <b>
                        {s.plate} · {s.ended ? "Encerrado" : "Em viagem"}
                      </b>
                      <small>
                        {time(s.at, me.timezone)}{" "}
                        {s.ended && " → " + time(s.ended, me.timezone)}
                      </small>
                      <span>
                        {d.checks.filter((c) => c.shift === s.id).length}{" "}
                        inspeções
                      </span>
                    </li>
                  ))}
                {d.history
                  .filter((h) => h.resource === p.id)
                  .map((h) => (
                    <li key={h.at}>
                      Cadastro · {h.name}
                      <small>{time(h.at, me.timezone)}</small>
                    </li>
                  ))}
              </ol>
            </>
          ) : (
            <Empty>Selecione um motorista para visualizar sua escala.</Empty>
          )}
        </section>
      </div>
    </>
  );
}

function TemplateEditor({
  initial,
  close,
}: {
  initial?: Template;
  close: () => void;
}) {
  const [types, set] = useState<string[]>(
    initial?.questions.map((q) => q.type) ?? ["sim"],
  );
  return (
    <section className="panel opDetail">
      <div className="opTitle">
        <h2>{initial ? "Nova versão · " + initial.name : "Novo modelo"}</h2>
        <button onClick={close}>Cancelar</button>
      </div>
      <Form
        label="Publicar versão"
        done={close}
        build={(f) => ({
          kind: "template",
          series: initial?.series,
          version: initial?.version,
          name: value(f, "name"),
          phase: initial?.phase ?? value(f, "phase"),
          questions: types.map((type, i) => ({
            label: value(f, "label" + i),
            type,
            severity: value(f, "level" + i),
            min: number(f, "min" + i),
            max: number(f, "max" + i),
          })),
        })}
      >
        <div className="opPair">
          <label>
            Nome do modelo
            <input required name="name" defaultValue={initial?.name} />
          </label>
          <label>
            Etapa
            <select
              disabled={!!initial}
              name="phase"
              defaultValue={initial?.phase}
            >
              {options(["pre", "pos"])}
            </select>
          </label>
        </div>
        {types.map((type, i) => (
          <fieldset key={i}>
            <legend>Item {i + 1}</legend>
            <div className="opPair">
              <label>
                Pergunta
                <input
                  required
                  name={"label" + i}
                  defaultValue={initial?.questions[i]?.label}
                />
              </label>
              <label>
                Resposta
                <select
                  name={"type" + i}
                  value={type}
                  onChange={(e) =>
                    set(types.map((x, j) => (j === i ? e.target.value : x)))
                  }
                >
                  <option value="sim">Conforme ou falha</option>
                  <option value="numero">Numérica</option>
                  <option value="texto">Texto</option>
                </select>
              </label>
              <label>
                Criticidade da falha
                <select
                  name={"level" + i}
                  defaultValue={initial?.questions[i]?.severity ?? "media"}
                >
                  {options(["baixa", "media", "critica"])}
                </select>
              </label>
              {type === "numero" && (
                <>
                  <label>
                    Mínimo
                    <input
                      name={"min" + i}
                      type="number"
                      step="any"
                      defaultValue={initial?.questions[i]?.min}
                    />
                  </label>
                  <label>
                    Máximo
                    <input
                      name={"max" + i}
                      type="number"
                      step="any"
                      defaultValue={initial?.questions[i]?.max}
                    />
                  </label>
                </>
              )}
            </div>
          </fieldset>
        ))}
        <div className="actions">
          <button
            type="button"
            disabled={types.length >= 40}
            onClick={() => set([...types, "sim"])}
          >
            Adicionar item
          </button>
          {types.length > 1 && (
            <button type="button" onClick={() => set(types.slice(0, -1))}>
              Remover último
            </button>
          )}
        </div>
      </Form>
    </section>
  );
}
function InputAnswer({ q, i }: { q: Question; i: number }) {
  const name = "q" + i;
  return (
    <label>
      {q.label}
      {q.type === "sim" ? (
        <select name={name} required defaultValue="">
          <option value="">Avaliar</option>
          <option value="yes">Conforme</option>
          <option value="no">Falha</option>
        </select>
      ) : (
        <input
          name={name}
          required
          type={q.type === "numero" ? "number" : "text"}
          step="any"
          maxLength={500}
        />
      )}
    </label>
  );
}
function Inspection({
  s,
  t,
  done,
}: {
  s: Shift;
  t: Template;
  done: () => void;
}) {
  const pendingPhoto = useRef<FileReader | null>(null);
  const [photo, set] = useState<string>(),
    [error, err] = useState("");
  return (
    <section className="panel opDetail">
      <div className="opTitle">
        <h2>
          {s.plate} · {t.name} v{t.version}
        </h2>
        <button onClick={done}>Cancelar</button>
      </div>
      <p>
        {s.driver_name} · {labels[t.phase]}
      </p>
      <Form
        offline
        label="Registrar inspeção"
        done={done}
        build={(f) => {
          if (error) throw Error(error);
          return {
            kind: "check",
            shift: s.id,
            template: t.id,
            target: s.vehicle,
            photo,
            issue: value(f, "issue"),
            severity: value(f, "severity"),
            answers: t.questions.map((q, i) =>
              q.type === "sim"
                ? value(f, "q" + i) === "yes"
                : q.type === "numero"
                  ? number(f, "q" + i)
                  : value(f, "q" + i),
            ),
          };
        }}
      >
        {t.questions.map((q, i) => (
          <InputAnswer key={i} q={q} i={i} />
        ))}
        <label>
          Problema mecânico adicional
          <textarea name="issue" maxLength={500} />
        </label>
        <Priority />
        <label>
          Foto privada · até 1 MB
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={(e) => {
              pendingPhoto.current?.abort();
              const file = e.target.files?.[0];
              set(undefined);
              err("");
              if (!file) return;
              if (file.size > 1048576)
                return err("Escolha uma imagem de até 1 MB.");
              const reader = new FileReader();
              pendingPhoto.current = reader;
              err("Aguarde a leitura da imagem.");
              reader.onload = () => {
                set(String(reader.result).split(",")[1]);
                err("");
              };
              reader.onerror = () => err("Não foi possível ler a imagem.");
              reader.readAsDataURL(file);
            }}
          />
        </label>
        {error && <p role="alert">{error}</p>}
      </Form>
    </section>
  );
}
function Evidence({ id }: { id: string }) {
  const { me } = useWork();
  const [photo, set] = useState(""),
    [error, err] = useState("");
  return (
    <>
      {photo ? (
        <img
          className="opPhoto"
          alt="Evidência privada da inspeção"
          src={"data:image/jpeg;base64," + photo}
        />
      ) : (
        <button
          onClick={async () => {
            try {
              set(
                (await api(path + "/photo/" + id, "GET", undefined, me.member))
                  .data,
              );
            } catch (e) {
              err(message(e));
            }
          }}
        >
          Ver foto privada
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
function Checks({
  d,
  select,
}: {
  d: Operations;
  select: (task: Task) => void;
}) {
  const { me, queue, online, sync, reload } = useWork();
  const admin = adminRoles.includes(me.role);
  const [editor, edit] = useState<Template | null>();
  const [q, search] = useRouteFilter("checkPlate"),
    [pending, filter] = useState(false);
  const rows = queue.filter((r) => r.body.kind === "check");
  const tasks = missing(d).filter(
    ({ s, t }) =>
      !rows.some(
        (r) =>
          r.body.shift === s.id &&
          d.templates.some(
            (version) =>
              version.series === t.series && r.body.template === version.id,
          ),
      ),
  );
  const checks = d.checks.filter(
    (c) =>
      (!pending || !c.decision) &&
      JSON.stringify([
        d.shifts.find((s) => s.id === c.shift),
        c.issue,
        c.severity,
      ])
        .toLowerCase()
        .includes(q),
  );
  if (editor !== undefined)
    return (
      <TemplateEditor
        initial={editor ?? undefined}
        close={() => edit(undefined)}
      />
    );

  return (
    <>
      {rows.length > 0 && (
        <section className="panel opDetail">
          <div className="opTitle">
            <h2>Fila local · {rows.length}</h2>
            <button disabled={!online} onClick={() => void sync()}>
              Sincronizar
            </button>
          </div>
          {rows.map((r) => (
            <div key={r.id}>
              {d.shifts.find((s) => s.id === r.body.shift)?.plate} ·{" "}
              {r.error || "Aguardando envio"}
              {r.state !== "pendente" && (
                <button
                  onClick={async () => {
                    if (confirm("Descartar a inspeção local e a foto?")) {
                      await discard(me.member, r.id);
                      await reload();
                    }
                  }}
                >
                  Descartar cópia
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      <div className="opSplit">
        <div>
          <section className="panel opList">
            <h2>A realizar · {tasks.length}</h2>
            {tasks.map(({ s, t }) => (
              <button key={s.id + t.id} onClick={() => select({ s, t })}>
                <ClipboardCheck />
                <span>
                  <b>
                    {s.plate} · {t.name}
                  </b>
                  <small>
                    {s.driver_name} · {labels[t.phase]} · v{t.version}
                  </small>
                </span>
                <ChevronRight />
              </button>
            ))}
            {!tasks.length && (
              <Empty>
                Sem inspeções pendentes. A pré-viagem abre com a atribuição e a
                pós-viagem ao encerrar o vínculo.
              </Empty>
            )}
          </section>
          {admin && online && (
            <section className="panel opList">
              <h2>Modelos publicados</h2>
              {latest(d.templates).map((t) => (
                <button key={t.id} onClick={() => edit(t)}>
                  <span>
                    <b>
                      {t.name} · v{t.version}
                    </b>
                    <small>
                      {labels[t.phase]} · {t.questions.length} itens
                    </small>
                  </span>
                  <span>Revisar</span>
                </button>
              ))}
              <button className="opAdd" onClick={() => edit(null)}>
                <Plus /> Novo modelo
              </button>
            </section>
          )}
        </div>
        <section className="panel opDetail">
          <h2>Histórico de inspeções</h2>
          {!d.offline && (
            <small>
              {checks.length} na seleção ·{" "}
              {checks.filter((c) => !c.decision).length} sem revisão
            </small>
          )}
          {d.offline ? (
            <Empty>Reconecte para revisar o histórico.</Empty>
          ) : (
            <>
              <div className="opTools">
                <Search
                  initial={q}
                  label="Buscar placa, motorista ou falha"
                  set={search}
                />
                <button aria-pressed={pending} onClick={() => filter(!pending)}>
                  Sem revisão
                </button>
              </div>
              {!checks.length && (
                <Empty>Nenhum registro para esta seleção.</Empty>
              )}
              {checks.map((c) => {
                const s = d.shifts.find((s) => s.id === c.shift),
                  t = d.templates.find((t) => t.id === c.template),
                  order = d.orders.find((o) => o.inspection === c.id);
                return (
                  <details key={c.id} className="opRecord">
                    <summary>
                      <span>
                        <b>
                          {s?.plate} · {t?.name} v{t?.version}
                        </b>
                        <small>
                          {s?.driver_name} · {time(c.observed, me.timezone)} ·{" "}
                          {c.decision ?? "Sem revisão"}
                        </small>
                      </span>
                      <Tag code={c.severity} />
                    </summary>
                    {t?.questions.map((item, i) => (
                      <p className="opTitle" key={i}>
                        {item.label}
                        <b>
                          {typeof c.answers[i] === "boolean"
                            ? c.answers[i]
                              ? "Conforme"
                              : "Falha"
                            : c.answers[i]}
                        </b>
                      </p>
                    ))}
                    {c.issue && <p className="opError">{c.issue}</p>}
                    {c.photo && <Evidence id={c.id} />}
                    {order &&
                      (admin ? (
                        <a className="link" href={"#/manutencao/" + order.id}>
                          Abrir ordem <ArrowUpRight size={16} />
                        </a>
                      ) : (
                        <p>Ocorrência · {labels[order.status]}</p>
                      ))}
                    {c.decision ? (
                      <p>
                        {labels[c.decision]} · {c.note}
                      </p>
                    ) : (
                      admin && (
                        <Form
                          label="Confirmar revisão"
                          build={(f) => ({
                            kind: "review",
                            id: c.id,
                            decision: value(f, "decision"),
                            note: value(f, "note"),
                          })}
                        >
                          <label>
                            Decisão
                            <select name="decision">
                              {options(["aprovada", "rejeitada"])}
                            </select>
                          </label>
                          <label>
                            Parecer
                            <input name="note" required maxLength={160} />
                          </label>
                        </Form>
                      )
                    )}
                  </details>
                );
              })}
            </>
          )}
        </section>
      </div>
    </>
  );
}

function Agenda({
  d,
  day,
  choose,
}: {
  d: Operations;
  day: string;
  choose: (s: string) => void;
}) {
  const [offset, move] = useState(0);
  const base = new Date(d.today + "T12:00Z");
  base.setUTCDate(
    base.getUTCDate() - ((base.getUTCDay() + 6) % 7) + 7 * offset,
  );
  return (
    <div className="panel agenda">
      <div className="opTitle">
        <h2>
          <CalendarDays size={18} /> Agenda ·{" "}
          {base.toLocaleDateString("pt-BR", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </h2>
        <div className="actions">
          <button
            aria-label="Semana anterior"
            onClick={() => {
              move(offset - 1);
              choose("");
            }}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            onClick={() => {
              move(0);
              choose("");
            }}
          >
            Hoje
          </button>
          <button
            aria-label="Próxima semana"
            onClick={() => {
              move(offset + 1);
              choose("");
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="opWeek">
        {Array.from({ length: 7 }, (_, i) => {
          const dt = new Date(base.getTime() + 86400000 * i),
            iso = dt.toISOString().slice(0, 10);
          const orders = d.orders.filter(
            (o) => o.scheduled === iso && o.status !== "concluida",
          );
          return (
            <button
              key={iso}
              className={iso === d.today ? "today" : ""}
              aria-pressed={day === iso}
              onClick={() => choose(day === iso ? "" : iso)}
              aria-label={date(iso) + " · " + orders.length + " abertas"}
            >
              <span>
                {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"][i]}
              </span>
              <b>{dt.getUTCDate()}</b>
              <span className="marks">
                {orders.slice(0, 5).map((o) => (
                  <i key={o.id} className={o.severity} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
const stages = ["aberta", "entrada", "execucao", "revisao", "concluida"];
function Order({ o, d }: { o: WorkOrder; d: Operations }) {
  const { me } = useWork();
  const admin = adminRoles.includes(me.role),
    tech = me.role === "tecnico_frota";
  const next = stages[stages.indexOf(o.status) + 1];
  const base = { id: o.id, version: o.version };
  const person = d.people.find((p) => p.id === o.assignee);
  const source = d.checks.find((c) => c.id === o.inspection);
  const stamps = [
    o.at,
    o.entered,
    o.started,
    d.history.find((h) => h.resource === o.id && h.stage === "revisao")?.at,
    o.finished,
  ];
  const history = d.orders.filter((r) => r.vehicle === o.vehicle);
  return (
    <section className="panel opDetail">
      <div className="opTitle">
        <h2>
          {o.plate} · {o.plan ? "Preventiva" : "Corretiva"}
        </h2>
        <Tag code={o.severity} />
      </div>
      <p>{o.title}</p>
      <div className="opBand">
        <b>
          {labels[o.status]} · {date(o.scheduled)}
        </b>
        <p>
          {d.orders.some((r) => r.vehicle === o.vehicle && blocked(r))
            ? "Veículo indisponível"
            : tech
              ? "Sem bloqueio nas suas ordens"
              : "Sem bloqueio de manutenção"}{" "}
          · {person?.name ?? (o.assignee ? "Atribuída" : "Sem responsável")}
        </p>
      </div>
      {source && (
        <details className="opRecord">
          <summary>
            Inspeção de origem · {time(source.observed, me.timezone)}
          </summary>
          <p>{source.issue}</p>
          {source.photo && <Evidence id={source.id} />}
          <a className="link" href="#/inspecoes">
            Revisar inspeções
          </a>
        </details>
      )}
      <ol className="opTimeline">
        {stages.map((s, i) => (
          <li key={s} className={i > stages.indexOf(o.status) ? "future" : ""}>
            <b>{labels[s]}</b>
            {stamps[i] && <small>{time(stamps[i]!, me.timezone)}</small>}
          </li>
        ))}
      </ol>
      {o.report && <p>Serviço executado · {o.report}</p>}
      {admin && next && (
        <Form
          label={o.assignee ? "Reatribuir" : "Atribuir responsável"}
          build={(f) => ({
            ...base,
            kind: "delegate",
            assignee: value(f, "assignee"),
          })}
        >
          <label>
            Responsável
            <select name="assignee" required defaultValue={o.assignee ?? ""}>
              <option value="">Selecione</option>
              {d.people
                .filter((p) => p.role !== "motorista")
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
        </Form>
      )}
      {o.cost !== undefined && (
        <>
          <h3 className="opTitle">
            Peças e serviços <b>{brl(o.cost)}</b>
          </h3>
          {o.lines?.map((line, i) => (
            <p className="opTitle" key={i}>
              {line.qty} × {line.name} ·{" "}
              {line.type === "peca" ? "Peça" : "Serviço"}
              <b>{brl(line.qty * line.cents)}</b>
            </p>
          ))}
          {admin && next && (
            <details className="opRecord">
              <summary>Adicionar custo</summary>
              <Form
                label="Lançar custo"
                build={(f) => ({
                  ...base,
                  kind: "line",
                  name: value(f, "name"),
                  qty: number(f, "qty"),
                  type: value(f, "type"),
                  cents: Math.round(Number(value(f, "unit")) * 100),
                })}
              >
                <label>
                  Tipo de custo
                  <select name="type">
                    <option value="peca">Peça</option>
                    <option value="servico">Serviço</option>
                  </select>
                </label>
                <label>
                  Descrição do custo
                  <input
                    name="name"
                    list="serviceList"
                    required
                    maxLength={160}
                  />
                </label>
                <datalist id="serviceList">
                  {d.services.map((s) => (
                    <option key={s.id} value={s.name} />
                  ))}
                </datalist>
                <div className="opPair">
                  <label>
                    Quantidade
                    <input
                      name="qty"
                      required
                      defaultValue={1}
                      min={1}
                      max={10000}
                      type="number"
                    />
                  </label>
                  <label>
                    Valor unitário (R$)
                    <input
                      name="unit"
                      required
                      min={0}
                      step="0.01"
                      type="number"
                    />
                  </label>
                </div>
              </Form>
            </details>
          )}
        </>
      )}
      {next && o.assignee && (admin || (tech && next !== "concluida")) && (
        <Form
          label={
            [
              "Registrar entrada",
              "Iniciar execução",
              "Enviar para revisão",
              "Concluir manutenção",
            ][stages.indexOf(o.status)]
          }
          build={(f) => ({
            ...base,
            kind: "advance",
            next,
            report: value(f, "report") || undefined,
          })}
        >
          {next === "revisao" && (
            <label>
              Relato técnico
              <textarea name="report" required maxLength={160} />
            </label>
          )}
        </Form>
      )}
      <details className="opRecord">
        <summary>
          Histórico de {o.plate} · {history.length} ordens
        </summary>
        {history.map((r) => (
          <a className="opHistory" key={r.id} href={"#/manutencao/" + r.id}>
            {date(r.scheduled)} · {r.title}
            <small>
              {labels[r.status]} {r.cost !== undefined && brl(r.cost)}
            </small>
          </a>
        ))}
        {o.cost !== undefined && (
          <b>
            Total lançado ·{" "}
            {brl(history.reduce((n, r) => n + (r.cost ?? 0), 0))}
          </b>
        )}
      </details>
    </section>
  );
}
function Plans({ d }: { d: Operations }) {
  return (
    <div className="opSplit">
      <section className="panel opDetail">
        <h2>Catálogo de serviços</h2>
        <Form
          label="Cadastrar serviço"
          build={(f) => ({ kind: "service", name: value(f, "name") })}
        >
          <label>
            Nome do serviço
            <input name="name" required maxLength={160} />
          </label>
        </Form>
        <h3>Plano preventivo</h3>
        {!d.services.length ? (
          <Empty>Cadastre o primeiro serviço para criar uma recorrência.</Empty>
        ) : (
          <Form
            label="Criar plano"
            build={(f) => ({
              kind: "plan",
              vehicle: value(f, "vehicle"),
              service: value(f, "service"),
              km: number(f, "km"),
              days: number(f, "days"),
            })}
          >
            <Vehicles d={d} />
            <label>
              Serviço
              <select name="service">
                {d.services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="opPair">
              <label>
                Intervalo (km)
                <input name="km" type="number" min="1" />
              </label>
              <label>
                Intervalo (dias)
                <input name="days" type="number" min="1" />
              </label>
            </div>
            <p>
              O primeiro limite atingido abre a ordem. O próximo ciclo começa na
              conclusão.
            </p>
          </Form>
        )}
      </section>
      <section className="panel opDetail">
        <div className="opTitle">
          <h2>Próximos serviços</h2>
          <Form label="Verificar agora" build={() => ({ kind: "evaluate" })} />
        </div>
        {!d.plans.length && (
          <Empty>Os planos aparecerão aqui após o cadastro.</Empty>
        )}
        {d.plans.map((p) => (
          <div className="opBand" key={p.id}>
            <div className="opTitle">
              <b>
                {p.plate} · {p.name}
              </b>
              <Tag code={p.due ? "Vencida" : p.near ? "Próxima" : "Em dia"} />
            </div>
            <p>
              Ciclo {p.cycle} ·{" "}
              {[
                p.due_date && date(p.due_date),
                p.due_km && p.due_km.toLocaleString("pt-BR") + " km",
              ]
                .filter(Boolean)
                .join(" ou ")}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
function Maintenance({ d, id }: { d: Operations; id?: string }) {
  const { me } = useWork(),
    admin = adminRoles.includes(me.role);
  const [q, search] = useRouteFilter("maintenancePlate"),
    [late, toggleLate] = useState(false),
    [day, choose] = useState(""),
    [status, set] = useState(""),
    [severity, level] = useState("");
  const { open, stopped, overdue, cost } = stats(d);
  const rows = d.orders.filter(
    (r) =>
      (r.plate + " " + r.title).toLowerCase().includes(q) &&
      (!status || r.status === status) &&
      (!severity || r.severity === severity) &&
      (!day || r.scheduled === day) &&
      (!late || (r.status !== "concluida" && r.scheduled < d.today)),
  );
  const selected = rows.find((o) => o.id === id) ?? rows[0];
  return (
    <>
      {admin && (
        <div className="opTabs">
          <a
            aria-current={id !== "planos" && id !== "nova"}
            href="#/manutencao"
          >
            Ordens
          </a>
          <a href="#/manutencao/planos" aria-current={id === "planos"}>
            Preventivas
          </a>
          <a className="button primary" href="#/manutencao/nova">
            <Plus size={16} />
            Corretiva
          </a>
        </div>
      )}
      {admin && id === "planos" ? (
        <Plans d={d} />
      ) : admin && id === "nova" ? (
        <section className="panel opDetail narrow">
          <h2>Ordem corretiva</h2>
          <Form
            label="Abrir ordem"
            done={(key) => navigate("manutencao/" + key)}
            build={(f) => ({
              kind: "repair",
              vehicle: value(f, "vehicle"),
              title: value(f, "title"),
              severity: value(f, "severity"),
              scheduled: value(f, "scheduled"),
            })}
          >
            <Vehicles d={d} />
            <label>
              Problema identificado
              <textarea name="title" required maxLength={160} />
            </label>
            <Priority />
            <label>
              Data prevista
              <input
                name="scheduled"
                type="date"
                required
                defaultValue={d.today}
              />
            </label>
            <p>
              Uma ocorrência crítica bloqueia novas atribuições de veículo
              imediatamente.
            </p>
          </Form>
        </section>
      ) : (
        <>
          <section className="opNumbers" aria-label="Resumo de manutenção">
            <div>
              <span>Pendentes</span>
              <b>{open.length}</b>
            </div>
            <div>
              <span>Vencidas</span>
              <b>{overdue}</b>
            </div>
            <div>
              <span>Indisponíveis</span>
              <b>{stopped}</b>
            </div>
            {admin && (
              <div>
                <span>Preventivas próximas</span>
                <b>{d.plans.filter((p) => p.near && !p.due).length}</b>
              </div>
            )}
            {me.role !== "tecnico_frota" && (
              <div>
                <span>Total lançado</span>
                <b>{brl(cost)}</b>
              </div>
            )}
          </section>
          <Agenda d={d} day={day} choose={choose} />
          <div className="opTools orderFilters">
            <Search initial={q} set={search} label="Buscar placa ou serviço" />
            <button aria-pressed={late} onClick={() => toggleLate(!late)}>
              Só vencidas
            </button>
            <select
              aria-label="Etapa da manutenção"
              onChange={(e) => set(e.target.value)}
            >
              <option value="">Etapa</option>
              {options(stages)}
            </select>
            <select
              aria-label="Prioridade"
              onChange={(e) => level(e.target.value)}
            >
              <option value="">Prioridade</option>
              {options(["critica", "media", "baixa"])}
            </select>
            {day && <button onClick={() => choose("")}>Limpar data</button>}
          </div>
          <div className="opSplit">
            <section className="panel opList">
              <h2>Ordens internas · {rows.length}</h2>
              {!rows.length && (
                <Empty>
                  {d.orders.length
                    ? "Nenhuma ordem para os filtros selecionados."
                    : "Sem ordens disponíveis. As corretivas e preventivas aparecerão aqui."}
                </Empty>
              )}
              {rows.map((o) => (
                <a
                  key={o.id}
                  href={"#/manutencao/" + o.id}
                  aria-current={selected?.id === o.id}
                >
                  <span>
                    <b>
                      <Truck size={15} /> {o.plate} · {labels[o.status]}
                    </b>
                    <small>{o.title}</small>
                    <small>
                      <Clock3 size={13} /> {date(o.scheduled)} ·{" "}
                      {o.plan
                        ? "Preventiva"
                        : o.inspection
                          ? "Inspeção"
                          : "Corretiva"}
                    </small>
                  </span>
                  <Tag code={o.severity} />
                </a>
              ))}
            </section>
            {selected ? (
              <Order o={selected} d={d} key={selected.id + selected.version} />
            ) : (
              <section className="panel opDetail">
                <Wrench />
                <h2>Detalhes da ordem</h2>
                <Empty>Selecione uma ordem para acompanhar a execução.</Empty>
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
