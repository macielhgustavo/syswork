"use client";
import { useState } from "react";
import { useRead, useWork } from "../lib/context";
import { type Detail } from "../lib/model";
import type { Change } from "../lib/offline";
import type { Draft } from "../../../packages/contracts";
import Editor from "./editor";
import { brl } from "../../../packages/domain";
import { Busy, Empty } from "../../../packages/ui";
export default function Conflict({ change: q }: { change: Change }) {
  const creating = q.path === "orders";
  const { online, resources } = useWork();
  const { data: current, error } = useRead<Detail>("orders/" + q.entity);
  const [confirmed, setConfirmed] = useState(false);
  if (!online)
    return <Empty>Reconecte para comparar a alteração com o servidor.</Empty>;
  if (!current && !error) return <Busy />;
  if (!creating && !current) return <Empty>{error}</Empty>;
  if (current && current.status !== "rascunho")
    return (
      <Empty>
        O servidor já encerrou a edição deste rascunho. Consulte a ordem e
        revise a fila.
      </Empty>
    );
  if (creating && current)
    return (
      <Empty>
        O identificador já existe no servidor. Consulte a ordem antes de
        descartar a criação local.
      </Empty>
    );
  const data = q.body.data as Draft;
  const lines = data.lines.map((l) => {
    if (!("service" in l)) return l;
    return {
      ...l,
      expectedPrice:
        current?.items.find((i) => i.service === l.service)?.price ??
        resources.services.find((s) => s.id === l.service)?.price ??
        l.expectedPrice,
    };
  });
  return (
    <>
      <section className="panel formPanel">
        <h2>Conciliar alteração</h2>
        <p>{q.error}</p>
        {current && (
          <>
            <p>
              Versão local de origem {q.body.baseVersion} · Versão atual{" "}
              {current.version}
            </p>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Campo</th>
                    <th>Servidor</th>
                    <th>Rascunho local</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      "driver",
                      "seller",
                      "fleet",
                      "km",
                      "occurrence",
                      "discount",
                      "method",
                      "vehicle",
                      "assignee",
                    ] as const
                  ).map((k) => (
                    <tr key={k}>
                      <td>
                        {
                          {
                            driver: "Motorista",
                            seller: "Vendedor",
                            fleet: "Frota",
                            km: "KM",
                            occurrence: "Ocorrência",
                            discount: "Desconto",
                            method: "Forma prevista",
                            vehicle: "Veículo",
                            assignee: "Alinhador",
                          }[k]
                        }
                      </td>
                      <td>
                        {k === "discount"
                          ? brl(current[k])
                          : String(current[k] ?? "—")}
                      </td>
                      <td>
                        {k === "discount"
                          ? brl(data[k])
                          : String(data[k] ?? "—")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Itens no servidor:{" "}
              {current.items
                .map(
                  (i) =>
                    i.name + " × " + i.quantity / 1000 + " · " + brl(i.price),
                )
                .join(", ") || "nenhum"}
            </p>
          </>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          Revisei a versão do servidor e quero preparar os valores locais para
          nova confirmação.
        </label>
      </section>
      {confirmed && (
        <Editor
          id={q.entity}
          version={current?.version ?? 0}
          initial={{ ...data, lines }}
          replaceId={q.id}
        />
      )}
    </>
  );
}
