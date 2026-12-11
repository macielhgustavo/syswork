"use client";
import { useState } from "react";
import { api, message } from "../lib/model";
import { useRead, useWork } from "../lib/context";
import { brl, can } from "../../../packages/domain";
export function PriceHistory({ id }: { id: string }) {
  const { data, error } = useRead<any[]>("services/" + id + "/prices");
  const { me } = useWork();
  return (
    <section className="panel formPanel">
      <h2>Histórico de preços</h2>
      {error ? (
        <p role="alert">{error}</p>
      ) : data ? (
        data.map((p) => (
          <div className="line" key={p.id}>
            <span>
              {new Date(p.at).toLocaleString("pt-BR", {
                timeZone: me.timezone,
              })}
              <small>{p.actor_name || "Carga inicial"}</small>
            </span>
            <b>
              {p.previous === null ? "" : brl(p.previous) + " → "}
              {brl(p.price)}
            </b>
          </div>
        ))
      ) : (
        <p>Carregando…</p>
      )}
    </section>
  );
}
export function Related({ customer }: { customer: string }) {
  const { me, reload, notice } = useWork();
  const { data, error } = useRead<any>("customers/" + customer + "/related");
  const [err, setErr] = useState("");
  return (
    <section className="panel formPanel">
      <h2>Contatos e frotas do cliente</h2>
      {(err || error) && (
        <p role="alert" className="alert">
          {err || error}
        </p>
      )}
      {(["contacts", "fleets"] as const).map((kind) => (
        <div key={kind}>
          <h3>{kind === "contacts" ? "Contatos" : "Frotas"}</h3>
          {data?.[kind]?.map((v: any) => (
            <div className="line" key={v.id}>
              <span>
                {v.name}
                <small>
                  {v.contact} · {v.active ? "Ativo" : "Inativo"}
                </small>
              </span>
              {can(me.role, "draft") && (
                <button
                  onClick={async () => {
                    try {
                      await api(
                        "customers/" + customer + "/" + kind + "/" + v.id,
                        "PATCH",
                        { active: !v.active },
                        me.member,
                      );
                      await reload();
                    } catch (e) {
                      setErr(message(e));
                    }
                  }}
                >
                  {v.active ? "Inativar" : "Reativar"}
                </button>
              )}
            </div>
          ))}
          {can(me.role, "draft") && (
            <form
              className="fields"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                try {
                  await api(
                    "customers/" + customer + "/" + kind,
                    "POST",
                    Object.fromEntries(new FormData(form)),
                    me.member,
                  );
                  form.reset();
                  await reload();
                  notice("Vínculo salvo.");
                } catch (e) {
                  setErr(message(e));
                }
              }}
            >
              <label>
                {kind === "contacts" ? "Nome do contato" : "Nome da frota"}
                <input name="name" maxLength={120} required />
              </label>
              {kind === "contacts" && (
                <label>
                  Telefone ou e-mail
                  <input name="contact" maxLength={120} />
                </label>
              )}
              <button>
                Adicionar {kind === "contacts" ? "contato" : "frota"}
              </button>
            </form>
          )}
        </div>
      ))}
    </section>
  );
}
