"use client";
import { useEffect, useState } from "react";
import { Bell, Check, RotateCw, SlidersHorizontal } from "lucide-react";
import { useWork } from "../lib/context";
import { api, message } from "../lib/model";
import {
  categories,
  type Rules,
  type Inbox,
} from "../../../packages/intelligence/contracts";
import { dateTime } from "./fleet-shared";
function guidance(r: Rules): Record<keyof typeof categories, string> {
  const mm = (value: number) => (value / 10).toLocaleString("pt-BR") + " mm";
  return {
    groove: `Último mínimo da vida abaixo de ${mm(r.groove)}. Confira o pneu no pátio. Seu limite pessoal pode ser mais conservador que o mapa.`,
    pressure:
      r.psi === null
        ? "Confira a leitura e a regra de pressão vigente."
        : `Última leitura abaixo de ${r.psi} psi. Repita a medição e consulte a especificação do veículo. Uma leitura não comprova vazamento.`,
    wear: `Diferença entre os extremos da mesma leitura de pelo menos ${mm(r.spread)}. Repita os três pontos antes de investigar a causa.`,
    service: `Confira a agenda e o hodômetro. A regra considera vencimento por km ou janela de ${r.days} dias. Um prazo não confirma falha mecânica.`,
    check:
      "Não há envio correspondente ao modelo e turno. Confira pendências offline antes de solicitar nova inspeção.",
    license: `Data cadastrada vencida ou dentro de ${r.days} dias. Verifique se existe renovação ainda não registrada.`,
    fuel: `Queda de pelo menos ${r.drop}% com três ou mais intervalos anteriores. Confira carga, rota e registros antes de atribuir uma causa.`,
    stock:
      "Saldo disponível abaixo do mínimo após reservas. Confira compras em aberto antes de pedir reposição.",
    cost: "O valor aguarda decisão e fica fora do CPK. Revise a evidência e a autoria antes de decidir.",
    sync: "A leitura aguarda conferência. Compare a versão e a posição de coleta com o histórico antes de corrigir.",
    purchase:
      "Pedido de outro responsável ainda sem aprovação. Confira saldo, preço e necessidade antes de decidir.",
  };
}
export default function Signals() {
  const { me, revision } = useWork(),
    [priority, limit] = useState(0),
    [history, past] = useState(false),
    [page, go] = useState(0),
    [seq, reload] = useState(0),
    [data, show] = useState<Inbox>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [settings, edit] = useState(false);
  useEffect(() => {
    let alive = true;
    show(undefined);
    fail("");
    async function read() {
      if (!history && !page)
        await api(
          "frota/signals",
          "POST",
          { action: "evaluate", mutationId: crypto.randomUUID() },
          me.member,
        );
      const result = await api<Inbox>(
        "frota/signals?history=" + Number(history) + "&page=" + page,
        "GET",
        undefined,
        me.member,
      );
      if (alive) show(result);
    }
    void read().catch((e) => {
      if (alive) fail(message(e));
    });
    return () => {
      alive = false;
    };
  }, [history, page, seq, me.member, revision]);
  async function command(body: object) {
    wait(true);
    fail("");
    try {
      await api(
        "frota/signals",
        "POST",
        { ...body, mutationId: crypto.randomUUID() },
        me.member,
      );
      edit(false);
      reload((x) => x + 1);
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="bi">
      <div className="biSplit">
        <div>
          <div className="eyebrow">
            {me.unit} · {me.name}
          </div>
          <h1>Central de alertas</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => edit(!settings)} aria-expanded={settings}>
            <SlidersHorizontal size={16} />
            Minhas regras
          </button>
          <button
            disabled={busy}
            onClick={() => {
              past(false);
              go(0);
              reload((x) => x + 1);
            }}
          >
            <RotateCw size={16} />
            Reavaliar
          </button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Conferindo condições da filial…</p>}
      {data?.job && (
        <p role="status">
          Automação ·{" "}
          {data.job.last_success
            ? "última execução em " +
              dateTime(data.job.last_success, me.timezone)
            : "aguardando primeira execução"}
          {data.job.failures > 0 &&
            " · " +
              data.job.failures +
              " falha(s) seguidas. Nova tentativa a partir de " +
              dateTime(data.job.due, me.timezone)}
        </p>
      )}
      {settings && data && me.role === "admin" && (
        <details className="panel">
          <summary>Destinatários desta filial</summary>
          <p>
            Aplicado na próxima avaliação de cada pessoa. As preferências
            individuais continuam valendo.
          </p>
          {Object.entries(categories).map(([code, label]) => (
            <form
              className="biSplit"
              key={code}
              onSubmit={(e) => {
                e.preventDefault();
                void command({
                  action: "route",
                  code,
                  destination: new FormData(e.currentTarget).get("destination"),
                });
              }}
            >
              <label>
                {label}
                <select
                  name="destination"
                  defaultValue={
                    data.routes.find((x) => x.code === code)?.destination ??
                    "todos"
                  }
                >
                  <option value="todos">Toda a gestão</option>
                  <option value="admin">Administradores</option>
                  <option value="gestor_frota">Gestores de frota</option>
                  {data.recipients.map((r) => (
                    <option key={r.actor} value={r.actor}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={busy} aria-label={"Salvar destino de " + label}>
                Salvar
              </button>
            </form>
          ))}
        </details>
      )}
      {data && settings && (
        <form
          className="panel biRules"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            const rules: Rules = {
              groove: Math.round(Number(d.get("groove")) * 10),
              psi: Number(d.get("psi")) || null,
              spread: Math.round(Number(d.get("spread")) * 10),
              days: Number(d.get("days")),
              drop: Number(d.get("drop")),
              muted: [],
            };
            rules.muted = (
              Object.keys(categories) as (keyof typeof categories)[]
            ).filter((k) => !d.has(k));
            void command({ action: "configure", rules });
          }}
        >
          <h2>Condições de aviso pessoal</h2>
          <div className="biFilters">
            {(
              [
                ["groove", "Sulco abaixo de (mm)", 1.6, 20, 0.1],
                ["spread", "Diferença mínima (mm)", 0.1, 10, 0.1],
                ["psi", "Pressão abaixo de (psi)", 1, 200, 1],
                ["days", "Aviso prévio · OS e CNH (dias)", 0, 90, 1],
                ["drop", "Queda de km/l (%)", 5, 95, 1],
              ] as const
            ).map(([key, label, min, max, step]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  name={key}
                  min={min}
                  max={max}
                  step={step}
                  required={key !== "psi"}
                  placeholder="Sem referência"
                  defaultValue={
                    data.rules[key] === null
                      ? ""
                      : step === 1
                        ? data.rules[key]!
                        : data.rules[key]! / 10
                  }
                />
              </label>
            ))}
          </div>
          <p>
            Use pressão mínima somente se houver um limite comum à frota. O
            consumo exige três ciclos anteriores do mesmo veículo. Desmarcar uma
            categoria arquiva seus avisos.
          </p>
          <div className="biCatalog">
            {(Object.keys(categories) as (keyof typeof categories)[]).map(
              (k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    name={k}
                    defaultChecked={!data.rules.muted.includes(k)}
                  />
                  {categories[k]}
                </label>
              ),
            )}
          </div>
          <button className="primary" disabled={busy}>
            Salvar e avaliar
          </button>
        </form>
      )}
      {data && (
        <section className="panel biData">
          <div className="biSplit">
            <div className="flex gap-2">
              {["Ativos", "Arquivados"].map((l, i) => (
                <button
                  key={l}
                  aria-pressed={history === !!i}
                  onClick={() => {
                    go(0);
                    past(!!i);
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
            <span>{data.unread} não lidos</span>
            <select
              aria-label="Prioridade nesta página"
              value={priority}
              onChange={(e) => limit(Number(e.target.value))}
            >
              <option value={0}>Todas as prioridades</option>
              {["Urgente", "Atenção", "Revisão"].map((title, i) => (
                <option key={title} value={i + 1}>
                  {title} ·{" "}
                  {data.rows.filter((r) => r.priority === i + 1).length} nesta
                  página
                </option>
              ))}
            </select>
          </div>
          <p className="biCriteria">
            Avaliação ao abrir a central ou reavaliar.{" "}
            {data.last &&
              "Última execução em " + dateTime(data.last, me.timezone)}
          </p>
          {priority && !data.rows.some((x) => x.priority === priority) ? (
            <p role="status">Sem alertas dessa prioridade nesta página.</p>
          ) : data.rows.length ? (
            data.rows
              .filter((x) => !priority || x.priority === priority)
              .map((x) => (
                <div className="biNotice" data-unread={!x.seen} key={x.id}>
                  <span className={"biLevel level" + x.priority}>
                    <Bell size={14} />
                    {["", "Urgente", "Atenção", "Revisão"][x.priority]}
                  </span>
                  <div>
                    <a href={"#/" + x.route}>{x.title}</a>
                    {!x.resolved && (
                      <details className="sigReason">
                        <summary>Por que revisar?</summary>
                        <p>{guidance(data.rules)[x.code]}</p>
                        <small>
                          Regra atual ·{" "}
                          {data.last
                            ? "última avaliação em " +
                              dateTime(data.last, me.timezone)
                            : "avaliação sem data"}
                        </small>
                      </details>
                    )}
                    <small>
                      {categories[x.code]} · {dateTime(x.created, me.timezone)}
                      {x.resolved &&
                        " · Arquivado em " + dateTime(x.resolved, me.timezone)}
                    </small>
                  </div>
                  {!x.resolved &&
                    (x.seen ? (
                      <span>Lido</span>
                    ) : (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void command({ action: "read", id: x.id })
                        }
                      >
                        <Check size={15} />
                        Marcar como lido
                      </button>
                    ))}
                </div>
              ))
          ) : (
            <p className="biQuiet">Nenhum aviso nesta página.</p>
          )}
          {(data.more || page > 0) && (
            <div className="biSplit">
              <button disabled={!page} onClick={() => go(page - 1)}>
                Anterior
              </button>
              <button disabled={!data.more} onClick={() => go(page + 1)}>
                Próxima
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export function SignalCount() {
  const { me, online, revision } = useWork();
  const [active, set] = useState<number>();
  useEffect(() => {
    let alive = true;
    if (online)
      void api<{ active: number }>(
        "frota/signals",
        "POST",
        { action: "evaluate", mutationId: crypto.randomUUID() },
        me.member,
      )
        .then((x) => {
          if (alive) set(x.active);
        })
        .catch(() => {
          if (alive) set(undefined);
        });
    return () => {
      alive = false;
    };
  }, [online, revision, me.member]);
  return online ? (
    <a href="#/alertas">
      Alertas pessoais<strong>{active ?? "Consultar"}</strong>
      <Bell size={15} />
    </a>
  ) : null;
}
