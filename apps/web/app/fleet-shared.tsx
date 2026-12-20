"use client";
import { useRef, useState, type ReactNode } from "react";
import { can } from "../../../packages/domain";
import {
  formatCpk,
  movementTypes,
  type MovementType,
  type TireStatus,
} from "../../../packages/domain/frota";
import { useWork } from "../lib/context";
import { api, message, navigate } from "../lib/model";

export type Rows<T> = { rows: T[] };
export type Vehicle = {
  id: string;
  plate: string;
  axle_layout: string;
  model: string;
  brand: string;
  mounted: number;
  odometer_km: number | null;
  active: boolean;
};
export type Tire = {
  id: string;
  fire_number: string;
  version: number;
  life: number;
  status: TireStatus;
  position: string | null;
  vehicle: string | null;
  plate: string | null;
  model: string;
  brand: string;
  size: string;
  km: number;
  km_incomplete: boolean;
  cost?: number;
  cpk?: number | null;
  unverified?: boolean;
  movement_count?: number;
  spread?: number | null;
  inspected_at?: string | null;
  inspected_vehicle?: string | null;
  inspected_position?: string | null;
  min_groove: number | null;
  pressure_psi: number | null;
  level: string | null;
};
export type VehicleMap = {
  vehicle: Vehicle;
  positions: { code: string; axle: number; tire: Tire | null }[];
};
export type Catalog = {
  models: { id: string; name: string; brand_name: string }[];
  brands: { id: string; name: string }[];
  sizes: { id: string; name: string }[];
  retreaders: { id: string; name: string }[];
};
export const distance = (n: number | null) =>
  n === null ? "Sem leitura" : n.toLocaleString("pt-BR") + " km";
export const dateTime = (time: string, zone: string) =>
  new Date(time).toLocaleString("pt-BR", {
    timeZone: zone,
    dateStyle: "short",
    timeStyle: "short",
  });
export const eventName = (type: MovementType | "cadastro") =>
  type === "cadastro" ? "Compra" : movementTypes[type];
export const value = (data: FormData, name: string) =>
  String(data.get(name) ?? "").trim();
export const cents = (data: FormData) =>
  Math.round(Number(value(data, "cost")) * 100);
export function Cpk({ tire }: { tire: Tire }) {
  const { me } = useWork();
  if (!can(me.role, "fleet_cost_view") || tire.cpk === undefined) return null;
  return (
    <span>
      CPK ·{" "}
      {tire.unverified
        ? "Revisar legado"
        : tire.km_incomplete
          ? "Km parcial"
          : tire.cost === 0
            ? "Sem custo aprovado"
            : formatCpk(tire.cpk)}
    </span>
  );
}
export function Km({
  initial,
  optional = false,
  label = "Hodômetro (km)",
}: {
  initial?: number | null;
  optional?: boolean;
  label?: string;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        name="km"
        min="0"
        max="10000000"
        required={!optional}
        defaultValue={initial ?? ""}
      />
    </label>
  );
}
export function Amount({ optional = false }: { optional?: boolean }) {
  return (
    <label>
      Valor informado (R$)
      <input
        type="number"
        step="0.01"
        name="cost"
        min={optional ? 0 : 0.01}
        max="100000"
        required
      />
    </label>
  );
}

type Command = {
  path: string;
  body: Record<string, unknown>;
  next?: (id: string) => string;
};
export function Action({
  children,
  build,
  label,
  reading = false,
  success = "Registro salvo.",
  plain = false,
  disabled = false,
}: {
  children: ReactNode;
  build: (data: FormData) => Command;
  label: string;
  reading?: boolean;
  success?: string;
  plain?: boolean;
  disabled?: boolean;
}) {
  const { me, online, save, reload, notice } = useWork();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const intent = useRef<{
    key: string;
    mutationId: string;
    observedAt: string;
  } | null>(null);
  return (
    <form
      className="fleetAction"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = e.currentTarget;
        setBusy(true);
        setError("");
        try {
          const { path, body, next } = build(new FormData(form));
          const key = JSON.stringify([me.member, path, body]);
          if (intent.current?.key !== key)
            intent.current = {
              key,
              mutationId: crypto.randomUUID(),
              observedAt: new Date().toISOString(),
            };
          const { mutationId, observedAt } = intent.current;
          if (reading) {
            const done = await save(
              "frota/readings",
              "POST",
              String(body.target),
              { ...body, mutationId, observedAt },
            );
            notice(
              done
                ? "Leitura enviada. Confira o resultado em Sincronização."
                : "Leitura na fila deste dispositivo.",
            );
            navigate("sync");
            // Carry identifiers, never form contents, into this one history entry.
            try {
              history.replaceState(
                {
                  ...history.state,
                  inspectionRef: {
                    member: me.member,
                    branch: me.branch,
                    tenant: me.tenant,
                    role: me.role,
                    entity: body.target,
                    kind: body.kind,
                    mutationId,
                    observedAt,
                  },
                },
                "",
              );
            } catch {
              /* Queue and conflict list remain available. */
            }
          } else {
            if (!navigator.onLine) throw Error("Conecte-se para continuar.");
            const result = await api<{ id: string }>(
              path,
              "POST",
              plain ? body : { ...body, mutationId },
              me.member,
            );
            intent.current = null;
            form.reset();
            notice(success);
            if (next) navigate(next(result.id));
            await reload();
          }
        } catch (err) {
          setError(message(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary"
        disabled={disabled || busy || (!reading && !online)}
      >
        {busy ? "Aguarde…" : label}
      </button>
    </form>
  );
}
