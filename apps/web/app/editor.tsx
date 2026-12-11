"use client";
import { useState } from "react";
import { ArrowLeft, Check, Plus, Save, Trash2 } from "lucide-react";
import type { Draft } from "../../../packages/contracts";
import { brl, can, lineAmount, methods } from "../../../packages/domain";
import { useWork } from "../lib/context";
import { message, navigate } from "../lib/model";
const blank: Draft = {
  vehicle: null,
  assignee: null,
  km: null,
  driver: "",
  seller: "",
  fleet: "",
  occurrence: "",
  method: "",
  discount: 0,
  lines: [],
};
export default function Editor({
  id,
  version = 0,
  initial,
  replaceId,
}: {
  id?: string;
  version?: number;
  initial?: Draft;
  replaceId?: string;
}) {
  const { me, resources: r, save, notice, online } = useWork();
  const [entity] = useState(() => id || crypto.randomUUID()),
    [v, set] = useState<Draft>(initial ?? blank),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const change = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    set((old) => ({ ...old, [key]: value }));
  const lastKm = r.vehicles.find((x) => x.id === v.vehicle)?.last_km;
  const valid = r.services.filter((x) => x.active);
  const subtotal = v.lines.reduce(
    (sum, l) =>
      sum +
      (l.quantity > 0
        ? lineAmount(l.quantity, "service" in l ? l.expectedPrice : l.price)
        : 0),
    0,
  );
  return (
    <>
      <button className="link back" onClick={() => history.back()}>
        <ArrowLeft size={14} /> Voltar
      </button>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> ORDENS DE SERVIÇO
          </div>
          <h1>{id ? "Editar rascunho" : "Nova ordem de serviço"}</h1>
          <p>
            {online
              ? "Informe os dados da OS e selecione os serviços."
              : "Sem conexão. O rascunho será salvo neste dispositivo."}
          </p>
        </div>
      </div>
      <form
        className="editor"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            if (v.discount > subtotal)
              throw Error("Desconto superior ao subtotal.");
            const synced = await save(
              version ? "orders/" + entity : "orders",
              version ? "PATCH" : "POST",
              entity,
              {
                entityId: entity,
                baseVersion: version,
                mutationId: crypto.randomUUID(),
                data: v,
              },
              replaceId,
            );
            notice(
              synced
                ? "Rascunho salvo."
                : "Alteração preservada na fila do dispositivo.",
            );
            navigate(synced ? "os/" + entity : "sync");
          } catch (e) {
            setErr(message(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <section className="panel formPanel">
          <h2>Identificação</h2>
          <div className="fields">
            <label>
              Veículo e cliente
              <select
                value={v.vehicle || ""}
                onChange={(e) => change("vehicle", e.target.value || null)}
              >
                <option value="">Selecionar veículo</option>
                {r.vehicles
                  .filter((x) => x.active)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.plate} · {x.customer_name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Alinhador
              <select
                value={v.assignee || ""}
                onChange={(e) => change("assignee", e.target.value || null)}
              >
                <option value="">Selecionar responsável</option>
                {r.members
                  .filter(
                    (x) =>
                      x.active &&
                      ["admin", "gestor", "tecnico"].includes(x.role),
                  )
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            </label>
            {can(me.role, "manage") && (
              <label>
                Alterar data de abertura (hora do dispositivo)
                <input
                  type="datetime-local"
                  onChange={(e) =>
                    change(
                      "openedAt",
                      e.target.value
                        ? new Date(e.target.value).toISOString()
                        : undefined,
                    )
                  }
                />
              </label>
            )}
            <label>
              Quilometragem
              <input
                type="number"
                min="0"
                max="99999999"
                value={v.km ?? ""}
                onChange={(e) =>
                  change("km", e.target.value === "" ? null : +e.target.value)
                }
              />
            </label>
            {(["driver", "seller", "fleet"] as const).map((k, i) => (
              <label key={k}>
                {["Motorista", "Vendedor", "Frota"][i]}
                <input
                  maxLength={120}
                  value={v[k]}
                  onChange={(e) => change(k, e.target.value)}
                />
              </label>
            ))}
          </div>
          {v.km !== null && lastKm != null && v.km < lastKm && (
            <p className="alert">
              KM inferior ao último fechamento ({lastKm.toLocaleString("pt-BR")}{" "}
              km). Confira o hodômetro.
            </p>
          )}
        </section>
        <section className="panel formPanel">
          <h2>Serviços e valores</h2>
          {v.lines.map((l, i) => {
            const price = "service" in l ? l.expectedPrice : l.price;
            const update = (line: Draft["lines"][number]) =>
              change(
                "lines",
                v.lines.map((old, j) => (i === j ? line : old)),
              );
            return (
              <div className="itemRow" key={i}>
                {"service" in l ? (
                  <label>
                    Serviço
                    <select
                      aria-label="Serviço"
                      value={l.service}
                      onChange={(e) => {
                        const s = valid.find((x) => x.id === e.target.value)!;
                        update({ ...l, service: s.id, expectedPrice: s.price });
                      }}
                    >
                      {r.services
                        .filter((x) => x.active || x.id === l.service)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    Descrição livre
                    <input
                      required
                      value={l.name}
                      onChange={(e) => update({ ...l, name: e.target.value })}
                    />
                  </label>
                )}
                <label>
                  Quantidade
                  <input
                    required
                    type="number"
                    min=".001"
                    max="1000"
                    step=".001"
                    value={l.quantity / 1000 || ""}
                    onChange={(e) =>
                      update({
                        ...l,
                        quantity: Math.min(
                          1000000,
                          Math.max(0, Math.round(+e.target.value * 1000)),
                        ),
                      })
                    }
                  />
                </label>
                {"service" in l ? (
                  <span>{brl(price)}</span>
                ) : (
                  <label>
                    Unitário (R$)
                    <input
                      required
                      type="number"
                      min="0"
                      max="100000"
                      step=".01"
                      value={price / 100}
                      onChange={(e) =>
                        update({
                          ...l,
                          price: Math.max(
                            0,
                            Math.min(
                              10000000,
                              Math.round(+e.target.value * 100),
                            ),
                          ),
                        })
                      }
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="icon"
                  aria-label="Remover item"
                  onClick={() =>
                    change(
                      "lines",
                      v.lines.filter((_, j) => i !== j),
                    )
                  }
                >
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
          <div className="actions">
            <button
              type="button"
              disabled={!valid.length}
              onClick={() =>
                change("lines", [
                  ...v.lines,
                  {
                    service: valid[0].id,
                    expectedPrice: valid[0].price,
                    quantity: 1000,
                  },
                ])
              }
            >
              <Plus size={16} /> Adicionar serviço
            </button>
            {can(me.role, "catalog") && (
              <button
                type="button"
                onClick={() =>
                  change("lines", [
                    ...v.lines,
                    { name: "", price: 0, quantity: 1000 },
                  ])
                }
              >
                Item livre
              </button>
            )}
          </div>
          <div className="fields">
            <label>
              Forma de pagamento prevista
              <select
                value={v.method}
                onChange={(e) =>
                  change("method", e.target.value as Draft["method"])
                }
              >
                <option value="">A definir</option>
                {(r.policy?.methods ?? methods).map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            {can(me.role, "catalog") && (
              <label>
                Desconto (R$)
                <input
                  type="number"
                  min="0"
                  max={
                    Math.floor(
                      (subtotal * (r.policy?.discount_bps ?? 10000)) / 10000,
                    ) / 100
                  }
                  step=".01"
                  value={v.discount / 100}
                  onChange={(e) =>
                    change("discount", Math.round(+e.target.value * 100))
                  }
                />
              </label>
            )}
          </div>
          <div className="total">
            <span>Total da OS</span>
            <strong>{brl(subtotal - v.discount)}</strong>
          </div>
        </section>
        <section className="panel formPanel">
          <label>
            Relato de ocorrência
            <textarea
              maxLength={2000}
              rows={3}
              value={v.occurrence}
              onChange={(e) => change("occurrence", e.target.value)}
            />
          </label>
        </section>
        {err && (
          <p className="alert" role="alert">
            {err}
          </p>
        )}
        <div className="actions">
          <button type="submit" disabled={busy} className="primary">
            {online ? <Check size={16} /> : <Save size={16} />}{" "}
            {busy ? "Salvando…" : "Salvar rascunho"}
          </button>
        </div>
      </form>
    </>
  );
}
