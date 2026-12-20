import { useEffect, useState } from "react";
import { api, message } from "../../lib/model";

type Leads = {
  more: boolean;
  rows: Array<{
    id: string;
    received_at: string;
    company: string;
    contact: string;
    email: string;
    subject: string;
    fleet: string;
  }>;
};
export function Requests() {
  const [page, go] = useState(0),
    [data, set] = useState<Leads>(),
    [error, fail] = useState(""),
    [retry, bump] = useState(0);
  useEffect(() => {
    let active = true;
    set(undefined);
    fail("");
    void api<Leads>("platform/demonstrations?page=" + page)
      .then((v) => {
        if (active) set(v);
      })
      .catch((e) => {
        if (active) fail(message(e));
      });
    return () => {
      active = false;
    };
  }, [page, retry]);
  return (
    <section className="panel">
      <div className="biSplit">
        <h2>Solicitações pelo site</h2>
        <button type="button" onClick={() => bump((v) => v + 1)}>
          Atualizar
        </button>
      </div>
      <p>
        Uso exclusivo para o contato autorizado. A consulta fica registrada na
        auditoria.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Carregando solicitações…</p>
      ) : !data.rows.length ? (
        <p>Nenhum pedido recebido.</p>
      ) : (
        <div
          className="scroll"
          tabIndex={0}
          role="region"
          aria-label="Solicitações comerciais"
        >
          <table>
            <thead>
              <tr>
                {[
                  "Recebimento",
                  "Assunto",
                  "Transportadora",
                  "Frota",
                  "Responsável",
                  "E-mail",
                ].map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.received_at).toLocaleString("pt-BR")}</td>
                  <td>{r.subject}</td>
                  <td>{r.company}</td>
                  <td>{r.fleet}</td>
                  <td>{r.contact}</td>
                  <td>{r.email}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="biSplit">
        <button disabled={!data || !page} onClick={() => go(page - 1)}>
          Anterior
        </button>
        <span>Página {page + 1}</span>
        <button disabled={!data?.more} onClick={() => go(page + 1)}>
          Próxima
        </button>
      </div>
    </section>
  );
}
