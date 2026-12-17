"use client";
import {
  chassis,
  tread,
  paints,
  arrange,
} from "../../../packages/domain/vehicle-art";
import { positionsOf } from "../../../packages/domain/frota";
import { useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Wrench } from "lucide-react";
import { Brand } from "../../../packages/ui";
import { api, message } from "../lib/model";
export default function Login({
  done,
  notice,
}: {
  done: () => void;
  notice: string;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [show, setShow] = useState(false);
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
          <h1>{invite ? "Aceitar convite" : "Entrar no Syswork"}</h1>
          <p>
            {invite
              ? "Crie sua senha ou confirme a senha da conta existente."
              : "Acesse sua oficina ou transportadora."}
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setBusy(true);
              setError("");
              try {
                if (invite) {
                  await api("invitations/accept", "POST", {
                    token: invite.get("token"),
                    tenant: invite.get("tenant"),
                    branch: invite.get("branch"),
                    name: f.get("name"),
                    password: f.get("password"),
                  });
                  location.hash = "";
                  setError("Convite aceito. Entre com seu e-mail.");
                } else {
                  await api("login", "POST", {
                    email: f.get("email"),
                    password: f.get("password"),
                  });
                  done();
                }
              } catch (e) {
                setError(message(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {invite ? (
              <label>
                Seu nome
                <input name="name" required maxLength={120} />
              </label>
            ) : (
              <label>
                E-mail
                <input
                  name="email"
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
                  autoComplete={invite ? "new-password" : "current-password"}
                  minLength={invite ? 12 : 1}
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
            {(error || notice) && (
              <p role="alert" className="alert">
                {error || notice}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy ? "Aguarde…" : invite ? "Aceitar convite" : "Entrar"}
              <ArrowRight size={16} />
            </button>
          </form>
        </div>
        <small className="loginFoot">
          <LockKeyhole size={14} /> Acesso restrito à organização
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
          <Wrench size={17} /> GESTÃO OPERACIONAL
        </div>
        <div>
          <span className="rule" />
          <h2>
            Central de
            <br />
            operações<span>.</span>
          </h2>
          <p>Frota, pneus e ordens de serviço.</p>
        </div>
      </section>
    </main>
  );
}
