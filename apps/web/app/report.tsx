"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { useWork, useRead } from "../lib/context";
import { brl } from "../../../packages/domain";
import { Busy, Empty } from "../../../packages/ui";
export default function Report() {
  const { resources: r } = useWork();
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [service, setService] = useState(""),
    [person, setPerson] = useState("");
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ from, to, service, assignee: person }))
    if (v) p.set(k, v);
  const { data: d, error } = useRead<any>("reports?" + p);
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> OPERAÇÃO
          </div>
          <h1>Relatórios</h1>
          <p>Ordens selecionadas pela data de abertura na unidade.</p>
        </div>
        <a
          className="button"
          href={"/api/v1/exports/orders.xlsx?" + p}
          download
        >
          <Download size={16} /> Exportar seleção
        </a>
      </div>
      <section className="panel filters">
        <label>
          De
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Até
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          Serviço
          <select value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">Todos</option>
            {r.services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Responsável
          <select value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Todos</option>
            {r.members.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </section>
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : !d ? (
        <Busy />
      ) : (
        <>
          <div className="metrics">
            {[
              ["Valor concluído", brl(d.summary.billed)],
              ["Recebido líquido", brl(d.summary.received)],
              [
                "Tempo mediano",
                d.summary.median_minutes === null
                  ? "—"
                  : d.summary.median_minutes.toLocaleString("pt-BR") + " min",
              ],
              ["Retrabalho", d.summary.reworked + " / " + d.summary.completed],
            ].map(([k, v]) => (
              <article className="metric" key={k}>
                <div>{k}</div>
                <strong>{v}</strong>
              </article>
            ))}
          </div>
          <section className="panel formPanel">
            <h2>Serviços concluídos</h2>
            {d.services.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Serviço</th>
                      <th>Ordens</th>
                      <th>Quantidade</th>
                      <th>Subtotal dos itens</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.services.map((s: any) => (
                      <tr key={s.name}>
                        <td>{s.name}</td>
                        <td>{s.orders}</td>
                        <td>{s.quantity.toLocaleString("pt-BR")}</td>
                        <td>{brl(s.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>Nenhuma conclusão na seleção.</Empty>
            )}
          </section>
          <div className="columns">
            {[
              ["staff", "Por responsável"],
              ["clients", "Por cliente"],
            ].map(([key, title]) => (
              <section className="panel formPanel" key={key}>
                <h2>{title}</h2>
                {d[key].length ? (
                  d[key].map((s: any, i: number) => (
                    <div className="line" key={i}>
                      <span>
                        {s.name}
                        <small>{s.orders} OS concluída(s)</small>
                      </span>
                      <b>{brl(s.billed)}</b>
                    </div>
                  ))
                ) : (
                  <Empty>Sem registros.</Empty>
                )}
              </section>
            ))}
          </div>
          <p className="reportNote">
            Retrabalho conta OS concluídas que retornaram da revisão para
            execução. O denominador é o total de OS concluídas na seleção. A
            mediana usa o intervalo entre abertura e conclusão. Margem
            indisponível sem custos cadastrados.
          </p>
        </>
      )}
    </>
  );
}
