"use client";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Paperclip,
  Pencil,
} from "lucide-react";
import { Badge, Busy, Empty } from "../../../packages/ui";
import {
  brl,
  can,
  canMove,
  methods,
  osNumber,
  states,
  transitions,
  type State,
} from "../../../packages/domain";
import { api, date, message, navigate, type Detail } from "../lib/model";
import { useRead, useWork } from "../lib/context";
import Editor from "./editor";
export function draftOf(d: Detail) {
  return {
    vehicle: d.vehicle,
    assignee: d.assignee,
    km: d.km,
    driver: d.driver,
    seller: d.seller,
    fleet: d.fleet,
    occurrence: d.occurrence,
    discount: d.discount,
    method: d.method,
    lines: d.items.map((i) =>
      i.service
        ? { service: i.service, expectedPrice: i.price, quantity: i.quantity }
        : { name: i.name, price: i.price, quantity: i.quantity },
    ),
  };
}
export default function OrderDetail({
  id,
  editing,
}: {
  id: string;
  editing: boolean;
}) {
  const { me, resources, save, reload, notice } = useWork(),
    { data: d, error } = useRead<Detail>("orders/" + id);
  const photoLimitMiB = me.photoLimitMiB ?? 4;
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [reason, setReason] = useState(""),
    [photo, setPhoto] = useState("");
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (error)
    return (
      <p role="alert" className="alert">
        {error}
      </p>
    );
  if (!d) return <Busy />;
  if (editing)
    return can(me.role, "draft") && d.status === "rascunho" ? (
      <Editor id={id} version={d.version} initial={draftOf(d)} />
    ) : (
      <Empty>Edição indisponível.</Empty>
    );
  const advance = (next: State) =>
    action(async () => {
      const ok = await save("orders/" + id + "/transitions", "POST", id, {
        mutationId: crypto.randomUUID(),
        baseVersion: d.version,
        next,
        reason,
      });
      setReason("");
      notice(ok ? "Estado atualizado." : "Transição na fila.");
      if (!ok) navigate("sync");
    });
  const received = d.payments.reduce((n, p) => n + p.amount, 0);
  return (
    <>
      <a className="link back" href="#/ordens">
        <ArrowLeft size={14} /> Ordens de serviço
      </a>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> ORDEM DE SERVIÇO
          </div>
          <h1>
            {osNumber(d.number)} <Badge state={d.status} />
          </h1>
          <p>
            {d.customer_name || "Sem cliente"} · {d.plate || "Sem placa"} ·
            Versão {d.version}
          </p>
        </div>
        <div className="actions">
          {d.status === "rascunho" && can(me.role, "draft") && (
            <a className="button" href={"#/editar/" + id}>
              <Pencil size={15} /> Editar rascunho
            </a>
          )}
          {can(me.role, "export") &&
            d.revisions.map((r) => (
              <a
                key={r.version}
                className="button"
                download
                href={"/api/v1/orders/" + id + "/documents/" + r.version}
              >
                <Download size={15} /> PDF v{r.version}
              </a>
            ))}
        </div>
      </div>
      {err && (
        <p className="alert" role="alert">
          {err}
        </p>
      )}
      <div className="columns">
        <div>
          <section className="panel formPanel">
            <h2>Dados da ordem</h2>
            <dl>
              {[
                ["Abertura", date(d.opened_at, me.timezone)],
                ["Alinhador", d.assignee_name],
                ["KM", d.km],
                ["Motorista", d.driver],
                ["Vendedor", d.seller],
                ["Frota", d.fleet],
                ["Ocorrência", d.occurrence],
                ["Pagamento previsto", d.method],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v === "" || v === null ? "—" : v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="panel formPanel">
            <h2>Serviços</h2>
            {d.items.length === 0 && <Empty>Nenhum item incluído.</Empty>}
            {d.items.map((i) => (
              <div className="line" key={i.id}>
                <span>
                  {i.name}
                  <small>
                    {(i.quantity / 1000).toLocaleString("pt-BR")} ×{" "}
                    {brl(i.price)}
                  </small>
                </span>
                <strong>{brl(i.amount)}</strong>
              </div>
            ))}
            <div className="line">
              <span>Subtotal</span>
              {brl(d.subtotal)}
            </div>
            <div className="line">
              <span>Desconto</span>
              {brl(d.discount)}
            </div>
            <div className="total">
              <span>Total</span>
              <strong>{brl(d.total)}</strong>
            </div>
          </section>
          <section className="panel formPanel">
            <h2>Fotos e comprovantes</h2>
            {d.attachments.length === 0 && <p>Nenhuma foto anexada.</p>}
            {d.attachments.map((p, i) => (
              <button
                key={p.id}
                onClick={() =>
                  action(async () =>
                    setPhoto(
                      (await api("orders/" + id + "/photos/" + p.id + "/link"))
                        .url,
                    ),
                  )
                }
              >
                <Paperclip size={14} /> Ver foto {i + 1}
              </button>
            ))}
            {photo && (
              <img
                className="evidence"
                src={photo}
                alt="Comprovante da ordem"
              />
            )}
            {me.role !== "financeiro" &&
              !["concluida", "cancelada"].includes(d.status) && (
                <label>
                  Adicionar foto (até {photoLimitMiB} MiB)
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={busy}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      void action(async () => {
                        if (f.size > photoLimitMiB * 1024 * 1024)
                          throw Error(`A foto excede ${photoLimitMiB} MiB.`);
                        const encoded = await new Promise<string>(
                          (resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () =>
                              resolve(String(reader.result).split(",")[1]);
                            reader.onerror = () =>
                              reject(Error("Falha ao ler foto."));
                            reader.readAsDataURL(f);
                          },
                        );
                        const ok = await save(
                          "orders/" + id + "/photos",
                          "POST",
                          id,
                          { id: crypto.randomUUID(), data: encoded },
                        );
                        notice(
                          ok ? "Foto anexada." : "Foto preservada na fila.",
                        );
                      });
                    }}
                  />
                </label>
              )}
          </section>
        </div>
        <div>
          <section className="panel formPanel">
            <h2>Execução</h2>
            {transitions[d.status]
              .filter((s) => canMove(me.role, s) && s !== "cancelada")
              .map((s) => (
                <button
                  className="flow"
                  key={s}
                  onClick={() => advance(s)}
                  disabled={busy}
                >
                  {states[s]}
                  <ArrowRight size={15} />
                </button>
              ))}
            {transitions[d.status].includes("cancelada") &&
              canMove(me.role, "cancelada") && (
                <details>
                  <summary>Cancelar OS</summary>
                  <label>
                    Motivo
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={!reason.trim() || busy}
                    onClick={() => advance("cancelada")}
                  >
                    Confirmar cancelamento
                  </button>
                </details>
              )}
            {!transitions[d.status].length && <p>Fluxo encerrado.</p>}
            {["atribuida", "execucao", "revisao"].includes(d.status) &&
              ["admin", "gestor", "tecnico"].includes(me.role) && (
                <details>
                  <summary>Atualizar dados de execução</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void action(async () => {
                        const ok = await save(
                          "orders/" + id + "/execution",
                          "PATCH",
                          id,
                          {
                            mutationId: crypto.randomUUID(),
                            baseVersion: d.version,
                            occurrence: f.get("occurrence"),
                            km: f.get("km") ? Number(f.get("km")) : null,
                            ...(can(me.role, "manage")
                              ? { method: f.get("method") }
                              : {}),
                          },
                        );
                        notice(
                          ok ? "Execução atualizada." : "Atualização na fila.",
                        );
                        if (!ok) navigate("sync");
                      });
                    }}
                  >
                    <label>
                      KM verificado
                      <input
                        name="km"
                        type="number"
                        min="0"
                        defaultValue={d.km ?? ""}
                      />
                    </label>
                    <label>
                      Ocorrência de execução
                      <textarea name="occurrence" defaultValue={d.occurrence} />
                    </label>
                    {can(me.role, "manage") && (
                      <label>
                        Forma prevista
                        <select name="method" defaultValue={d.method}>
                          <option value="">A definir</option>
                          {(resources.policy?.methods ?? methods).map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button disabled={busy}>Salvar execução</button>
                  </form>
                </details>
              )}{" "}
            {d.status === "concluida" &&
              resources.policy?.allow_reopen &&
              can(me.role, "manage") && (
                <details>
                  <summary>Reabrir para correção</summary>
                  <label>
                    Motivo da reabertura
                    <input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={busy || !reason.trim()}
                    onClick={() =>
                      action(async () => {
                        await api(
                          "orders/" + id + "/reopen",
                          "POST",
                          {
                            mutationId: crypto.randomUUID(),
                            baseVersion: d.version,
                            reason,
                          },
                          me.member,
                        );
                        await reload();
                        notice("Nova revisão iniciada.");
                      })
                    }
                  >
                    Confirmar reabertura
                  </button>
                </details>
              )}
            <h3>Histórico</h3>
            <ol className="timeline">
              {d.events.map((ev, i) => (
                <li key={i}>
                  <b>{ev.action}</b>
                  <small>
                    {ev.actor_name} · {date(ev.at, me.timezone)}
                  </small>
                  {ev.reason && <p>{ev.reason}</p>}
                </li>
              ))}
            </ol>
          </section>
          {can(me.role, "finance") && d.status === "concluida" && (
            <section className="panel formPanel">
              <h2>Recebimentos</h2>
              <p>
                Saldo em aberto <b>{brl(d.total - received)}</b>
              </p>
              {d.payments.map((p) => (
                <div className="line" key={p.id}>
                  <span>
                    {p.method} · {brl(p.amount)}
                  </span>
                  {p.amount > 0 &&
                    !d.payments.some((r) => r.reversal_of === p.id) && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          const why = window.prompt("Motivo do estorno");
                          if (why?.trim())
                            void action(async () => {
                              await api(
                                "orders/" +
                                  id +
                                  "/payments/" +
                                  p.id +
                                  "/reverse",
                                "POST",
                                {
                                  mutationId: crypto.randomUUID(),
                                  reason: why,
                                },
                                me.member,
                              );
                              await reload();
                            });
                        }}
                      >
                        Estornar
                      </button>
                    )}
                </div>
              ))}
              {received < d.total && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void action(async () => {
                      await api(
                        "orders/" + id + "/payments",
                        "POST",
                        {
                          mutationId: crypto.randomUUID(),
                          amount: Math.round(Number(f.get("amount")) * 100),
                          method: f.get("method"),
                        },
                        me.member,
                      );
                      await reload();
                      notice("Recebimento registrado.");
                    });
                  }}
                >
                  <label>
                    Valor recebido (R$)
                    <input
                      name="amount"
                      type="number"
                      min=".01"
                      max={(d.total - received) / 100}
                      step=".01"
                      required
                    />
                  </label>
                  <label>
                    Método
                    <select name="method">
                      {(resources.policy?.methods ?? methods).map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  <button disabled={busy}>Registrar recebimento</button>
                </form>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
