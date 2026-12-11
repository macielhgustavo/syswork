"use client";
import ExcelSettings from "./excel";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useWork, useRead } from "../lib/context";
import { Empty, Busy } from "../../../packages/ui";
import { api, message, navigate } from "../lib/model";
import { discard } from "../lib/offline";
import { osNumber } from "../../../packages/domain";
export function Sync() {
  const { me, queue, sync, online, reload, notice } = useWork();
  const [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> DISPOSITIVO
          </div>
          <h1>Sincronização</h1>
          <p>
            {online ? "Conectado ao servidor" : "Sem conexão"} · {queue.length}{" "}
            alteração(ões) neste dispositivo.
          </p>
        </div>
        <button
          disabled={!online || busy}
          onClick={async () => {
            setBusy(true);
            try {
              await sync();
              notice("Fila verificada.");
            } catch (e) {
              setErr(message(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <RefreshCw size={16} />{" "}
          {busy ? "Sincronizando…" : "Sincronizar agora"}
        </button>
      </div>
      {err && <p className="alert">{err}</p>}
      <section className="panel formPanel">
        <h2>Fila local</h2>
        {queue.length === 0 ? (
          <Empty>
            Todas as alterações deste dispositivo foram sincronizadas.
          </Empty>
        ) : (
          queue.map((q) => (
            <article className="syncRow" key={q.id}>
              <div>
                <strong>
                  {q.path === "orders"
                    ? "Nova OS"
                    : q.path.endsWith("photos")
                      ? "Foto"
                      : q.path.endsWith("transitions")
                        ? "Transição"
                        : "Edição de OS"}
                </strong>
                <small>Registro local {q.entity}</small>
                <p>
                  {q.state} {q.error ? "· " + q.error : ""}
                </p>
              </div>
              <div className="actions">
                {q.body.entityId && q.body.data && (
                  <button onClick={() => navigate("local/" + q.id)}>
                    Revisar rascunho
                  </button>
                )}
                {q.state !== "pendente" && (
                  <>
                    <a className="button" href={"#/os/" + q.entity}>
                      Consultar servidor
                    </a>
                    <button
                      onClick={async () => {
                        if (
                          window.confirm(
                            "Descartar somente esta alteração local após revisar a divergência?",
                          )
                        ) {
                          await discard(me.member, q.id);
                          await reload();
                        }
                      }}
                    >
                      Descartar alteração
                    </button>
                  </>
                )}
              </div>
            </article>
          ))
        )}
      </section>
    </>
  );
}
export function Journal({ jobs }: { jobs: boolean }) {
  const { me, reload, notice } = useWork();
  const { data, error } = useRead<any[]>(jobs ? "integrations" : "audit");
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> ADMINISTRAÇÃO
          </div>
          <h1>{jobs ? "Integração Excel" : "Auditoria"}</h1>
          <p>
            {jobs
              ? "Adaptador local de demonstração · Últimos 100 eventos"
              : "Últimos 100 eventos da unidade"}
          </p>
        </div>
        <button onClick={() => void reload()}>
          <RefreshCw size={16} /> Atualizar
        </button>
      </div>
      {jobs && <ExcelSettings />}
      <section className="panel">
        {error ? (
          <Empty>{error}</Empty>
        ) : !data ? (
          <Busy />
        ) : !data.length ? (
          <Empty>Nenhum evento registrado.</Empty>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {(jobs
                    ? ["Ordem", "Versão", "Estado", "Tentativas", "Recuperação"]
                    : ["Ação", "Data e hora", "Correlação"]
                  ).map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((r, i) => (
                  <tr key={i}>
                    {jobs ? (
                      <>
                        <td>{osNumber(r.number)}</td>
                        <td>{r.version}</td>
                        <td>{r.status}</td>
                        <td>{r.attempts}</td>
                        <td>
                          {r.last_error}{" "}
                          {r.status === "falha" && (
                            <button
                              onClick={async () => {
                                try {
                                  await api(
                                    "integrations/" + r.id + "/retry",
                                    "POST",
                                    {},
                                    me.member,
                                  );
                                  await reload();
                                } catch (e) {
                                  notice(message(e));
                                }
                              }}
                            >
                              Reprocessar
                            </button>
                          )}
                        </td>
                      </>
                    ) : (
                      <>
                        <td>{r.action}</td>
                        <td>
                          {new Date(r.at).toLocaleString("pt-BR", {
                            timeZone: me.timezone,
                          })}
                        </td>
                        <td>{r.correlation}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
