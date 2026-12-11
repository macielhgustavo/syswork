"use client";
import { useState } from "react";
import { useRead, useWork } from "../lib/context";
import { api, message } from "../lib/model";
import { osNumber } from "../../../packages/domain";
import { Busy, Empty } from "../../../packages/ui";
export default function ExcelSettings() {
  const { me, reload, notice } = useWork(),
    { data, error } = useRead<{
      orders: Record<string, string>;
      items: Record<string, string>;
    }>("integrations/excel/mapping");
  const rec = useRead<any[]>("integrations/excel/reconciliation");
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <>
      <section className="panel formPanel">
        <details>
          <summary>Mapeamento das colunas do adaptador local</summary>
          {error ? (
            <p className="alert">{error}</p>
          ) : !data ? (
            <Busy />
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setErr("");
                const form = new FormData(e.currentTarget);
                try {
                  const values = Object.fromEntries(
                    (["orders", "items"] as const).map((group) => [
                      group,
                      Object.fromEntries(
                        Object.keys(data[group]).map((key) => [
                          key,
                          form.get(group + "." + key),
                        ]),
                      ),
                    ]),
                  );
                  await api(
                    "integrations/excel/mapping",
                    "PATCH",
                    values,
                    me.member,
                  );
                  notice("Mapeamento salvo para novos eventos.");
                  await reload();
                } catch (e) {
                  setErr(message(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {(["orders", "items"] as const).map((group) => (
                <fieldset key={group}>
                  <legend>{group === "orders" ? "Ordens" : "ItensOS"}</legend>
                  <div className="fields">
                    {Object.entries(data[group]).map(([key, val]) => (
                      <label key={key}>
                        {key}
                        <input
                          name={group + "." + key}
                          defaultValue={val}
                          maxLength={50}
                          required
                        />
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              {err && <p className="alert">{err}</p>}
              <button disabled={busy}>Salvar mapeamento</button>
            </form>
          )}
        </details>
      </section>
      <section className="panel formPanel">
        <details>
          <summary>Reconciliação da projeção local</summary>
          {rec.error ? (
            <p className="alert">{rec.error}</p>
          ) : !rec.data ? (
            <Busy />
          ) : rec.data.length ? (
            rec.data.map((r) => (
              <div className="line" key={r.number}>
                <span>
                  {osNumber(r.number)}
                  <small>
                    Esperada v{r.version} · Externa {r.externalVersion ?? "—"}
                  </small>
                </span>
                <b>{r.result}</b>
              </div>
            ))
          ) : (
            <Empty>Nenhum evento para conciliar.</Empty>
          )}
        </details>
      </section>
    </>
  );
}
