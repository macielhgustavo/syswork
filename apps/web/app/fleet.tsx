"use client";
import Command from "./fleet-command";
import OperationsPage from "./operations";
import { LayoutDashboard, Wrench, ContactRound, ClipboardCheck } from "lucide-react";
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
import { axleLayouts, tireStatuses } from "../../../packages/domain/frota";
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
import { SlotDetail, TruckMap } from "./fleet-truck";
import { Costs, Readings } from "./fleet-review";
import Registry from "./registry";

export const fleetGroups = [
  {
    label: "TRANSPORTADORA",
    items: [
      ["painel", "Central", LayoutDashboard],
      ["veiculos", "Veículos", Truck],
      ["motoristas","Motoristas",ContactRound],
      ["inspecoes","Inspeções",ClipboardCheck],
      ["manutencao","Manutenção",Wrench],
      ["pneus", "Pneus", CircleDot],
      ["custos", "Custos", ReceiptText],
      ["sync", "Sincronização", RefreshCw],
      ["members", "Equipe", UsersRound],
    ],
  },
] as const;

export default function Fleet({
  section,
  id,
}: {
  section: string;
  id?: string;
}) {
  return (
    <div className="fleet">
      {["inspecoes","motoristas","manutencao"].includes(section)?<OperationsPage section={section} id={id}/>:section === "painel" && !id ? <Command /> : section === "members" ? (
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
        <Costs />
      ) : section === "sync" ? (
        <Readings />
      ) : section === "pneus" ? (
        id ? (
          <TireDetail id={id} />
        ) : (
          <Inventory />
        )
      ) : id ? (
        <MapView id={id} />
      ) : (
        <Vehicles />
      )}
    </div>
  );
}

function Vehicles() {
  const { me, online } = useWork();
  const { data, error } = useRead<Rows<Vehicle>>("frota/vehicles");
  const [adding, setAdding] = useState(false);
  const rows = data?.rows ?? [];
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
        <Empty>Não há veículos nesta filial.</Empty>
      ) : (
        <div className="fleetGrid">
          {rows.map((v) => (
            <a
              className="panel vehicleCard"
              key={v.id}
              href={"#/painel/" + v.id}
            >
              <div className="panelHead">
                <Truck size={23} />
                <strong>{v.plate}</strong>
                <ChevronRight size={18} />
              </div>
              <p>
                {axleLayouts[v.axle_layout]?.label} · {v.mounted} montados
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

function MapView({ id }: { id: string }) {
  const { me } = useWork();
  const [picked, setPicked] = useState<string | null>(null);
  const { data, error } = useRead<VehicleMap>("frota/vehicles/" + id);
  if (!data) return error ? <Empty>{error}</Empty> : <Busy />;
  const { vehicle: v, positions } = data;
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
      <div className="fleetSplit">
        <section className="panel formPanel">
          <h2>Mapa de eixos</h2>
          <p>
            Veículo visto de cima, com a frente no alto. Selecione uma posição
            para ver o pneu.
          </p>
          <TruckMap
            layout={v.axle_layout}
            positions={positions}
            selected={picked}
            onSelect={(code) => {
              setPicked(code);
              // Em telas estreitas o detalhe fica abaixo do mapa.
              if (matchMedia("(max-width: 980px)").matches)
                requestAnimationFrame(() =>
                  document
                    .getElementById("slotDetail")
                    ?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
                );
            }}
          />
        </section>
        <div className="fleetSide">
          <section
            id="slotDetail"
            className="panel formPanel"
            aria-live="polite"
          >
            <h2>Pneu selecionado</h2>
            <SlotDetail
              slot={positions.find((p) => p.code === picked)}
              canMove={can(me.role, "tire_move")}
            />
          </section>
          <section className="panel formPanel">
            <h2>Hodômetro</h2>
            <strong className="fleetNumber">{distance(v.odometer_km)}</strong>
            {can(me.role, "tire_move") && (
              <Action
                reading
                label="Registrar KM"
                build={(d) => ({
                  path: "frota/readings",
                  body: { target: id, kind: "km", km: Number(d.get("km")) },
                })}
              >
                <Km label="Nova leitura (km)" />
              </Action>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Inventory() {
  const { me, online } = useWork();
  const [q, search] = useState(""),
    [adding, setAdding] = useState(false);
  const { data, error } = useRead<Rows<Tire>>(
    "frota/tires" + (q ? "?q=" + encodeURIComponent(q) : ""),
  );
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
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {error ? (
          <Empty>{error}</Empty>
        ) : !data ? (
          <Busy />
        ) : data.rows.length ? (
          data.rows.map((t) => (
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
                  : (t.min_groove / 10).toFixed(1) +
                    " mm · " +
                    { critico: "Crítico", atencao: "Atenção", ok: "Regular" }[
                      t.level ?? ""
                    ]}
              </span>
            </a>
          ))
        ) : (
          <Empty>Nenhum pneu encontrado nesta filial.</Empty>
        )}
        {data?.rows.length === 200 && (
          <p>Primeiros 200 resultados. Refine a busca.</p>
        )}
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
        <summary>Adicionar ao catálogo compartilhado</summary>
        <p>Cadastre apenas especificações genéricas, sem dados da empresa.</p>
        {(["brands", "models", "sizes", "retreaders"] as const).map((kind) => (
          <Action
            key={kind}
            plain
            label="Adicionar"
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
