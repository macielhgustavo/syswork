import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useRead } from "../lib/context";
import type { Rows, Vehicle, VehicleMap } from "./fleet-shared";
import { LEGAL_MIN_GROOVE } from "../../../packages/domain/frota";

function Depth({ id }: { id: string }) {
  const { data, error } = useRead<VehicleMap>("frota/vehicles/" + id);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Consultando aferições…</p>;
  const slots = data.positions.filter((s) => s.tire);
  const values = slots.flatMap((s) =>
    s.tire?.min_groove == null ? [] : [s.tire.min_groove],
  );
  const max = Math.max(40, Math.ceil(Math.max(...values) / 20) * 20);
  return (
    <>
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
  const [plate, select] = useState("");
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
        <Depth id={current.id} />
      ) : (
        <p>{data ? "Sem veículo ativo na filial." : "Carregando veículos…"}</p>
      )}
    </section>
  );
}
