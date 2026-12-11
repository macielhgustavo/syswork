"use client";
import { useState } from "react";
import { useRead, useWork } from "../lib/context";
import { api, message } from "../lib/model";
import { methods } from "../../../packages/domain";
import { Busy } from "../../../packages/ui";
export default function Settings() {
  const { me, notice, reload } = useWork();
  const { data, error } = useRead<any>("settings");
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>, kind: string) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      if (kind === "settings") {
        await api(
          kind,
          "PATCH",
          {
            timezone: f.get("timezone"),
            methods: f.getAll("methods"),
            discount_bps: Math.round(Number(f.get("discount")) * 100),
            allow_reopen: f.has("allow_reopen"),
            require_km: f.has("require_km"),
            require_photo: f.has("require_photo"),
            require_method: f.has("require_method"),
          },
          me.member,
        );
        await reload();
        notice("Política da unidade salva.");
      } else {
        const result = await api(
          kind,
          "POST",
          Object.fromEntries(f),
          me.member,
        );
        await api("switch", "POST", result, me.member);
        location.href = "/";
      }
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
  if (!data) return <Busy />;
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> ADMINISTRAÇÃO
          </div>
          <h1>Configurações</h1>
          <p>
            {me.org} · {me.unit}
          </p>
        </div>
      </div>
      {err && (
        <p role="alert" className="alert">
          {err}
        </p>
      )}
      <form className="panel formPanel" onSubmit={(e) => submit(e, "settings")}>
        <h2>Política da unidade</h2>
        <div className="fields">
          <label>
            Fuso horário IANA
            <input name="timezone" defaultValue={data.timezone} required />
          </label>
          <label>
            Desconto máximo (%)
            <input
              name="discount"
              type="number"
              min="0"
              max="100"
              step=".01"
              defaultValue={data.discount_bps / 100}
              required
            />
          </label>
        </div>
        <h3>Obrigatório na conclusão</h3>
        <div className="actions">
          {[
            ["require_km", "Quilometragem"],
            ["require_photo", "Comprovante"],
            ["require_method", "Forma prevista"],
          ].map(([k, v]) => (
            <label className="check" key={k}>
              <input type="checkbox" name={k} defaultChecked={data[k]} />
              {v}
            </label>
          ))}
        </div>
        <label className="check">
          <input
            type="checkbox"
            name="allow_reopen"
            defaultChecked={data.allow_reopen}
          />
          Permitir reabertura auditada com saldo recebido zero
        </label>
        <h3>Formas de pagamento</h3>
        <div className="actions">
          {methods.map((m) => (
            <label className="check" key={m}>
              <input
                type="checkbox"
                name="methods"
                value={m}
                defaultChecked={data.methods.includes(m)}
              />
              {m}
            </label>
          ))}
        </div>
        <button className="primary" disabled={busy}>
          Salvar política
        </button>
      </form>
      <section className="panel formPanel">
        <details>
          <summary>Adicionar filial</summary>
          <form onSubmit={(e) => submit(e, "branches")}>
            <label>
              Nome da filial
              <input name="name" required maxLength={100} />
            </label>
            <button disabled={busy}>Criar e acessar filial</button>
          </form>
        </details>
      </section>
      <section className="panel formPanel">
        <details>
          <summary>Criar organização</summary>
          <form onSubmit={(e) => submit(e, "organizations")}>
            <div className="fields">
              {[
                ["name", "Nome"],
                ["slug", "Identificador (ex. oficina-sul)"],
                ["unit", "Primeira filial"],
                ["timezone", "Fuso IANA"],
              ].map(([k, v]) => (
                <label key={k}>
                  {v}
                  <input
                    name={k}
                    required
                    defaultValue={k === "timezone" ? me.timezone : ""}
                  />
                </label>
              ))}
            </div>
            <button disabled={busy}>Criar e acessar organização</button>
          </form>
        </details>
      </section>
    </>
  );
}
