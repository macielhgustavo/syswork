"use client";
import { chassis, tread, paints, arrange } from "./materials";
import { positionsOf } from "../../../packages/domain/frota";
import { useState } from "react";
import { AssistedRecoveryForm } from "./critical-security";
import { startAuthentication, browserSupportsWebAuthn, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Wrench } from "lucide-react";
import { Brand } from "../../../packages/ui";
import { api, message, ApiError } from "../lib/model";
export default function Login({
  done,
  notice,
}: {
  done: () => void;
  notice: string;
}) {
  const [assisted,setAssisted]=useState(false);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [recover, recovery] = useState(false),
    [show, setShow] = useState(false),
    [factorRequired, setFactorRequired] = useState(false);
  const { spots } = arrange("cavalo_6x4", positionsOf("cavalo_6x4", 0));
  const invite =
    typeof location !== "undefined" && location.hash.startsWith("#/convite?")
      ? new URLSearchParams(location.hash.split("?")[1])
      : null;
  return (
    <main className="login">
      <section className="loginForm">
        <Brand />
        <div className="authBox">
          <div className="eyebrow">
            <i /> ACESSO À PLATAFORMA
          </div>
          {assisted?<AssistedRecoveryForm back={()=>{setAssisted(false);setFactorRequired(false);setError("")}}/>:<>
          <h1>
            {recover
              ? "Recuperar acesso"
              : invite
                ? "Aceitar convite"
                : "Entrar no Syswork"}
          </h1>
          <p>
            {recover
              ? "Use a chave pessoal gerada em Minha segurança. A alteração encerra todas as sessões."
              : invite
                ? "Crie sua senha ou confirme a senha da conta existente."
                : "Use o e-mail cadastrado pela sua organização."}
          </p>
          <form
            key={recover ? "recover" : invite ? "invite" : "login"}
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setBusy(true);
              setError("");
              try {
                if (recover) {
                  await api("activation/recover", "POST", {
                    token: f.get("token"),
                    password: f.get("password"),
                  });
                  if (e.target instanceof HTMLFormElement) e.target.reset();
                  setShow(false);
                  recovery(false);
                  setError("Senha atualizada. Entre novamente.");
                } else if (invite) {
                  await api("invitations/accept", "POST", {
                    token: invite.get("token"),
                    tenant: invite.get("tenant"),
                    branch: invite.get("branch"),
                    name: f.get("name"),
                    password: f.get("password"),
                  });
                  setShow(false);
                  location.hash = "";
                  setError("Convite aceito. Entre com seu e-mail.");
                } else {
                  await api("login", "POST", {
                    email: f.get("email"),
                    password: f.get("password"),
                    ...(factorRequired ? {factor:String(f.get("factor")||"").trim().toLowerCase()} : {}),
                  });
                  done();
                }
              } catch (e) {
                if(e instanceof ApiError && ["MFA_REQUIRED","MFA_INVALID"].includes(e.code)) setFactorRequired(true);
                setError(message(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {recover ? (
              <label>
                Chave pessoal
                <input
                  required
                  name="token"
                  type="password"
                  autoComplete="off"
                />
              </label>
            ) : invite ? (
              <label>
                Seu nome
                <input name="name" required maxLength={120} />
              </label>
            ) : (
              <label>
                E-mail
                <input
                  name="email"
                  onChange={()=>setFactorRequired(false)}
                  type="email"
                  autoComplete="username"
                  placeholder="nome@empresa.com.br"
                  required
                />
              </label>
            )}
            <label>
              Senha
              <div className="password">
                <input
                  name="password"
                  type={show ? "text" : "password"}
                  autoComplete={
                    invite || recover ? "new-password" : "current-password"
                  }
                  minLength={invite || recover ? 12 : 1}
                  required
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={show ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>
            {!recover && !invite && factorRequired && (
              <label>
                Código do autenticador ou de recuperação
                <input name="factor" required autoComplete="one-time-code"
                  autoCapitalize="none" spellCheck={false} maxLength={32}
                  placeholder="Código de 6 dígitos ou recuperação" />
              </label>
            )}
            {!recover && !invite && factorRequired && (
              <button type="button" disabled={busy} onClick={async e=>{
                const form=e.currentTarget.form;
                if(!form||busy)return;
                const f=new FormData(form);
                setError("");setBusy(true);
                try{
                  if(!browserSupportsWebAuthn())throw Error("Este navegador não suporta chaves de acesso.");
                  const {id,options}=await api<{id:string;options:PublicKeyCredentialRequestOptionsJSON}>("identity/passkeys/login/options","POST",
                    {email:f.get("email"),password:f.get("password")});
                  const response=await startAuthentication({optionsJSON:options});
                  await api("identity/passkeys/login/verify","POST",{id,response});
                  done();
                }catch(err){setError(message(err))}finally{setBusy(false)}
              }}>Entrar com chave de acesso</button>
            )}
            {(error || notice) && (
              <p role="alert" className="alert">
                {error || notice}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Aguarde…"
                : recover
                  ? "Salvar nova senha"
                  : invite
                    ? "Aceitar convite"
                    : "Entrar"}
              <ArrowRight size={16} />
            </button>
          </form>
          {!invite&&!recover&&factorRequired&&<button type="button" disabled={busy} onClick={()=>setAssisted(true)}>Perdi meu autenticador</button>}
          {!invite && (
            <button
              disabled={busy}
              type="button"
              onClick={() => {
                recovery(!recover);
                setError("");
                setShow(false);
                setFactorRequired(false);
              }}
            >
              {recover ? "Voltar ao login" : "Recuperar acesso"}
            </button>
          )}</>}
        </div>
        <small className="loginFoot">
          <LockKeyhole size={14} /> Acesso restrito à organização · <a href="/site">Conheça o Syswork</a>
        </small>
      </section>
      <section className="loginArt">
        <svg aria-hidden="true" className="loginRig" viewBox="110 0 380 520">
          <defs dangerouslySetInnerHTML={{ __html: paints }} />
          <g dangerouslySetInnerHTML={{ __html: chassis("cavalo_6x4") }} />
          {Array.from(spots).map(([code, { x, y }]) => (
            <g
              key={code}
              transform={`translate(${x} ${y})`}
              dangerouslySetInnerHTML={{ __html: tread }}
            />
          ))}
        </svg>
        <div className="artTop">
          <Wrench size={17} /> SYSWORK / FROTAS
        </div>
        <div>
          <span className="rule" />
          <h2>
            Da aferição
            <br />
            à decisão<span>.</span>
          </h2>
          <p>Pneus, custos e manutenção da frota no mesmo lugar.</p>
        </div>
      </section>
    </main>
  );
}
