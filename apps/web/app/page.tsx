"use client";
import CommandMenu from "./command-menu";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  Building2,
  ChartColumn,
  CarFront,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  CloudCheck,
  CloudOff,
  ContactRound,
  FileClock,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sun,
  UsersRound,
  Wrench,
  X,
} from "lucide-react";
import Fleet, { fleetGroups } from "./fleet";
import { Security } from "./activation";
import { CriticalApprovalPrompt } from "./critical-security";
import { Brand, Busy, Empty } from "../../../packages/ui";
import { can } from "../../../packages/domain";
import {
  api,
  ApiError,
  emptyResources,
  message,
  navigate,
  type Me,
  type Resources,
} from "../lib/model";
import { Context } from "../lib/context";
import {
  cached,
  enqueue,
  flush,
  lock,
  pending,
  remember,
  type Change,
} from "../lib/offline";
import Report from "./report";
import Settings from "./settings";
import Conflict from "./conflict";
import Alerts from "./alerts";
import Login from "./login";
import { Overview, OrdersList } from "./overview";
import Editor from "./editor";
import OrderDetail from "./detail";
import Registry from "./registry";
import { Journal, Sync } from "./sync";
const groups = [
  {
    label: "OPERAÇÃO",
    items: [
      ["painel", "Visão geral", LayoutDashboard],
      ["ordens", "Ordens de serviço", ClipboardList],
      ["reports", "Relatórios", ChartColumn],
    ],
  },
  {
    label: "CADASTROS",
    items: [
      ["customers", "Clientes", ContactRound],
      ["vehicles", "Veículos", CarFront],
      ["services", "Catálogo de serviços", Wrench],
      ["members", "Equipe", UsersRound],
    ],
  },
  {
    label: "SISTEMA",
    items: [
      ["sync", "Sincronização", RefreshCw],
      ["integrations", "Integração Excel", Plug],
      ["audit", "Auditoria", FileClock],
      ["settings", "Configurações", Settings2],
      ["seguranca", "Minha segurança", ShieldCheck],
    ],
  },
] as const;
export default function Page() {
  const [me, setMe] = useState<Me | null>(null),
    [resources, setResources] = useState<Resources>(emptyResources),
    [queue, setQueue] = useState<Change[]>([]),
    [online, setOnline] = useState(true),
    [ready, setReady] = useState(false),
    [revision, bump] = useState(0),
    [route, setRoute] = useState("painel"),
    [toast, setToast] = useState(""),
    [authMsg, setAuth] = useState(""),
    [mobile, setMobile] = useState(false),
    [folded, fold] = useState<string[]>([]),
    [collapsed, setCollapsed] = useState(false),
    [dark, setDark] = useState(false),
    [profile, setProfile] = useState(false);
  const flight = useRef<Promise<Change[]> | null>(null),
    active = useRef<string>("");
  active.current = me?.member || "";
  const clear = useCallback(async (msg: string) => {
    await lock();
    setMe(null);
    setResources(emptyResources);
    setQueue([]);
    setAuth(msg);
  }, []);
  const init = useCallback(async () => {
    try {
      if (localStorage.getItem("syswork-locked")) {
        await clear("Dispositivo bloqueado. Entre para continuar.");
        return;
      }
      const m = await api<Me>("me");
      const r = await api<Resources>("resources", "GET", undefined, m.member);
      await remember(m, r);
      setResources(r);
      setMe(m);
      setQueue(await pending(m.member));
      setAuth("");
    } catch (e) {
      if (
        e instanceof TypeError ||
        (e instanceof ApiError && e.status >= 500)
      ) {
        const c = await cached();
        if (c) {
          setMe(c.me);
          setResources(c.resources);
          setQueue(await pending(c.me.member));
        } else await clear("Conecte-se para iniciar uma sessão.");
      } else
        await clear(
          e instanceof ApiError && e.status === 401 ? "" : message(e),
        );
    } finally {
      setReady(true);
    }
  }, [clear]);
  useEffect(() => {
    void init();
    const routeChanged = () => {
      setRoute(location.hash.replace(/^#\/?/, "") || "painel");
      setMobile(false);
      setProfile(false);
      setToast("");
    };
    routeChanged();
    const net = () => {
      setOnline(navigator.onLine);
      if (navigator.onLine && active.current) void init();
    };
    net();
    const theme = localStorage.getItem("syswork-theme") === "dark";
    setDark(theme);
    document.documentElement.dataset.theme = theme ? "dark" : "light";
    window.addEventListener("hashchange", routeChanged);
    window.addEventListener("online", net);
    window.addEventListener("offline", net);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      void navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => {
          reg.active?.postMessage({
            type: "assets",
            urls: performance.getEntriesByType("resource").map((r) => r.name),
          });
        })
        .catch(() =>
          setToast("Instalação offline indisponível neste navegador."),
        );
    return () => {
      window.removeEventListener("hashchange", routeChanged);
      window.removeEventListener("online", net);
      window.removeEventListener("offline", net);
    };
  }, [init]);
  const sync = useCallback(async () => {
    if (!me) return [];
    if (flight.current) return flight.current;
    const current = me.member;
    flight.current = (async () => {
      try {
        const items = navigator.onLine
          ? await flush(me)
          : await pending(current);
        if (active.current === current) {
          setQueue(items);
          bump((x) => x + 1);
        }
        return items;
      } catch (e) {
        if (e instanceof ApiError && [401, 403].includes(e.status))
          await clear(
            "Entre novamente. As alterações locais foram preservadas.",
          );
        throw e;
      } finally {
        flight.current = null;
      }
    })();
    return flight.current;
  }, [me, clear]);
  useEffect(() => {
    if (!me) return;
    if (online) void sync().catch((e) => setToast(message(e)));
    const timer = setInterval(async () => {
      if (!(await cached()))
        await clear("Sessão local expirada. Entre novamente.");
    }, 30000);
    return () => clearInterval(timer);
  }, [me, online, sync, clear]);
  async function reload() {
    if (!me) return;
    if (navigator.onLine) {
      const r = await api<Resources>("resources", "GET", undefined, me.member);
      setResources(r);
      if (me.segment === "transportadora" && me.role === "admin") {
        const fresh = await api<Me>("me", "GET", undefined, me.member);
        setMe(fresh);
        await remember(fresh, r);
      } else await remember(me, r);
    }
    setQueue(await pending(me.member));
    bump((x) => x + 1);
  }
  async function save(
    path: string,
    method: string,
    entity: string,
    body: any,
    replaceId?: string,
  ) {
    if (!me) throw Error("Sessão expirada.");
    await enqueue(me, path, method, entity, body, replaceId);
    setQueue(await pending(me.member));
    if (flight.current) await flight.current;
    await sync();
    const left = await pending(me.member);
    return !left.some((x) => x.id === (body.mutationId || body.id));
  }
  useEffect(() => {
    const f = () => {
      void clear("Entre novamente. A fila deste dispositivo foi preservada.");
    };
    window.addEventListener("syswork-auth", f);
    return () => window.removeEventListener("syswork-auth", f);
  }, [clear]);
  if (!ready) return <Busy />;
  if (!me)
    return (
      <Login
        notice={authMsg}
        done={() => {
          localStorage.removeItem("syswork-locked");
          void init();
          navigate("painel");
        }}
      />
    );
  const [requested, id, intent, peer] = route.split("/");
  const section =
    requested === "painel" && !id && me.segment === "transportadora"
      ? ["comprador", "almoxarife"].includes(me.role)
        ? "compras"
        : me.role === "motorista"
          ? "inspecoes"
          : me.role === "tecnico_frota"
            ? "manutencao"
            : requested
      : requested;
  const fleet = me.segment === "transportadora";
  const menu = fleet ? fleetGroups : groups;
  const allowed = (s: string) =>
    s === "seguranca"
      ? true
      : fleet && s === "ativacao"
        ? me.role === "admin"
        : fleet &&
            me.intelligence === false &&
            ["intelligence", "relatorios"].includes(s)
          ? false
          : fleet
            ? ["comprador", "almoxarife"].includes(me.role)
              ? ["estoque", "compras"].includes(s)
              : s === "motoristas" || s === "alertas"
                ? can(me.role, "fleet_admin")
                : s === "inspecoes"
                  ? can(me.role, "fleet_admin") || me.role === "motorista"
                  : s === "manutencao"
                    ? can(me.role, "fleet_admin") ||
                      ["tecnico_frota", "financeiro"].includes(me.role)
                    : s === "members"
                      ? can(me.role, "team")
                      : [
                            "intelligence",
                            "relatorios",
                            "custos",
                            "abastecimentos",
                            "estoque",
                            "compras",
                          ].includes(s)
                        ? can(me.role, "fleet_cost_view")
                        : s === "sync"
                          ? can(me.role, "inspect")
                          : ["painel", "veiculos", "pneus"].includes(s) &&
                            can(me.role, "fleet_view")
            : (s !== "reports" || can(me.role, "export")) &&
              (s !== "settings" || can(me.role, "team")) &&
              !(
                ["integrations", "audit"].includes(s) && !can(me.role, "manage")
              ) &&
              !(
                me.role === "tecnico" &&
                ["customers", "vehicles", "members"].includes(s)
              );
  const title =
    fleet && section === "painel" && id
      ? "Mapa de eixos"
      : menu
          .map((g) => g.items.find((i) => i[0] === section)?.[1])
          .find(Boolean) ||
        (fleet
          ? "Frota"
          : section === "avisos"
            ? "Avisos"
            : "Ordens de serviço");
  const toggleTheme = () => {
    const root = document.documentElement;
    root.classList.add("themeSwitch");
    requestAnimationFrame(() =>
      requestAnimationFrame(() => root.classList.remove("themeSwitch")),
    );
    setDark(!dark);
    document.documentElement.dataset.theme = !dark ? "dark" : "light";
    localStorage.setItem("syswork-theme", !dark ? "dark" : "light");
  };
  let content;
  if (!allowed(section))
    content = <Empty>Seu perfil não permite esta consulta.</Empty>;
  else if (section === "seguranca") content = <Security key={me.member}/>;
  else if (fleet)
    content = (
      <Fleet
        focus={intent}
        peer={peer}
        section={section}
        id={id}
        inspect={intent === "aferir"}
      />
    );
  else if (section === "nova" && can(me.role, "draft")) content = <Editor />;
  else if (section === "local") {
    const q = queue.find((x) => x.id === id);
    const related = queue.filter((x) => x.entity === q?.entity && x.body.data);
    const latest = related.at(-1);
    content =
      q && q.state !== "pendente" && q.body.data ? (
        <Conflict change={q} />
      ) : latest && latest.state === "pendente" ? (
        <Editor
          id={latest.entity}
          version={latest.body.baseVersion + 1}
          initial={latest.body.data}
        />
      ) : (
        <Empty>Alteração indisponível.</Empty>
      );
  } else if (section === "editar" || section === "os")
    content = <OrderDetail id={id} editing={section === "editar"} />;
  else if (section === "reports") content = <Report />;
  else if (section === "settings") content = <Settings />;
  else if (section === "ordens") content = <OrdersList />;
  else if (section === "avisos") content = <Alerts />;
  else if (section === "sync") content = <Sync />;
  else if (section === "integrations" || section === "audit")
    content = <Journal jobs={section === "integrations"} />;
  else if (["customers", "services", "vehicles", "members"].includes(section))
    content = (
      <Registry
        key={section}
        kind={section as Exclude<keyof Resources, "policy" | "fleets">}
      />
    );
  else if (section === "painel") content = <Overview />;
  else
    content = (
      <Empty>
        Página indisponível. <a href="#/painel">Ir ao painel</a>
      </Empty>
    );
  return (
    <Context.Provider
      value={{
        me,
        resources,
        queue,
        online,
        revision,
        reload,
        sync,
        notice: setToast,
        save,
      }}
    >
      <CriticalApprovalPrompt key={me.member} member={me.member}/>
      <div
        className={
          "shell " +
          (collapsed ? "collapsed " : "") +
          (mobile ? "mobileOpen" : "")
        }
      >
        {mobile && (
          <button
            className="scrim"
            aria-label="Fechar navegação"
            onClick={() => setMobile(false)}
          />
        )}
        <aside>
          <div className="sideTop">
            <Brand />
            <button
              className="sideIcon"
              aria-label={
                collapsed ? "Expandir navegação" : "Recolher navegação"
              }
              aria-expanded={!collapsed}
              onClick={() => {
                setCollapsed(!collapsed);
                setMobile(false);
              }}
            >
              {collapsed ? (
                <PanelLeftOpen size={16} />
              ) : (
                <PanelLeftClose size={16} />
              )}
            </button>
          </div>
          <div className="org">
            <span className="orgIcon">
              <Building2 size={19} />
            </span>
            <div>
              <b>{me.org.replace(" · Demo", "")}</b>
              <small>{me.unit}</small>
            </div>
          </div>
          <nav aria-label="Navegação principal">
            {menu
              .filter((g) => g.items.some(([key]) => allowed(key)))
              .map((g) => (
                <div className="navGroup" key={g.label}>
                  <small>
                    {collapsed ? (
                      g.label
                    ) : (
                      <button
                        className="foldNav"
                        aria-expanded={!folded.includes(g.label)}
                        onClick={() =>
                          fold((prev) =>
                            prev.includes(g.label)
                              ? prev.filter((k) => k !== g.label)
                              : [...prev, g.label],
                          )
                        }
                      >
                        {g.label}
                        <ChevronRight size={12} />
                      </button>
                    )}
                  </small>
                  {g.items
                    .filter(([key]) => allowed(key))
                    .map(([key, name, Icon]) => (
                      <a
                        hidden={
                          !collapsed &&
                          folded.includes(g.label) &&
                          section !== key &&
                          !(section === "painel" && id && key === "veiculos")
                        }
                        title={name}
                        aria-label={name}
                        aria-current={
                          (fleet && section === "painel" && id
                            ? key === "veiculos"
                            : section === key) ||
                          (key === "ordens" &&
                            ["os", "nova", "editar"].includes(section))
                            ? "page"
                            : undefined
                        }
                        className={
                          (fleet && section === "painel" && id
                            ? key === "veiculos"
                            : section === key) ||
                          (key === "ordens" &&
                            ["os", "nova", "editar"].includes(section))
                            ? "active"
                            : ""
                        }
                        key={key}
                        href={"#/" + key}
                      >
                        <Icon size={18} />
                        <span>{name}</span>
                        {key === "sync" && queue.length > 0 && (
                          <b>{queue.length}</b>
                        )}
                      </a>
                    ))}
                </div>
              ))}
          </nav>
          <div className="sideBottom">
            {me.demo && (
              <span className="demo">
                <i /> Ambiente demonstrativo
              </span>
            )}
            <button
              className="person"
              onClick={() => {
                setProfile(!profile);
                setMobile(false);
              }}
              aria-expanded={profile}
            >
              <span className="avatar">
                {me.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <span>
                <b>{me.name}</b>
                <small>{me.role}</small>
              </span>
              <ChevronDown size={15} />
            </button>
          </div>
        </aside>
        <main className="workspace">
          <header>
            <div className="crumb">
              <button
                className="mobileMenu icon"
                aria-label="Abrir navegação"
                onClick={() => setMobile(true)}
              >
                <Menu size={20} />
              </button>
              <Building2 size={16} />
              <span>{me.unit}</span>
              <ChevronRight size={14} />
              {fleet && id && ["painel", "pneus"].includes(section) ? (
                <a href={section === "painel" ? "#/veiculos" : "#/pneus"}>
                  {section === "painel" ? "Veículos" : "Pneus"} /{" "}
                  {section === "painel" ? "Mapa" : "Perfil"}
                </a>
              ) : (
                <b>{title}</b>
              )}
            </div>
            <div className="actions">
              <CommandMenu
                key={me.member + me.unit + me.role}
                links={menu.flatMap((group) =>
                  group.items
                    .filter(([k]) => allowed(k))
                    .map(([key, name]) => ({ key, name })),
                )}
              />
              {!fleet && (
                <a
                  className="icon"
                  aria-label="Avisos da operação"
                  href="#/avisos"
                >
                  <Bell size={17} />
                </a>
              )}
              <button
                className="icon theme"
                onClick={toggleTheme}
                aria-label={dark ? "Tema claro" : "Tema escuro"}
              >
                {dark ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              {!fleet && can(me.role, "draft") && (
                <a href="#/nova" className="primary button">
                  <Plus size={17} /> Nova OS
                </a>
              )}
            </div>
          </header>
          <div className="content" data-page={section}>
            {profile && (
              <section className="panel formPanel profile">
                <div className="panelHead">
                  <h2>Perfil e unidade</h2>
                  <button
                    className="icon"
                    aria-label="Fechar perfil"
                    onClick={() => setProfile(false)}
                  >
                    <X size={16} />
                  </button>
                </div>
                <p>
                  {me.name} · {me.role}
                </p>
                <label>
                  Unidade ativa
                  <select
                    value={me.member}
                    onChange={async (e) => {
                      try {
                        await api(
                          "switch",
                          "POST",
                          { member: e.target.value },
                          me.member,
                        );
                        await lock();
                        await init();
                        navigate("painel");
                      } catch (e) {
                        setToast(message(e));
                      }
                    }}
                  >
                    {me.memberships.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.org} · {m.unit}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  onClick={async () => {
                    localStorage.setItem("syswork-locked", "1");
                    let msg = queue.length
                      ? "Fila preservada. Entre com a mesma conta para continuar."
                      : "";
                    try {
                      if (navigator.onLine)
                        await api("logout", "POST", {}, me.member);
                      else
                        msg =
                          "Dispositivo bloqueado. A sessão no servidor expira em até oito horas.";
                    } catch {
                      msg =
                        "Dispositivo bloqueado. Encerramento remoto indisponível.";
                    }
                    await clear(msg);
                    setProfile(false);
                  }}
                >
                  <LogOut size={15} /> Sair da conta
                </button>
              </section>
            )}
            {!online && (
              <p className="alert">
                <CloudOff size={16} />{" "}
                {fleet
                  ? section === "inspecoes"
                    ? "Sem conexão. As inspeções ficam na fila até a sincronização."
                    : can(me.role, "inspect")
                      ? "Sem conexão. Aferições e quilometragem ficam na fila."
                      : "Sem conexão. Reconecte para atualizar os dados."
                  : "Sem conexão. Rascunhos são salvos neste dispositivo."}
              </p>
            )}
            {toast && (
              <div className="toast" role="status">
                <CloudCheck size={16} />
                {toast}
                <button
                  className="icon"
                  aria-label="Dispensar mensagem"
                  onClick={() => setToast("")}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <div className="surfacePage" key={me.member + route}>
              {content}
            </div>
          </div>
        </main>
      </div>
    </Context.Provider>
  );
}
