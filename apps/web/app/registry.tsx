"use client";
import { PriceHistory, Related } from "./related";
import { useState } from "react";
import { FileUp, Plus, Search } from "lucide-react";
import { api, message, type Resources } from "../lib/model";
import { useWork } from "../lib/context";
import { brl, can, segmentRoles } from "../../../packages/domain";
import { Empty } from "../../../packages/ui";
const titles = {
  customers: "Clientes",
  vehicles: "Veículos",
  services: "Catálogo de serviços",
  members: "Equipe",
};
const captions = {
  customers: "Clientes e contatos da unidade.",
  vehicles: "Veículos, placas e frotas vinculados aos clientes.",
  services: "Serviços disponíveis, preços e disponibilidade.",
  members: "Pessoas, funções e acessos da unidade.",
};
const labels: Record<string, string> = {
  name: "Nome",
  contact: "Contato",
  price: "Preço em R$",
  plate: "Placa",
  customer: "Nome do cliente",
  model: "Modelo",
  fleet: "Frota",
};
function Importer({ kind }: { kind: string }) {
  const { me, reload, notice } = useWork();
  const [file, setFile] = useState<File>(),
    [delimiter, setDel] = useState(";"),
    [map, setMap] = useState<Record<string, string>>({}),
    [preview, setPreview] = useState<any>(),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const run = async (confirm: boolean, mapping = map) => {
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      if (file.size > 1000000) throw Error("Use um arquivo de até 1 MB.");
      const data = await new Promise<string>((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(",")[1]);
        r.onerror = fail;
        r.readAsDataURL(file);
      });
      const result = await api(
        "imports/" + kind,
        "POST",
        {
          format: file.name.toLowerCase().endsWith(".xlsx") ? "xlsx" : "csv",
          delimiter,
          data,
          mapping,
          mutationId: crypto.randomUUID(),
          confirm,
        },
        me.member,
      );
      if (confirm) {
        notice(result.count + " registro(s) importado(s).");
        setPreview(undefined);
        setFile(undefined);
        await reload();
      } else setPreview(result);
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel formPanel">
      <h2>Importar cadastros</h2>
      <p>
        A primeira linha contém os cabeçalhos. Confira o mapeamento e a prévia
        antes de confirmar.
      </p>
      <div className="fields">
        <label>
          Arquivo CSV ou XLSX
          <input
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => {
              setFile(e.target.files?.[0]);
              setPreview(undefined);
              setMap({});
            }}
          />
        </label>
        <label>
          Separador CSV
          <select
            value={delimiter}
            onChange={(e) => {
              setDel(e.target.value);
              setPreview(undefined);
            }}
          >
            <option value=";">Ponto e vírgula</option>
            <option value=",">Vírgula</option>
          </select>
        </label>
      </div>
      <button disabled={!file || busy} onClick={() => run(false)}>
        Gerar prévia
      </button>
      {preview && (
        <>
          <div className="fields">
            {preview.fields.map((f: string) => (
              <label key={f}>
                {labels[f]}
                <select
                  value={map[f] ?? (preview.headers.includes(f) ? f : "")}
                  onChange={(e) => {
                    const updated = { ...map, [f]: e.target.value };
                    setMap(updated);
                    void run(false, updated);
                  }}
                >
                  <option value="">Selecionar coluna</option>
                  {preview.headers.map((h: string) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="importRows">
            {preview.preview.map((r: any) => (
              <p key={r.line}>
                Linha {r.line} ·{" "}
                {r.error || Object.values(r.record).join(" · ")}
              </p>
            ))}
          </div>
          <button
            className="primary"
            disabled={busy || preview.preview.some((r: any) => r.error)}
            onClick={() => run(true)}
          >
            Confirmar importação
          </button>
        </>
      )}
      {err && (
        <p className="alert" role="alert">
          {err}
        </p>
      )}
    </section>
  );
}
export default function Registry({
  kind,
}: {
  kind: Exclude<keyof Resources, "policy" | "fleets">;
}) {
  const { me, resources: r, reload, notice } = useWork();
  const [q, setQ] = useState(""),
    [mode, setMode] = useState(""),
    [err, setErr] = useState(""),
    [invite, setInvite] = useState(""),
    [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(""),
    [client, setClient] = useState("");
  const allowed = can(
    me.role,
    kind === "members" ? "team" : kind === "services" ? "catalog" : "draft",
  );
  async function act(fn: () => Promise<void>) {
    setErr("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  }
  const normalize = (value: string) =>
    value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const term = normalize(q);
  const rows = r[kind].filter((x) => {
    if (!term) return true;
    const fields = "plate" in x ? [x.plate, x.customer_name, x.fleet, x.model]
      : "contact" in x ? [x.name, x.contact]
      : "role" in x ? [x.name, x.role]
      : [x.name, brl(x.price)];
    return term === (x.active ? "ativo" : "inativo") ||
      fields.some(value => normalize(value ?? "").includes(term));
  });
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i /> CADASTROS
          </div>
          <h1>{titles[kind]}</h1>
          <p>{captions[kind]}</p>
        </div>
        {allowed && (
          <div className="actions">
            {kind !== "members" && (
              <button
                onClick={() => setMode(mode === "import" ? "" : "import")}
              >
                <FileUp size={16} /> Importar
              </button>
            )}
            <button
              className="primary"
              onClick={() => setMode(mode === "add" ? "" : "add")}
            >
              <Plus size={16} />
              {kind === "members" ? "Convidar pessoa" : "Adicionar"}
            </button>
          </div>
        )}
      </div>
      {err && (
        <p className="alert" role="alert">
          {err}
        </p>
      )}
      {mode === "import" && <Importer kind={kind} />}
      {mode === "add" && (
        <form
          className="panel formPanel"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const v: any = Object.fromEntries(new FormData(form));
            if (!v.fleetId) delete v.fleetId;
            void act(async () => {
              if (kind === "services")
                v.price = Math.round(Number(v.price) * 100);
              const result = await api(
                kind === "members" ? "invitations" : "registry/" + kind,
                "POST",
                v,
                me.member,
              );
              if (kind === "members")
                setInvite(
                  location.origin + "/#/convite?" + new URLSearchParams(result),
                );
              else notice("Cadastro adicionado.");
              setMode("");
              await reload();
            });
          }}
        >
          <h2>{kind === "members" ? "Convite de acesso" : "Novo cadastro"}</h2>
          <div className="fields">
            {kind === "members" ? (
              <>
                <label>
                  E-mail
                  <input type="email" name="email" required />
                </label>
                <label>
                  Função
                  <select name="role">
                    {segmentRoles[me.segment].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              </>
            ) : kind === "vehicles" ? (
              <>
                <label>
                  Placa
                  <input name="plate" required />
                </label>
                {can(me.role, "manage") && (
                  <label>
                    Justificativa para placa excepcional
                    <input name="plateExceptionReason" maxLength={250} />
                  </label>
                )}
                <label>
                  Cliente
                  <select
                    name="customer"
                    required
                    value={client}
                    onChange={(e) => setClient(e.target.value)}
                  >
                    <option value="">Selecionar cliente</option>
                    {r.customers
                      .filter((x) => x.active)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Modelo
                  <input name="model" />
                </label>
                <label>
                  Frota
                  <select key={client} name="fleetId">
                    <option value="">Sem frota</option>
                    {r.fleets
                      ?.filter((f) => f.customer === client && f.active)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <label>
                  Nome
                  <input name="name" required maxLength={120} />
                </label>
                {kind === "services" ? (
                  <label>
                    Preço (R$)
                    <input
                      type="number"
                      step=".01"
                      min="0"
                      max="100000"
                      name="price"
                      required
                    />
                  </label>
                ) : (
                  <label>
                    Contato
                    <input name="contact" />
                  </label>
                )}
              </>
            )}
          </div>
          <button className="primary" disabled={busy}>
            {kind === "members" ? "Gerar convite" : "Salvar cadastro"}
          </button>
        </form>
      )}
      {invite && (
        <div className="panel formPanel">
          <label>
            Link de convite válido por 24 horas
            <input readOnly value={invite} onFocus={(e) => e.target.select()} />
          </label>
          <button onClick={() => setInvite("")}>Fechar</button>
        </div>
      )}
      {selected && (
        <>
          <button className="back" onClick={() => setSelected("")}>
            Fechar detalhes
          </button>
          {kind === "customers" ? (
            <Related customer={selected} />
          ) : (
            <PriceHistory id={selected} />
          )}
        </>
      )}
      <section className="panel">
        <div className="filters">
          <label className="search">
            <Search size={16} />
            <input
              aria-label="Buscar cadastro"
              placeholder="Buscar cadastro"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{kind === "vehicles" ? "Placa" : "Nome"}</th>
                <th>
                  {kind === "services"
                    ? "Preço"
                    : kind === "members"
                      ? "Função"
                      : kind === "vehicles"
                        ? "Cliente e frota"
                        : "Contato"}
                </th>
                <th>Situação</th>
                {allowed && <th>Ações</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((x: any) => (
                <tr key={x.id}>
                  <td>
                    {kind === "customers" ||
                    (kind === "services" && can(me.role, "catalog")) ? (
                      <button
                        className="link"
                        onClick={() => setSelected(x.id)}
                      >
                        {x.name}
                      </button>
                    ) : (
                      <strong>{x.name || x.plate}</strong>
                    )}
                  </td>
                  <td>
                    {kind === "services"
                      ? brl(x.price)
                      : kind === "vehicles"
                        ? [x.customer_name, x.fleet].filter(Boolean).join(" · ")
                        : x.role || x.contact || "—"}
                  </td>
                  <td>
                    <span
                      className={
                        "badge " + (x.active ? "concluida" : "rascunho")
                      }
                    >
                      <i />
                      {x.active ? "Ativo" : "Inativo"}
                    </span>
                  </td>
                  {allowed && (
                    <td>
                      <div className="actions">
                        {kind === "services" && (
                          <button
                            disabled={busy}
                            onClick={() => {
                              const price = window.prompt(
                                "Novo preço em reais",
                                String(x.price / 100),
                              );
                              if (!price) return;
                              void act(async () => {
                                if (!/^\d+(?:[.,]\d{1,2})?$/.test(price))
                                  throw Error("Preço inválido.");
                                await api(
                                  "registry/services/" + x.id,
                                  "PATCH",
                                  {
                                    price: Math.round(
                                      Number(price.replace(",", ".")) * 100,
                                    ),
                                  },
                                  me.member,
                                );
                                await reload();
                              });
                            }}
                          >
                            Alterar preço
                          </button>
                        )}
                        {(kind !== "members" ||
                          (x.active && x.id !== me.actor)) && (
                          <button
                            disabled={busy}
                            onClick={() => {
                              if (
                                kind === "members" &&
                                !window.confirm(
                                  "Revogar o acesso desta pessoa à unidade?",
                                )
                              )
                                return;
                              void act(async () => {
                                await api(
                                  kind === "members"
                                    ? "members/" + x.member + "/revoke"
                                    : "registry/" + kind + "/" + x.id,
                                  kind === "members" ? "POST" : "PATCH",
                                  kind === "members"
                                    ? {}
                                    : { active: !x.active },
                                  me.member,
                                );
                                await reload();
                              });
                            }}
                          >
                            {kind === "members"
                              ? "Revogar"
                              : x.active
                                ? "Inativar"
                                : "Reativar"}
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <Empty>Nenhum cadastro encontrado.</Empty>}
        </div>
      </section>
    </>
  );
}
