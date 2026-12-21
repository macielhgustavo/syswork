"use client";
import { useRouteFilter, useInvestigation } from "./filters";
import Intelligence from "./intelligence";
import Signals from "./signals";
import { ChartNoAxesCombined, Bell, Files } from "lucide-react";
import Activation, { Security } from "./activation";
import { ShieldCheck, ListChecks } from "lucide-react";
import Supplies from "./supplies";
import { Fuel, Warehouse, ShoppingCart } from "lucide-react";
import Command from "./fleet-command";
import OperationsPage from "./operations";
import {
  LayoutDashboard,
  Wrench,
  ContactRound,
  ClipboardCheck,
} from "lucide-react";
import { useState } from "react";
import {
  Truck,
  CircleDot,
  RefreshCw,
  UsersRound,
  ReceiptText,
  Plus,
  ChevronRight,
  Gauge,
} from "lucide-react";
import { can } from "../../../packages/domain";
import { arrange, paints, chassis, tread } from "./materials";
import {
  positionsOf,
  axleLayouts,
  tireStatuses,
} from "../../../packages/domain/frota";
import { Busy, Empty } from "../../../packages/ui";
import { useRead, useWork } from "../lib/context";
import {
  Action,
  Amount,
  cents,
  Cpk,
  distance,
  Km,
  value,
  type Catalog,
  type Vehicle,
  type VehicleMap,
  type Rows,
  type Tire,
} from "./fleet-shared";
import TireDetail from "./fleet-tire";
import { TruckMap, Composition } from "./fleet-truck";
import { Costs, Readings } from "./fleet-review";
import Registry from "./registry";

export const fleetGroups = [
  {
    label: "Operação",
    items: [
      ["painel", "Central", LayoutDashboard],
      ["veiculos", "Veículos", Truck],
      ["motoristas", "Motoristas", ContactRound],
      ["inspecoes", "Inspeções", ClipboardCheck],
      ["pneus", "Pneus", CircleDot],
    ],
  },
  {
    label: "Suprimentos e manutenção",
    items: [
      ["manutencao", "Manutenção", Wrench],
      ["abastecimentos", "Abastecimentos", Fuel],
      ["estoque", "Estoque", Warehouse],
      ["compras", "Compras", ShoppingCart],
    ],
  },
  {
    label: "Gestão",
    items: [
      ["intelligence", "Intelligence", ChartNoAxesCombined],
      ["alertas", "Alertas", Bell],
      ["relatorios", "Relatórios", Files],
      ["custos", "Custos", ReceiptText],
      ["sync", "Sincronização", RefreshCw],
      ["members", "Equipe", UsersRound],
      ["ativacao", "Primeiros passos", ListChecks],
      ["seguranca", "Minha segurança", ShieldCheck],
    ],
  },
] as const;

export default function Fleet({
  focus,
  peer,
  inspect,
  section,
  id,
}: {
  section: string;
  inspect?: boolean;
  focus?: string;
  peer?: string;
  id?: string;
}) {
  const { me } = useWork();
  return (
    <div className="fleet">
      {section === "ativacao" ? (
        <Activation key={me.member} />
      ) : section === "seguranca" ? (
        <Security key={me.member} />
      ) : section === "alertas" ? (
        <Signals key={me.member} />
      ) : section === "intelligence" || section === "relatorios" ? (
        <Intelligence
          key={section + me.member}
          library={section === "relatorios"}
        />
      ) : ["abastecimentos", "estoque", "compras"].includes(section) ? (
        <Supplies key={section} section={section} />
      ) : ["inspecoes", "motoristas", "manutencao"].includes(section) ? (
        <OperationsPage section={section} id={id} />
      ) : section === "painel" && !id ? (
        <Command />
      ) : section === "members" ? (
        <>
          <Registry kind="members" />
          <section className="panel formPanel">
            <h2>Nova filial</h2>
            <p>
              Você receberá acesso administrativo. Troque de unidade pelo perfil
              para convidar a equipe.
            </p>
            <Action
              plain
              label="Criar filial"
              success="Filial criada. Selecione a nova unidade pelo perfil."
              build={(d) => ({
                path: "branches",
                body: { name: value(d, "name") },
              })}
            >
              <label>
                Nome da filial
                <input name="name" required maxLength={100} />
              </label>
            </Action>
          </section>
        </>
      ) : section === "custos" ? (
        <Costs tire={id} />
      ) : section === "sync" ? (
        <Readings />
      ) : section === "pneus" ? (
        id ? (
          <TireDetail id={id} inspect={inspect} />
        ) : (
          <Inventory />
        )
      ) : id ? (
        <MapView id={id} focus={focus} peer={peer} />
      ) : (
        <Vehicles />
      )}
    </div>
  );
}

// Silhuetas de configuração, sem inferir a ocupação das posições.
function layoutImage(layout: string) {
  const { spots, height } = arrange(layout, positionsOf(layout, 0));
  const wheels = Array.from(
    spots.values(),
    ({ x, y }) => `<g transform="translate(${x} ${y})">${tread}</g>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${height} 340"><defs>${paints}</defs><g transform="translate(0 470) rotate(-90)">${chassis(layout)}${wheels}</g></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}
const drawings = Object.fromEntries(
  Object.keys(axleLayouts).map((k) => [k, layoutImage(k)]),
);
function Vehicles() {
  const { me, online } = useWork();
  const { data, error } = useRead<Rows<Vehicle>>("frota/vehicles");
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useRouteFilter("vehicle");
  const [view, setView] = useRouteFilter("view");
  const [scope, setScope] = useRouteFilter("scope");
  const rows = (data?.rows ?? []).filter(
    (v) =>
      (!scope ||
        (scope === "missing"
          ? v.active && v.odometer_km == null
          : scope === "active"
            ? v.active
            : !v.active)) &&
      [v.plate, v.brand, v.model, axleLayouts[v.axle_layout]?.label]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i />
            {me.unit}
          </div>
          <h1>Veículos</h1>
          <p>Abra uma placa para conferir os eixos ou atualizar o hodômetro.</p>
        </div>
        <div className="vehicleTools">
          <input
            type="search"
            aria-label="Buscar veículo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Placa, marca ou modelo"
          />
          {can(me.role, "fleet_admin") && (
            <button
              className="primary"
              disabled={!online}
              onClick={() => setAdding(!adding)}
            >
              <Plus size={16} />
              {adding ? "Cancelar" : "Novo veículo"}
            </button>
          )}
        </div>
      </div>
      <div className="filterRail">
        <div>
          <b>
            {rows.length} de {data?.rows.length ?? "—"}
          </b>{" "}
          veículos
        </div>
        {(search || scope) && (
          <button
            onClick={() => {
              setScope("");
              setSearch("");
            }}
          >
            Limpar filtros
          </button>
        )}
        <select
          aria-label="Condição do veículo"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="">Todos os veículos</option>
          <option value="active">Ativos</option>
          <option value="missing">Ativos sem hodômetro</option>
          <option value="inactive">Inativos</option>
        </select>
        <button
          aria-pressed={view === "list"}
          onClick={() => setView(view === "list" ? "" : "list")}
        >
          {view === "list" ? "Mostrar desenhos" : "Lista compacta"}
        </button>
      </div>
      {adding && (
        <section className="panel formPanel">
          <h2>Cadastro de veículo</h2>
          <Action
            label="Salvar veículo"
            build={(d) => {
              const axleLayout = value(d, "layout");
              return {
                path: "frota/vehicles",
                body: {
                  plate: value(d, "plate"),
                  brand: value(d, "brand"),
                  model: value(d, "model"),
                  kind: axleLayouts[axleLayout].vehicle,
                  axleLayout,
                  spares: Number(d.get("spares")),
                  odometerKm: value(d, "km") ? Number(d.get("km")) : null,
                },
                next: (id) => "painel/" + id,
              };
            }}
          >
            <div className="fields">
              <label>
                Placa
                <input
                  name="plate"
                  placeholder="ABC1D23"
                  required
                  maxLength={8}
                />
              </label>
              <label>
                Configuração de eixos
                <select name="layout">
                  {Object.entries(axleLayouts).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Marca
                <input name="brand" maxLength={60} />
              </label>
              <label>
                Modelo
                <input name="model" maxLength={120} />
              </label>
              <label>
                Estepes
                <select name="spares" defaultValue="1">
                  <option>0</option>
                  <option>1</option>
                  <option>2</option>
                </select>
              </label>
              <Km optional />
            </div>
          </Action>
        </section>
      )}
      {error ? (
        <Empty>{error}</Empty>
      ) : !data ? (
        <Busy />
      ) : !rows.length ? (
        <Empty>
          {search
            ? "Nenhum veículo encontrado. Revise a busca."
            : "Não há veículos nesta filial."}
        </Empty>
      ) : (
        <div className={view === "list" ? "plateList" : "fleetGrid"}>
          {rows.map((v) => (
            <a
              className="panel vehicleCard"
              key={v.id}
              href={"#/painel/" + v.id}
            >
              <div className="panelHead">
                <strong>
                  {v.plate}
                  {!v.active && " · Inativo"}
                </strong>
                <ChevronRight size={18} />
              </div>
              <img
                className="vehicleDrawing"
                alt=""
                loading="lazy"
                src={drawings[v.axle_layout]}
              />
              <p>
                {v.brand} {v.model} · {axleLayouts[v.axle_layout]?.label} ·{" "}
                {v.mounted} montados
              </p>
              <div className="fleetMeter">
                <Gauge size={17} />
                {distance(v.odometer_km)}
              </div>
            </a>
          ))}
        </div>
      )}
    </>
  );
}

function MapView({
  id,
  focus,
  peer,
}: {
  id: string;
  focus?: string;
  peer?: string;
}) {
  const link = useInvestigation();
  const { me } = useWork();

  const { data, error } = useRead<VehicleMap>("frota/vehicles/" + id);
  if (!data) return error ? <Empty>{error}</Empty> : <Busy />;
  const { vehicle: v } = data;
  return (
    <>
      <a className="back" href="#/veiculos">
        ← Veículos
      </a>
      <div className="pageHead">
        <div>
          <h1>{v.plate}</h1>
          <p>
            {axleLayouts[v.axle_layout]?.label} · {v.brand} {v.model}
          </p>
        </div>
        {can(me.role, "tire_move") && (
          <a className="button primary" href="#/pneus">
            Escolher pneu para montar
          </a>
        )}
      </div>
      <nav className="odActions" aria-label="Investigar placa">
        {can(me.role, "fleet_admin") && (
          <>
            <a
              className="odMaintenance"
              {...link("manutencao", {
                maintenancePlate: v.plate.toLowerCase(),
              })}
            >
              Ordens da placa
            </a>
            <a {...link("inspecoes", { checkPlate: v.plate.toLowerCase() })}>
              Histórico de inspeções
            </a>
          </>
        )}
        {can(me.role, "fleet_cost_view") && (
          <>
            <a
              className="odFuel"
              {...link("abastecimentos", { "abastecimentos-text": v.plate })}
            >
              Abastecimentos
            </a>
            {me.intelligence !== false && (
              <a {...link("intelligence", { "bi.setVehicle": v.id })}>
                Analisar período
              </a>
            )}
          </>
        )}
      </nav>
      <TruckMap data={data} focus={focus} peer={peer} />
      <Composition data={data} />
    </>
  );
}

function Inventory() {
  const { me, online } = useWork();
  const [q, search] = useRouteFilter("tire"),
    [adding, setAdding] = useState(false);
  const [page, changePage] = useRouteFilter("tirePage");
  return (
    <>
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i />
            {me.unit}
          </div>
          <h1>Pneus</h1>
          <p>Consulte a carcaça pelo número de fogo, placa, marca ou modelo.</p>
        </div>
        {can(me.role, "fleet_admin") && (
          <button
            className="primary"
            disabled={!online}
            onClick={() => setAdding(!adding)}
          >
            <Plus size={16} />
            {adding ? "Cancelar" : "Novo pneu"}
          </button>
        )}
      </div>
      {adding && <NewTire />}
      <section className="panel formPanel">
        <label>
          Buscar pneu
          <input
            type="search"
            maxLength={40}
            placeholder="Número de fogo ou placa"
            value={q}
            onChange={(e) => {
              changePage("");
              search(e.target.value);
            }}
          />
        </label>
        <TireTable page={Number(page) || 1} changePage={changePage} query={q} clear={() => search("")} />
      </section>
    </>
  );
}

function NewTire() {
  const { data, error } = useRead<Catalog>("frota/catalog");
  if (!data) return error ? <Empty>{error}</Empty> : <Busy />;
  return (
    <section className="panel formPanel">
      <h2>Cadastro de pneu</h2>
      <p>O valor de compra aguarda aprovação do gestor ou financeiro.</p>
      <Action
        label="Salvar pneu"
        build={(d) => ({
          path: "frota/tires",
          body: {
            fireNumber: value(d, "fire"),
            model: value(d, "model"),
            size: value(d, "size"),
            dot: value(d, "dot"),
            life: Number(d.get("life")),
            costCents: cents(d),
          },
          next: (id) => "pneus/" + id,
        })}
      >
        <div className="fields">
          <label>
            Número de fogo
            <input name="fire" required maxLength={20} />
          </label>
          <label>
            Marca e modelo
            <select name="model" required>
              {data.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.brand_name} · {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Medida
            <select name="size" required>
              {data.sizes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            DOT (semana e ano)
            <input name="dot" placeholder="1125" maxLength={4} />
          </label>
          <label>
            Vida atual
            <input
              name="life"
              type="number"
              defaultValue={0}
              min={0}
              max={9}
              required
            />
          </label>
          <Amount optional />
        </div>
      </Action>
      <details>
        <summary>Sugerir ao catálogo global</summary>
        <p>Cadastre apenas especificações genéricas, sem dados da empresa.</p>
        {(["brands", "models", "sizes", "retreaders"] as const).map((kind) => (
          <Action
            key={kind}
            plain
            label="Enviar para moderação"
            success="Sugestão encaminhada à Syswork."
            build={(d) => ({
              path: "frota/catalog/" + kind,
              body: {
                name: value(d, "name"),
                ...(kind === "models" ? { brand: value(d, "brand") } : {}),
              },
            })}
          >
            {kind === "models" && (
              <label>
                Marca
                <select name="brand" required>
                  {data.brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {
                {
                  brands: "Nova marca",
                  models: "Novo modelo",
                  sizes: "Nova medida",
                  retreaders: "Nova recapadora",
                }[kind]
              }
              <input required name="name" />
            </label>
          </Action>
        ))}
      </details>
    </section>
  );
}

const columns = [
  { accessorKey: "fire_number", header: "Nº de fogo" },
  { accessorKey: "status", header: "Situação" },
  { accessorKey: "km", header: "Rodagem" },
  { accessorKey: "min_groove", header: "Sulco" },
];
function TireTable({
  page,
  changePage,
  query,
  clear,
}: {
  page: number;
  changePage: (page: string) => void;
  query: string;
  clear: () => void;
}) {
  const [sorting, sort] = useRouteFilter("tireOrder"),
    [risk, set] = useRouteFilter("risk"),
    [mounted, restrict] = useRouteFilter("onlyMounted");
  const [column, direction] = sorting.split(":");
  const params = new URLSearchParams();
  if (query.trim()) params.set("q",query.trim());
  if (mounted) params.set("status","montado");
  if (risk) params.set("risk",risk);
  if (page > 1) params.set("page",String(page));
  if (column) {
    params.set("sort",column);
    params.set("direction",direction);
  }
  const { data, error } = useRead<Rows<Tire> & {total:number;pageSize:number}>(
    "frota/tires" + (params.size ? "?" + params : ""),
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <b aria-live="polite">{data ? `${data.total ?? data.rows.length} pneus` : ""}</b>
        {mounted && (
          <button onClick={() => {changePage(""); restrict("");}}>Somente montados ×</button>
        )}
        {(query || mounted || risk || sorting || page > 1) && (
          <button
            onClick={() => {
              set("");
              restrict("");
              clear();
              sort("");
              changePage("");
            }}
          >
            Limpar filtros
          </button>
        )}
        <select
          aria-label="Condição do pneu"
          className="riskFilter"
          value={risk}
          onChange={(e) => {changePage(""); set(e.target.value);}}
        >
          <option value="">Todas as condições</option>
          <option value="critico">Crítico</option>
          <option value="atencao">Atenção</option>
          <option value="ok">Regular</option>
          <option value="none">Sem aferição</option>
        </select>
      </div>
      <div className="sortBar">
        {columns.map(({accessorKey,header}) => (
          <button
            key={accessorKey}
            aria-pressed={column === accessorKey}
            onClick={() => {
              changePage("");
              sort(column !== accessorKey ? accessorKey+":asc" :
                direction==="asc" ? accessorKey+":desc" : "");
            }}
          >
            {header} {column !== accessorKey ? "↕" : direction==="asc" ? "↑" : "↓"}
          </button>
        ))}
      </div>
      {error ? <Empty>{error}</Empty> : !data && <Busy />}
      {(page > 1 || (data && data.total > data.pageSize)) && (
        <div className="pagination">
          <button disabled={page===1} onClick={()=>changePage(String(page-1))}>Anterior</button>
          Página {page}
          <button disabled={!data || page*data.pageSize >= data.total}
            onClick={()=>changePage(String(page+1))}>Próxima página</button>
        </div>
      )}
      {data?.rows.map((t) => (
        <a key={t.id} href={"#/pneus/" + t.id} className="tireRow">
          <span>
            <strong>{t.fire_number}</strong>
            <small>
              {t.brand} · {t.model}
            </small>
          </span>
          <span>
            {tireStatuses[t.status]}
            <small>{t.plate ? t.plate + " · " + t.position : t.size}</small>
          </span>
          <span>
            {t.km_incomplete ? "KM incompleto" : distance(t.km)}
            <small>
              <Cpk tire={t} />
            </small>
          </span>
          <span className={"tireLevel " + (t.level ?? "")}>
            {t.min_groove === null
              ? "Sem aferição"
              : (t.min_groove / 10).toFixed(1).replace(".", ",") +
                " mm · " +
                { critico: "Crítico", atencao: "Atenção", ok: "Regular" }[
                  t.level ?? ""
                ]}
          </span>
        </a>
      ))}
      {data && !data.rows.length && (
        <Empty>{risk || mounted ? "Sem pneus nessa condição para a busca atual." : "Nenhum pneu encontrado nesta filial."}</Empty>
      )}
    </>
  );
}
