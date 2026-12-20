"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import {
  Maximize2,
  ArrowRight,
  ArrowUpRight,
  ArrowDown,
  Menu,
  X,
  Check,
  ArrowLeft,
  MoveUpRight,
  LockKeyhole,
  WifiOff,
  ScanLine,
} from "lucide-react";
import {
  motion,
  MotionConfig,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import { Brand } from "../../../../packages/ui";
import { DemoMap, reading } from "./map";
const links = [
  ["Soluções", "solucoes"],
  ["Pneus", "pneus"],
  ["Frota", "frota"],
  ["Aplicativo", "campo"],
  ["Segurança", "seguranca"],
];
const titles = ["Pneus", "Frota", "Campo"];
const photos = ["estrada", "frota", "cabine"];
const actions = ["Ver diagnóstico", "Ver gestão de frota", "Ver aplicativo"];
const anchors = ["pneus", "frota", "campo"];
const slides = [
  [
    "Cada quilômetro",
    "conta.",
    "Da pressão de um pneu ao custo por quilômetro da frota. Encontre a posição que exige atenção antes da próxima viagem.",
  ],
  [
    "Onde a frota",
    "para?",
    "Conecte as falhas encontradas nas inspeções às ordens de manutenção e acompanhe o retorno de cada veículo.",
  ],
  [
    "A gestão começa",
    "no pátio.",
    "Leve a ficha do pneu até a equipe de campo e registre as aferições mesmo sem sinal.",
  ],
];
const offlinePreview = process.env.NEXT_PUBLIC_LOCAL_REVIEW === "1";
function Navigation({ contact = false }: { contact?: boolean }) {
  const [open, toggle] = useState(false);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        toggle(false);
        document.getElementById("sw-menu")?.focus();
      }
    };
    if (!open) return;
    document.querySelector<HTMLAnchorElement>("#sw-links a")?.focus();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return (
    <header className="sw-head">
      <a href="/site" aria-label="Syswork · Início">
        <Brand />
      </a>
      <nav aria-label="Navegação comercial" id="sw-links" data-open={open}>
        {links.map(([name, slug]) => (
          <a
            href={(contact ? "/site" : "") + "#" + slug}
            key={slug}
            onClick={() => toggle(false)}
          >
            {name}
          </a>
        ))}
        <a href="/site/contato">Contato</a>
      </nav>
      <div>
        <a href="/" className="sw-access">
          Entrar <ArrowUpRight size={16} />
        </a>
        {!contact && (
          <a className="sw-topcta" href="/site/contato">
            Solicitar demonstração
          </a>
        )}
        <button
          id="sw-menu"
          aria-expanded={open}
          aria-controls="sw-links"
          aria-label={open ? "Fechar menu" : "Abrir menu"}
          onClick={() => toggle(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
function Hero({ resetMap }: { resetMap: () => void }) {
  const [n, show] = useState(0),
    reduce = useReducedMotion();
  const { scrollY } = useScroll(),
    y = useTransform(scrollY, [0, 840], [0, 80]);
  return (
    <section className={"sw-hero sw-slide" + n} aria-label="Conheça o Syswork">
      <motion.div
        key={n}
        className="sw-photo"
        style={{
          backgroundImage: "url(/site/" + photos[n] + ".webp)",
          y: reduce ? 0 : y,
        }}
      />
      <div className="sw-intro" aria-live="polite">
        <div className="sw-kicker">
          Gestão de pneus e frotas para transportadoras
        </div>
        <h1 key={n}>
          <span>{slides[n][0]} </span>
          <span>{slides[n][1]}</span>
        </h1>
        <p>{slides[n][2]}</p>
        <div className="sw-actions">
          <a href="/site/contato" className="sw-cta">
            Solicitar demonstração <ArrowUpRight />
          </a>
          <a href="#pneus">
            Explorar plataforma <ArrowDown />
          </a>
        </div>
      </div>
      <a
        className="sw-sensor"
        onClick={n === 0 ? resetMap : undefined}
        href={"#" + anchors[n]}
        aria-label={
          n === 0
            ? "1D · Atenção, 4,2 mm, 99 psi. Dados sintéticos. Ver diagnóstico"
            : actions[n]
        }
      >
        {n === 0 ? (
          <>
            <span>
              1D · {reading(1).label} <MoveUpRight size={15} />
            </span>
            <strong>
              {reading(1).min} <i /> {reading(1).psi} psi
            </strong>
            <small>Dados sintéticos</small>
          </>
        ) : (
          <span>
            {actions[n]} <ArrowRight size={18} />
          </span>
        )}
      </a>
      <div className="sw-track" role="group" aria-label="Destaques">
        {titles.map((t, i) => (
          <button key={t} onClick={() => show(i)} aria-pressed={i === n}>
            <span>0{i + 1}</span>
            {t}
          </button>
        ))}
      </div>
    </section>
  );
}
function IntelligenceView() {
  const [central, change] = useState(false);
  const title = central ? "Central de operações" : "Syswork Intelligence";
  const picture = central ? "/site/painel.webp" : "/site/intelligence.webp";
  const caption = central
    ? "Prioridade de inspeção e condições da frota"
    : "Intelligence comparando a quilometragem por veículo";
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <figure>
      <div
        className="sw-switch"
        role="group"
        aria-label="Telas reais da demonstração"
      >
        <button aria-pressed={!central} onClick={() => change(false)}>
          Intelligence
        </button>
        <button aria-pressed={central} onClick={() => change(true)}>
          Central de operações
        </button>
      </div>
      <button
        className="sw-expand"
        aria-label={"Ampliar " + title}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <img
          src={picture}
          width="1440"
          height="960"
          loading="lazy"
          alt={caption}
        />
        <span>
          <Maximize2 size={16} /> Ampliar
        </span>
      </button>
      <figcaption aria-live="polite">{caption} · dados sintéticos</figcaption>
      <dialog
        ref={dialog}
        aria-label={title + " em detalhe"}
        className="sw-view"
      >
        <div>
          <strong>{title} · dados sintéticos</strong>
          <button
            type="button"
            aria-label="Fechar imagem"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-label="Detalhe da tela, role para explorar"
        >
          <img
            src={picture}
            width="1440"
            height="960"
            loading="lazy"
            alt={caption}
          />
        </div>
      </dialog>
    </figure>
  );
}
export function Landing() {
  const [reset, change] = useState(0);
  return (
    <MotionConfig reducedMotion="user">
      <div className="sw-site">
        <a className="sw-skip" href="#solucoes">
          Pular para as soluções
        </a>
        <Navigation />
        <main>
          <Hero resetMap={() => change((v) => v + 1)} />
          <section className="sw-sol" id="solucoes">
            <div className="sw-kicker">Soluções</div>
            <div>
              {[
                ["Pneus", "Qual pneu exige atenção agora?"],
                ["Intelligence", "Quanto custa cada quilômetro?"],
                ["Frota", "O que mantém o veículo parado?"],
                ["Campo", "Como registrar sem sinal?"],
              ].map(([t, q], i) => (
                <a
                  key={t}
                  href={"#" + ["pneus", "intelligence", "frota", "campo"][i]}
                >
                  <strong>
                    {t}
                    <ArrowDown size={17} />
                  </strong>
                  {q}
                </a>
              ))}
            </div>
          </section>
          <section id="pneus" aria-label="Inteligência de pneus">
            <DemoMap key={reset} />
          </section>
          <section id="intelligence" className="sw-story sw-ink">
            <div>
              <div className="sw-kicker">Syswork Intelligence</div>
              <h2>Quanto custou rodar?</h2>
              <p>
                Compare o custo por quilômetro (CPK) de pneus novos e recapados.
                Veja quanto cada carcaça rodou e quais custos foram aprovados
                antes de escolher a próxima compra.
              </p>
              <p>
                Sem quilometragem comprovada, o pneu fica fora do cálculo. A
                cobertura mostra a base da comparação.
              </p>
              <a className="sw-link" href="/site/contato">
                Pedir uma demonstração <ArrowRight />
              </a>
            </div>
            <IntelligenceView />
          </section>
          <section className="sw-story sw-fleet" id="frota">
            <figure>
              <img
                src="/site/frota.webp"
                loading="lazy"
                width="870"
                height="1088"
                alt="Caminhão em viagem ao entardecer"
              />
            </figure>
            <div>
              <div className="sw-kicker">Gestão integrada de frota</div>
              <h2>Da falha à volta para a estrada.</h2>
              <p>
                Quando o motorista aponta uma falha crítica no checklist, a
                ocorrência fica ligada ao veículo. Acompanhe a ordem de
                manutenção, os materiais utilizados e a liberação para a próxima
                viagem.
              </p>
              <details>
                <summary>Como antecipar uma parada?</summary>
                <p>
                  Confira os planos preventivos por data e quilometragem e
                  priorize os veículos próximos do vencimento.
                </p>
              </details>
              <details>
                <summary>Onde investigar desperdícios?</summary>
                <p>
                  Compare abastecimentos com leituras válidas, custos de
                  manutenção e o histórico de desgaste por posição.
                </p>
              </details>
            </div>
          </section>
          <section className="sw-story sw-field" id="campo">
            <div>
              <div className="sw-kicker">Aplicativo de campo · Android</div>
              <h2>Sem sinal, a coleta continua.</h2>
              <p>
                Abra as fichas antes de sair. Com uma sessão autorizada,
                registre sulcos, pressão e quilometragem no pátio. Confira cada
                envio quando a conexão voltar.
              </p>
              <strong>
                <ScanLine /> Identificação por QR Code ou número de fogo
              </strong>
              <strong>
                <WifiOff /> Fila local com dados cifrados
              </strong>
            </div>
            <figure>
              <img
                loading="lazy"
                src="/site/campo.webp"
                width="540"
                height="1170"
                alt="Tela do aplicativo Android com ações rápidas e prioridades da filial"
              />
              <figcaption>
                Aplicativo em homologação · dados sintéticos
              </figcaption>
            </figure>
          </section>
          <section id="seguranca" className="sw-story sw-safe">
            <div>
              <div className="sw-kicker">
                <LockKeyhole size={16} /> Segurança e tecnologia
              </div>
              <h2>Acesso por função e filial.</h2>
            </div>
            <div>
              <p>
                Cada funcionário opera nas filiais autorizadas. Quem registra um
                custo de pneu precisa da decisão de outro aprovador quando há
                mais de um habilitado na filial.
              </p>
              <p>
                As sessões podem ser revogadas. O acesso offline tem prazo
                limitado e a revogação remota requer reconexão.
              </p>
            </div>
          </section>
          <section className="sw-end">
            <h2>Vamos olhar para a sua frota?</h2>
            <a href="/site/contato" className="sw-cta">
              Solicitar demonstração <ArrowUpRight />
            </a>
          </section>
        </main>
        <Foot />
      </div>
    </MotionConfig>
  );
}
function Foot() {
  return (
    <footer className="sw-foot">
      <a href="/site">
        <Brand />
      </a>
      <a href="/site/contato">Contato comercial</a>
      <a href="/">
        Acessar plataforma <ArrowUpRight size={16} />
      </a>
    </footer>
  );
}
export function Contact() {
  const [state, set] = useState(""),
    [busy, wait] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (offlinePreview || location.protocol === "file:") {
      set(
        "Esta cópia local não envia dados. Use o formulário no site conectado à API.",
      );
      return;
    }
    wait(true);
    set("");
    try {
      const res = await fetch("/api/v1/platform/demonstrations", {
        method: "POST",
        credentials: "omit",
        headers: {
          "content-type": "application/json",
          "x-syswork-request": "1",
        },
        body: JSON.stringify({
          ...fields,
          company: String(fields.company).trim(),
          contact: String(fields.contact).trim(),
          consent: fields.consent === "on",
        }),
      });
      if (res.ok && (await res.json()).received === true) set("ok");
      else
        set(
          res.status === 429
            ? "Limite atingido. Tente novamente em dez minutos."
            : res.status === 422
              ? "Confira os campos preenchidos."
              : "Não foi possível confirmar o envio. Tente novamente.",
        );
    } catch {
      set(
        "Sem confirmação da solicitação. Confira a conexão e tente novamente.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="sw-site sw-contact">
      <Navigation contact />
      <main className="sw-story">
        <div>
          <a href="/site" className="sw-link">
            <ArrowLeft /> Voltar ao site
          </a>
          <h1>Vamos conversar sobre sua frota.</h1>
          <p>
            Conheça o mapa de pneus, o cálculo do CPK e o aplicativo em uma
            demonstração com a equipe Syswork.
          </p>
        </div>
        {state === "ok" ? (
          <div role="status" className="sw-form">
            <Check />
            <h2>Solicitação recebida.</h2>
            <p>
              A equipe Syswork poderá entrar em contato pelo e-mail informado.
            </p>
            <a href="/site#pneus" className="sw-link">
              Explorar o mapa <ArrowRight />
            </a>
          </div>
        ) : (
          <form className="sw-form" onSubmit={submit}>
            {offlinePreview && <strong>Prévia local · envio desativado</strong>}
            <label>
              Assunto
              <select name="subject">
                <option>Demonstração</option>
                <option>Contato comercial</option>
              </select>
            </label>
            <label>
              Nome
              <input
                required
                autoComplete="name"
                name="contact"
                minLength={2}
                maxLength={96}
              />
            </label>
            <label>
              E-mail profissional
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </label>
            <label>
              Transportadora
              <input
                name="company"
                autoComplete="organization"
                required
                minLength={2}
                maxLength={96}
              />
            </label>
            <label>
              Veículos na frota
              <select name="fleet" required defaultValue="">
                <option value="" disabled>
                  Selecione a faixa
                </option>
                {["1–10", "11–50", "51–200", "201+"].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <input
              hidden
              aria-hidden="true"
              autoComplete="off"
              tabIndex={-1}
              name="website"
            />
            <label className="sw-consent">
              <input name="consent" type="checkbox" required /> Autorizo a
              Syswork a guardar estes dados e entrar em contato por e-mail para
              atender a esta solicitação.
            </label>
            {state && <div role="alert">{state}</div>}
            <button className="sw-cta" disabled={busy || offlinePreview}>
              {busy ? "Enviando…" : "Enviar solicitação"} <ArrowRight />
            </button>
          </form>
        )}
      </main>
      <Foot />
    </div>
  );
}
