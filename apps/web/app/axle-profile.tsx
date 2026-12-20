import { contrast } from "./signature";
import { useRouteFilter } from "./filters";
import { arrange, chassis, paints, TH, TW, tread } from "./materials";
import { useMemo } from "react";
import { ArrowUpRight } from "lucide-react";
import { useRead } from "../lib/context";
import type { Rows, Vehicle, VehicleMap } from "./fleet-shared";
import { LEGAL_MIN_GROOVE } from "../../../packages/domain/frota";

function Locator({
  data,
  code,
  focus,
}: {
  data: VehicleMap;
  code: string;
  focus: (v: string) => void;
}) {
  const layout = data.vehicle.axle_layout;
  const geometry = useMemo(
    () => arrange(layout, data.positions),
    [layout, data.positions],
  );
  const frame = useMemo(() => chassis(layout), [layout]);
  const slot = data.positions.find((v) => v.code === code);
  const tire = slot?.tire;
  return (
    <div className="locator">
      <svg
        viewBox={"0 0 " + geometry.height + " 372"}
        role="group"
        aria-label="Localizar pneu no veículo"
      >
        <defs dangerouslySetInnerHTML={{ __html: paints }} />
        <g transform="translate(0 486) rotate(-90)">
          <g dangerouslySetInnerHTML={{ __html: frame }} />
          {data.positions.map(({ tire: t, code: k }) => {
            const { x, y } = geometry.spots.get(k)!;
            if (!t) return null;
            const color =
              t.level === "critico"
                ? "#ff717a"
                : t.level === "atencao"
                  ? "#ffbf51"
                  : t.level === "ok"
                    ? "#68d4c8"
                    : "#9baec1";
            return (
              <a
                key={k}
                href={"#/pneus/" + t.id}
                aria-label={"Perfil " + t.fire_number + " na posição " + k}
                onFocus={() => focus(k)}
                onMouseEnter={() => focus(k)}
              >
                <g transform={"translate(" + x + " " + y + ")"}>
                  <g dangerouslySetInnerHTML={{ __html: tread }} />
                  <rect
                    x="-2"
                    y="-2"
                    width={TW + 4}
                    height={TH + 4}
                    rx="7"
                    fill={color}
                    fillOpacity={k === code ? 0.53 : 0.09}
                    stroke={color}
                    strokeWidth={k === code ? 6 : 2}
                  />
                </g>
              </a>
            );
          })}
        </g>
      </svg>
      <div>
        <small>
          {slot?.axle ? "Eixo " + slot.axle : "Reserva"} · {code}
        </small>
        <b>
          {tire?.min_groove == null
            ? "—"
            : (tire.min_groove / 10).toFixed(1).replace(".", ",") + " mm"}
        </b>
        <small>
          {tire?.pressure_psi == null
            ? "Sem pressão registrada"
            : tire.pressure_psi + " psi"}
        </small>
        {tire && <a href={"#/pneus/" + tire.id}>{tire.fire_number} ↗</a>}
        <a href={"#/painel/" + data.vehicle.id + (tire ? "/" + tire.id : "")}>
          Ver mapa ↗
        </a>
      </div>
    </div>
  );
}
function Depth({ id }: { id: string }) {
  const { data, error } = useRead<VehicleMap>("frota/vehicles/" + id);
  const [focus, change] = useRouteFilter("plot-" + id);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Consultando aferições…</p>;
  const slots = data.positions.filter((s) => s.tire);
  const current =
    slots.find((p) => p.code === focus) ??
    slots.reduce<(typeof slots)[number] | undefined>(
      (best, p) =>
        !best ||
        (p.tire?.min_groove ?? Infinity) < (best.tire?.min_groove ?? Infinity)
          ? p
          : best,
      undefined,
    );
  const pairs = slots
    .flatMap((a, i) =>
      slots.slice(i + 1).flatMap((b) => {
        const diff = contrast(a, b);
        if (diff === null || diff < 20) return [];
        const [low, high] =
          a.tire!.min_groove! <= b.tire!.min_groove! ? [a, b] : [b, a];
        return [{ low, high, diff }];
      }),
    )
    .sort(
      (a, b) =>
        a.low.tire!.min_groove! - b.low.tire!.min_groove! ||
        a.high.code.localeCompare(b.high.code, "pt-BR", { numeric: true }),
    );
  const values = slots.flatMap((s) =>
    s.tire?.min_groove == null ? [] : [s.tire.min_groove],
  );
  const max = Math.max(40, Math.ceil(Math.max(...values) / 20) * 20);
  return (
    <>
      {current && <Locator data={data} code={current.code} focus={change} />}
      {pairs.length > 0 && (
        <div className="odPairs">
          <strong>Conferir no eixo</strong>
          <small>
            Diferenças de pelo menos 2 mm entre mínimos na mesma medida e vida.
            As datas podem variar.
          </small>
          <div>
            {pairs.map(({ low, high, diff }) => (
              <a
                key={low.code + high.code}
                className="odCompare"
                href={
                  "#/painel/" + id + "/" + low.tire!.id + "/" + high.tire!.id
                }
              >
                {low.code} × {high.code}{" "}
                <b>
                  {(diff / 10).toLocaleString("pt-BR", {
                    minimumFractionDigits: 1,
                  })}{" "}
                  mm
                </b>{" "}
                ↗
              </a>
            ))}
          </div>
        </div>
      )}
      {values.length ? (
        <div className="depthPlot">
          {[0, 0.5, 1].map((f) => (
            <span
              aria-hidden="true"
              className="gridMark"
              key={f}
              style={{ bottom: 100 * f + "%" }}
            >
              {(max * f) / 10}
            </span>
          ))}
          <div
            className="limit"
            style={{ bottom: (100 * LEGAL_MIN_GROOVE) / max + "%" }}
          />
          {slots.map(({ code, tire: t }) => {
            if (!t) return null;
            const val = t.min_groove;
            const reading =
              val === null ? "—" : (val / 10).toFixed(1).replace(".", ",");
            const title =
              t.fire_number +
              " · " +
              code +
              " · " +
              (val === null ? "Sem leitura" : reading + " mm");
            return (
              <a
                key={code}
                title={title}
                data-focus={current?.code === code}
                onFocus={() => change(code)}
                onMouseEnter={() => change(code)}
                href={"#/pneus/" + t.id}
                aria-label={title}
              >
                <span
                  data-level={t.level}
                  style={{ height: (100 * (val ?? 0)) / max + "%" }}
                >
                  <b>{reading}</b>
                </span>
                <small>{code}</small>
              </a>
            );
          })}
        </div>
      ) : (
        <p>Nenhuma posição com sulco aferido nesta vida.</p>
      )}
      <div className="profileFoot">
        <span>
          {values.length} de {slots.length} com leitura · limite{" "}
          {(LEGAL_MIN_GROOVE / 10).toLocaleString("pt-BR")} mm
        </span>
        <a href={"#/painel/" + id}>
          Mapa de eixos <ArrowUpRight size={15} />
        </a>
      </div>
    </>
  );
}
export default function AxleProfile({ priority }: { priority?: string }) {
  const { data, error } = useRead<Rows<Vehicle>>("frota/vehicles");
  const [plate, select] = useRouteFilter("plotPlate");
  const fleet = data?.rows.filter((v) => v.active) ?? [];
  const current =
    fleet.find((v) => v.id === plate) ??
    fleet.find((v) => v.plate === priority) ??
    fleet.find((v) => v.mounted) ??
    fleet[0];
  return (
    <section className="panel depthProfile">
      <div className="profileHead">
        <h2>
          Sulco mínimo por posição <small>mm</small>
        </h2>
        {current && (
          <select
            aria-label="Veículo do gráfico de sulcos"
            value={current.id}
            onChange={(e) => select(e.target.value)}
          >
            {fleet.map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate}
              </option>
            ))}
          </select>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : current ? (
        <Depth key={current.id} id={current.id} />
      ) : (
        <p>{data ? "Sem veículo ativo na filial." : "Carregando veículos…"}</p>
      )}
    </section>
  );
}
