"use client";
import { useState, useEffect, useRef } from "react";
import { CriticalSecurityPanel } from "./critical-security";
import { startRegistration, browserSupportsWebAuthn, type PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { useRead, useWork } from "../lib/context";
import { api, message } from "../lib/model";
import { dateTime, type Catalog } from "./fleet-shared";
import { axleLayouts } from "../../../packages/domain/frota";
import { fleetVehicle, tireCreate } from "../../../packages/contracts/frota";
type Device = {
  id: string;
  current: boolean;
  device: string;
  issued: string;
  expires_at: string;
};
type Info = {
  contract?: {
    name: string;
    status: string;
    used: number;
    capacity: number;
    trial_end: string;
  };
  overview: { vehicles: number; people: number; tires: number; depth: number };
  grants: { id: string; expires_at: string; reason: string }[];
};
type FactorSetup = { version:string;secret:string;recoveryCodes:string[];expiresInSeconds:number };
function SecondFactor({member}:{member:string}) {
  const [status,setStatus]=useState<{enabled:boolean;configured:boolean}>();
  const [setup,setSetup]=useState<FactorSetup>();
  const [saved,setSaved]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    api<{enabled:boolean;configured:boolean}>("identity/mfa","GET",undefined,member)
      .then(v=>{if(active)setStatus(v)}).catch(e=>{if(active)setError(message(e))});
    return ()=>{active=false};
  },[member]);
  return <section className="panel">
    <h2>Autenticação em duas etapas</h2>
    {error && <p role="alert">{error}</p>}
    {!status ? <p>Consultando proteção da conta…</p> : status.enabled ?
      <p>Autenticador ativo em todas as suas unidades. Use um código ao entrar na web ou no aplicativo.</p> :
      !status.configured ? <p>Cadastro indisponível neste ambiente. Contate a equipe responsável.</p> :
      setup ? <>
        <p>No aplicativo autenticador, adicione uma conta Syswork com a chave abaixo (TOTP, 6 dígitos, 30 segundos). Não compartilhe esta chave.</p>
        <label>Chave do autenticador<input value={setup.secret} readOnly onFocus={e=>e.target.select()}/></label>
        <h3>Códigos de recuperação (uso único)</h3>
        <p>Salve todos em um gerenciador de senhas. Eles não serão exibidos novamente. O cadastro expira em 10 minutos.</p>
        <textarea aria-label="Códigos de recuperação" rows={8} readOnly value={setup.recoveryCodes.join("\n")} onFocus={e=>e.target.select()} />
        <form className="biFilters" onSubmit={async e=>{
          e.preventDefault(); if(!saved||busy)return; const form=e.currentTarget; setBusy(true);setError("");
          try{
            await api("identity/mfa/confirm","POST",{version:setup.version,code:new FormData(form).get("code")},member);
            setSetup(undefined);window.location.reload();
          }catch(err){setError(message(err))}finally{setBusy(false)}
        }}>
          <label><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/> Guardei os códigos de recuperação</label>
          <label>Código atual do autenticador<input name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"/></label>
          <button disabled={!saved||busy}>Ativar e encerrar todas as sessões</button>
          <button type="button" disabled={busy} onClick={()=>{setSetup(undefined);setSaved(false)}}>Recomeçar cadastro</button>
        </form>
      </> : <form className="biFilters" onSubmit={async e=>{
        e.preventDefault();if(busy)return; const form=e.currentTarget;setBusy(true);setError("");
        try{
          const result=await api<FactorSetup>("identity/mfa/enroll","POST",{password:new FormData(form).get("password")},member);
          form.reset();setSaved(false);setSetup(result);
        }catch(err){setError(message(err))}finally{setBusy(false)}
      }}>
        <p>Confirme a senha para cadastrar um autenticador. Depois da ativação, todas as sessões anteriores serão encerradas.</p>
        <label>Senha atual<input type="password" name="password" required autoComplete="current-password" /></label>
        <button disabled={busy}>Configurar autenticador</button>
      </form>}
  </section>;
}
type PasskeyItem={credential_id:string;label:string;created_at:string;last_used_at:string|null;backed_up:boolean};
function PasskeyManager({member}:{member:string}) {
  const [data,setData]=useState<{configured:boolean;credentials:PasskeyItem[]}>();
  const [edit,setEdit]=useState<"add"|PasskeyItem|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let alive=true;
    api<{configured:boolean;credentials:PasskeyItem[]}>("identity/passkeys","GET",undefined,member)
      .then(result=>{if(alive)setData(result)}).catch(err=>{if(alive)setError(message(err))});
    return ()=>{alive=false};
  },[member,refresh]);
  return <section className="panel">
    <h2>Chaves de acesso</h2>
    {error&&<p role="alert">{error}</p>}
    {!data?<p>Consultando chaves de acesso…</p>:<>
      {data.credentials.map(key=><div key={key.credential_id} className="biNotice">
        <span>{key.label}<small>Adicionada em {new Date(key.created_at).toLocaleDateString("pt-BR")}</small></span>
        <span>{key.backed_up?"Sincronizada":"Dispositivo"}</span>
        <button disabled={!data.configured||busy} onClick={()=>{setEdit(key);setError("")}}>Revogar chave</button>
      </div>)}
      {!data.configured?<p>Chaves de acesso indisponíveis neste ambiente.</p>:<>
       {!edit?<button disabled={busy||data.credentials.length>=8} onClick={()=>{setEdit("add");setError("")}}>Adicionar chave de acesso</button>:
       <form key={edit==="add"?"add":edit.credential_id} className="biFilters" onSubmit={async e=>{
          e.preventDefault();if(busy)return;const form=e.currentTarget;const f=new FormData(form);setError("");setBusy(true);
          try{
            const proof={password:f.get("password"),factor:String(f.get("factor")||"").trim().toLowerCase()};
            if(edit==="add"){
              if(!browserSupportsWebAuthn())throw Error("Este navegador não suporta chaves de acesso.");
              const {id,options}=await api<{id:string;options:PublicKeyCredentialCreationOptionsJSON}>("identity/passkeys/register/options","POST",{...proof,label:f.get("label")},member);
              const response=await startRegistration({optionsJSON:options});
              await api("identity/passkeys/register/verify","POST",{id,response},member);
              form.reset();setEdit(null);setRefresh(v=>v+1);
            }else{
              await api("identity/passkeys/revoke","POST",{...proof,id:edit.credential_id},member);
              window.location.reload();
            }
          }catch(err){setError(message(err))}finally{setBusy(false)}
        }}>
          <p>{edit==="add"?"Confirme a senha e um código novo do autenticador. Depois use o PIN, biometria ou chave física do dispositivo.":"Confirme a revogação. Todas as sessões serão encerradas."}</p>
          {edit==="add"&&<label>Nome da chave<input name="label" required maxLength={80} placeholder="Ex.: Meu computador"/></label>}
          <label>Senha atual da conta<input name="password" type="password" required autoComplete="current-password"/></label>
          <label>Código novo ou de recuperação<input name="factor" required maxLength={32} autoComplete="one-time-code" spellCheck={false}/></label>
          <button disabled={busy}>{edit==="add"?"Cadastrar chave":"Confirmar revogação"}</button>
          <button type="button" disabled={busy} onClick={()=>setEdit(null)}>Cancelar</button>
        </form>}
      </>}
    </>}
  </section>;
}
export function Security() {
  const { me } = useWork();
  const [devices, show] = useState<Device[]>(),
    [key, set] = useState(""),
    [error, fail] = useState(""),
    [n, refresh] = useState(0);
  useEffect(() => {
    let alive = true;
    api<Device[]>("activation/devices", "GET", undefined, me.member)
      .then((x) => {
        if (alive) show(x);
      })
      .catch((e) => fail(message(e)));
    return () => {
      alive = false;
    };
  }, [me.member, n]);
  return (
    <div className="bi">
      <h1>Minha segurança</h1>
      <SecondFactor key={me.member} member={me.member}/>
      <PasskeyManager key={"passkeys-"+me.member} member={me.member}/>
      <CriticalSecurityPanel key={"critical-"+me.member}/>
      {error && <p role="alert">{error}</p>}
      <section className="panel">
        <h2>Sessões abertas</h2>
        <p>O navegador informado pelo dispositivo é apenas uma referência.</p>
        {devices?.map((d) => (
          <div key={d.id} className="biNotice">
            <span>{d.current ? "Atual" : "Remota"}</span>
            <span style={{ overflowWrap: "anywhere" }}>
              {d.device}
              <small>Desde {dateTime(d.issued, me.timezone)}</small>
            </span>
            {!d.current && (
              <button
                onClick={async () => {
                  try {
                    await api(
                      "activation/revoke",
                      "POST",
                      { id: d.id },
                      me.member,
                    );
                    refresh(n + 1);
                  } catch (e) {
                    fail(message(e));
                  }
                }}
              >
                Revogar sessão
              </button>
            )}
          </div>
        ))}
      </section>
      <section className="panel">
        <h2>Recuperação de acesso</h2>
        <p>
          A chave vale por 90 dias e só pode ser usada uma vez. Guarde em um
          gerenciador de senhas. Gerar outra invalida a anterior.
        </p>
        {key ? (
          <>
            <label>
              Chave pessoal
              <input readOnly value={key} onFocus={(e) => e.target.select()} />
            </label>
            <button onClick={() => set("")}>Ocultar chave</button>
          </>
        ) : (
          <form
            className="biFilters"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget;
              try {
                const r = await api(
                  "activation/key",
                  "POST",
                  { password: new FormData(f).get("password") },
                  me.member,
                );
                f.reset();
                set(r.token);
                fail("");
              } catch (e) {
                fail(message(e));
              }
            }}
          >
            <label>
              Senha atual
              <input
                type="password"
                name="password"
                required
                autoComplete="current-password"
              />
            </label>
            <button>Gerar chave pessoal</button>
          </form>
        )}
      </section>
    </div>
  );
}
export default function Activation() {
  const upload = useRef<HTMLInputElement>(null);
  const { me, online, reload, notice } = useWork();
  const [data, show] = useState<Info>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [kind, mode] = useState("vehicles"),
    [text, edit] = useState(""),
    [batch, preview] = useState<{ mutationId: string; rows: object[] }>(),
    [refresh, change] = useState(0);
  const { data: catalog } = useRead<Catalog>("frota/catalog");
  useEffect(() => {
    let alive = true;
    api<Info>("activation", "GET", undefined, me.member)
      .then((x) => {
        if (alive) show(x);
      })
      .catch((e) => fail(message(e)));
    return () => {
      alive = false;
    };
  }, [me.member, refresh]);
  async function apply(body: object) {
    wait(true);
    fail("");
    try {
      await api(
        "activation",
        "POST",
        { mutationId: crypto.randomUUID(), ...body },
        me.member,
      );
      preview(undefined);
      edit("");
      change(refresh + 1);
      notice("Alteração registrada.");
      await reload();
    } catch (e) {
      fail(message(e));
    } finally {
      wait(false);
    }
  }
  const vehicles = kind === "vehicles";
  function check() {
    fail("");
    preview(undefined);
    try {
      const lines = text.trim().split(/\r?\n/);
      if (lines.length > 100) throw Error("Separe em lotes de até 100 linhas.");
      const seen = new Set<string>();
      const rows = lines.map((line, i) => {
        const [code, a, b, c, d, extra] = line.split(";").map((x) => x.trim());
        const model = catalog?.models.find(
            (x) => x.name === b && x.brand_name === a,
          ),
          size = catalog?.sizes.find((x) => x.name === c);
        const mutationId = crypto.randomUUID();
        const result = vehicles
          ? fleetVehicle.safeParse({
              mutationId,
              plate: code,
              kind: axleLayouts[a]?.vehicle,
              axleLayout: a,
              odometerKm: b ? Number(b) : null,
              brand: c,
              model: d,
            })
          : tireCreate.safeParse({
              mutationId,
              fireNumber: code,
              model: model?.id,
              size: size?.id,
              costCents:
                d && /^\d+([,.]\d{1,2})?$/.test(d)
                  ? Math.round(Number(d.replace(",", ".")) * 100)
                  : null,
            });
        if (extra !== undefined || d === undefined)
          throw Error(
            "Linha " +
              (i + 1) +
              " inválida. Separe os cinco campos com ponto e vírgula.",
          );
        if (!result.success) {
          const field = String(result.error.issues[0]?.path[0] ?? "");
          const hint: Record<string, string> = {
            plate: "Informe a placa brasileira, como ABC1D23.",
            kind: "Confira o código de configuração nos modelos aceitos.",
            axleLayout: "Confira o código de configuração dos eixos.",
            odometerKm: "Confira a quilometragem em km inteiros.",
            brand: "Revise a marca.",
            model: vehicles
              ? "Revise o modelo."
              : "Confira marca e modelo no catálogo.",
            size: "Confira a medida no catálogo.",
            fireNumber: "Confira o número de fogo.",
            costCents: "Confira o valor em reais com até duas casas decimais.",
          };
          throw Error(
            "Linha " +
              (i + 1) +
              " inválida. " +
              (hint[field] ?? "Confira a configuração e os dados do lote."),
          );
        }
        const key = code.toUpperCase().replace(/[- ]/g, "");
        if (seen.has(key))
          throw Error("Identificador repetido na linha " + (i + 1));
        seen.add(key);
        return result.data;
      });
      preview({ mutationId: crypto.randomUUID(), rows });
    } catch (e) {
      fail((e as Error).message);
    }
  }
  if (!data) return <p role="status">{error || "Consultando a filial…"}</p>;
  const { contract, overview, grants } = data;
  return (
    <div className="bi">
      <div>
        <span className="eyebrow">{me.unit}</span>
        <h1>Primeiros passos</h1>
        {contract && (
          <p>
            {contract.name} · {contract.used} de {contract.capacity} veículos na
            empresa{" "}
            {contract.status === "avaliacao" &&
              " · avaliação até " + dateTime(contract.trial_end, me.timezone)}
          </p>
        )}
      </div>
      <section className="panel biSplit">
        <a href="#/members">1 · Convidar equipe ({overview.people})</a>
        <a href="#/veiculos">2 · Veículos ({overview.vehicles})</a>
        <a href="#/pneus">3 · Pneus ({overview.tires})</a>
        <a href="#/painel">4 · Consultar a central</a>
      </section>
      <fieldset
        disabled={!online || busy}
        style={{ minWidth: 0, border: 0, padding: 0, display: "grid", gap: 16 }}
      >
        <section className="panel">
          <h2>Importar para {me.unit}</h2>
          <p>
            CSV UTF-8, sem cabeçalho ou aspas. Use ponto e vírgula e até 100
            linhas. Um erro cancela o lote inteiro.
          </p>
          <div className="biSplit">
            <select
              aria-label="Tipo de lote"
              value={kind}
              onChange={(e) => {
                mode(e.target.value);
                edit("");
                preview(undefined);
                fail("");
              }}
            >
              <option value="vehicles">Veículos</option>
              <option value="tires">Pneus novos em estoque</option>
            </select>
            <button onClick={() => upload.current?.click()}>
              Selecionar arquivo CSV
            </button>
            <input
              hidden
              ref={upload}
              style={{ display: "none" }}
              aria-label="Arquivo CSV"
              type="file"
              accept=".csv,text/csv"
              key={kind}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                preview(undefined);
                if (!f) return;
                if (f.size > 100000) {
                  edit("");
                  fail("Limite de 100 KB.");
                  return;
                }
                try {
                  edit(await f.text());
                  fail("");
                } catch {
                  fail(
                    "Falha ao ler o arquivo. Verifique o formato e tente novamente.",
                  );
                } finally {
                  if (upload.current) upload.current.value = "";
                }
              }}
            />
          </div>
          <label>
            {vehicles
              ? "Placa; configuração; km; marca; modelo"
              : "Fogo; marca; modelo; medida; custo em reais"}
            <textarea
              rows={4}
              value={text}
              maxLength={100000}
              onChange={(e) => {
                edit(e.target.value);
                preview(undefined);
              }}
            />
          </label>
          <details>
            <summary>
              {vehicles ? "Configurações aceitas" : "Modelos e medidas aceitos"}
            </summary>
            <p>
              {vehicles
                ? Object.keys(axleLayouts).join(" · ")
                : catalog?.models
                    .map((x) => x.brand_name + " / " + x.name)
                    .join(" · ")}
            </p>
            {!vehicles && (
              <p>{catalog?.sizes.map((x) => x.name).join(" · ")}</p>
            )}
          </details>
          <button disabled={!text.trim() || !catalog} onClick={check}>
            Validar lote
          </button>
          {batch && (
            <>
              <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {text}
              </pre>
              <button
                className="primary"
                onClick={() => apply({ kind, ...batch })}
              >
                Confirmar importação · {batch.rows.length}
              </button>
            </>
          )}
        </section>
        {error && <p role="alert">{error}</p>}
        <form
          className="panel biFilters"
          onSubmit={(e) => {
            e.preventDefault();
            void apply({
              kind: "threshold",
              depth: Math.round(
                Number(new FormData(e.currentTarget).get("depth")) * 10,
              ),
            });
          }}
        >
          <label>
            Alerta de sulco da filial (mm)
            <input
              name="depth"
              type="number"
              min="1.6"
              max="30"
              step="0.1"
              defaultValue={overview.depth / 10}
              required
            />
          </label>
          <button>Salvar parâmetro</button>
        </form>
        <section className="panel">
          <h2>Suporte excepcional</h2>
          <p>
            A equipe Syswork poderá consultar apenas o número de conflitos desta
            filial e de falhas da sua automação. Cada consulta será auditada.
          </p>
          <form
            className="biFilters"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void apply({
                kind: "support",
                reason: f.get("reason"),
                minutes: Number(f.get("minutes")),
              });
            }}
          >
            <label>
              Motivo sem dados pessoais
              <input name="reason" minLength={8} maxLength={240} required />
            </label>
            <label>
              Duração em minutos
              <input
                type="number"
                name="minutes"
                min="5"
                max="120"
                defaultValue="30"
                required
              />
            </label>
            <button>Autorizar diagnóstico</button>
          </form>
          {grants.map((g) => (
            <p key={g.id}>
              {g.reason} · até {dateTime(g.expires_at, me.timezone)}{" "}
              <button onClick={() => apply({ kind: "stop", id: g.id })}>
                Revogar
              </button>
            </p>
          ))}
        </section>
      </fieldset>
    </div>
  );
}
