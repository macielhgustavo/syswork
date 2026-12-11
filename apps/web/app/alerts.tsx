"use client";
import { useRead, useWork } from "../lib/context";
import { Busy, Empty } from "../../../packages/ui";
import { date } from "../lib/model";
import { osNumber } from "../../../packages/domain";
type Alert = {
  id: string;
  kind: "order" | "integration";
  number: number;
  state: string;
  at: string;
};
export default function Alerts() {
  const { queue, me } = useWork();
  const { data, error } = useRead<Alert[]>("alerts");
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Avisos da operação</h1>
          <p>
            Ordens que exigem ação e falhas de sincronização da sua unidade.
          </p>
        </div>
      </div>
      <section className="panel formPanel">
        <h2>Pendências atuais</h2>
        {queue.length > 0 && (
          <a className="line" href="#/sync">
            {queue.length} alteração(ões) aguardando revisão ou envio neste
            dispositivo
          </a>
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <Busy />
        ) : data.length ? (
          data.map((r) => (
            <div className="line" key={r.id}>
              <span>
                <b>{osNumber(r.number)}</b>
                <small>
                  {r.state === "falha"
                    ? "Falha no adaptador Excel local"
                    : r.state === "revisao"
                      ? "Aguardando revisão"
                      : r.state === "aberta"
                        ? "Aguardando atribuição"
                        : "Atribuída a você"}{" "}
                  · {date(r.at, me.timezone)}
                </small>
              </span>
              <a
                className="button"
                href={r.kind === "order" ? "#/os/" + r.id : "#/integrations"}
              >
                Consultar
              </a>
            </div>
          ))
        ) : (
          <Empty>Nenhuma pendência no servidor.</Empty>
        )}
      </section>
    </>
  );
}
