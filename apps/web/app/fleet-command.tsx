import { BasisPanel } from "./signature-panels";
import { useState } from "react";
import { SignalCount } from "./signals";
import AxleProfile from "./axle-profile";
import { PieChart, Pie } from "recharts";
import { SupplyPulse } from "./supplies";
import { OperationsPulse } from "./operations";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import type { z } from "zod";
import type { summary } from "../../../packages/contracts/frota";
import { formatCpk } from "../../../packages/domain/frota";
import { useRead, useWork } from "../lib/context";

const money = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function Bars({ rows }: { rows: [string, number][] }) {
  const max = rows.reduce((sum, [, count]) => sum + count, 0);
  return (
    <div className="inventoryViz">
      {max > 0 && (
        <div className="ring" aria-hidden="true">
          <b>{max}</b>
          <PieChart accessibilityLayer={false} width={144} height={144}>
            <Pie
              data={rows.map(([name, value], i) => ({
                name,
                value,
                fill: ["#1677dc", "#29ac94", "#e4a333", "#8797ac"][i],
              }))}
              dataKey="value"
              innerRadius={52}
              outerRadius={68}
              paddingAngle={2}
              stroke="none"
              isAnimationActive={false}
            />
          </PieChart>
        </div>
      )}
      <div className="distribution">
        {rows.map(([label, n]) => (
          <div key={label}>
            <span>{label}</span>
            <span aria-hidden="true">
              <i style={{ width: (n / (max || 1)) * 100 + "%" }} />
            </span>
            <b>
              {n} <small>{max ? Math.round((n * 100) / max) + "%" : "—"}</small>
            </b>
          </div>
        ))}
      </div>
    </div>
  );
}
export default function Command() {
  const { me, online, reload } = useWork();
  const { data: d, error } = useRead<z.infer<typeof summary>>("frota/summary");
  const f = d?.finance;
  const [basis, showBasis] = useState(false);
  return (
    <div className="command central">
      <div className="pageHead">
        <div>
          <div className="eyebrow">
            <i />
            {me.unit}
          </div>
          <h1>Central de operações</h1>
          <p>
            {online
              ? "Frota própria e pneus da filial"
              : "Cópia offline · os dados podem estar desatualizados"}
          </p>
        </div>
        <a className="button primary" href="#/veiculos">
          Abrir frota <ArrowUpRight size={16} />
        </a>
      </div>
      {error ? (
        <section className="panel" role="alert">
          {error}{" "}
          <button onClick={() => void reload()}>Tentar novamente</button>
        </section>
      ) : !d ? (
        <div className="commandWait" role="status">
          Carregando indicadores…
        </div>
      ) : (
        <>
          <section className="panel strip" aria-label="Resumo da filial">
            {f && (
              <div>
                <button
                  className="sigLink"
                  aria-expanded={basis}
                  onClick={() => showBasis(!basis)}
                >
                  CPK dos pneus
                </button>
                <strong>{f.includedCost ? formatCpk(f.cpk) : "—"}</strong>
                <small>
                  {f.eligible} de {d.tires} com km válidos ·{" "}
                  {f.cpk == null || !f.includedCost
                    ? "indisponível"
                    : f.unpaid
                      ? f.unpaid + " sem custo aprovado"
                      : f.pending || f.eligible < d.tires
                        ? "parcial"
                        : "só custos aprovados"}
                </small>
              </div>
            )}
            <div>
              <span>Veículos ativos</span>
              <strong>
                {d.active} <small>/ {d.vehicles}</small>
              </strong>
              <small>{d.missingKm} ativos sem hodômetro</small>
            </div>
            <div>
              <span>Pneus montados</span>
              <strong>{d.mounted}</strong>
              <small>{d.unchecked} sem aferição nesta vida</small>
            </div>
            <div>
              <span>Sulco crítico</span>
              <strong className={d.critical ? "urgent" : ""}>
                {d.critical}
              </strong>
              <small>Montados abaixo de 1,6 mm</small>
            </div>
          </section>
          {basis && f && <BasisPanel />}
          {!d.vehicles && !d.tires && (
            <p>
              Filial sem cadastros. Acesse Veículos ou Pneus para começar com um
              administrador.
            </p>
          )}
          <div className="commandGrid">
            <AxleProfile priority={d.priorities[0]?.plate ?? undefined} />
            <section className="panel">
              <h2>Prioridades do pátio</h2>
              <p>
                {d.critical
                  ? "Prioridade alta · confira os menores sulcos antes de liberar o veículo. Até cinco leituras por filial."
                  : "Nenhum sulco crítico registrado nos pneus montados."}
              </p>
              {d.priorities.map((t) => (
                <a key={t.id} href={"#/pneus/" + t.id}>
                  <b>{t.fire}</b> {t.plate}
                  <strong className="urgent">
                    {(t.groove / 10).toFixed(1).replace(".", ",")} mm
                  </strong>
                  <ChevronRight size={16} />
                </a>
              ))}
              <a href="#/pneus">
                Pneus em atenção <strong>{d.attention}</strong>
                <ChevronRight size={16} />
              </a>
              {d.conflicts !== undefined && (
                <a href="#/sync">
                  Conflitos em aberto <strong>{d.conflicts}</strong>
                  <ChevronRight size={16} />
                </a>
              )}
              {f && (
                <a href="#/custos">
                  Custos aguardando decisão <strong>{f.pending}</strong>
                  <ChevronRight size={16} />
                </a>
              )}
              {["admin", "gestor_frota"].includes(me.role) && (
                <SignalCount key={me.member} />
              )}
            </section>
          </div>{" "}
          {["admin", "gestor_frota", "financeiro"].includes(me.role) && (
            <>
              {" "}
              <OperationsPulse />
              {online && <SupplyPulse />}
            </>
          )}
          <div className="bottomStats">
            <section className="panel">
              <h2>Inventário de pneus</h2>
              <p>{d.tires} no total · incluindo descartados</p>
              <Bars
                rows={[
                  ["Montados", d.mounted],
                  ["Em estoque", d.storage],
                  ["Em recapagem", d.retreading],
                  ["Descartados", d.discarded],
                ]}
              />
            </section>
            {f && (
              <section className="panel spend">
                <div>
                  <h2>Custos aprovados na filial</h2>
                  <p>Pneus · por data de aprovação</p>
                  <strong>{money(f.approved)}</strong> no total
                  {f.previous > 0 && (
                    <p className="comparison">
                      {(f.current / f.previous - 1).toLocaleString("pt-BR", {
                        style: "percent",
                        maximumFractionDigits: 1,
                        signDisplay: "exceptZero",
                      })}{" "}
                      nos últimos 30 dias em relação aos 30 anteriores
                    </p>
                  )}
                </div>
                <div>
                  {(
                    [
                      ["Últimos 30 dias", f.current],
                      ["30 dias anteriores", f.previous],
                    ] as const
                  ).map(([label, v]) => (
                    <div key={label}>
                      {label}
                      <b>{money(v)}</b>
                      <i
                        aria-hidden="true"
                        style={{
                          width:
                            (v / Math.max(f.current, f.previous, 1)) * 100 +
                            "%",
                        }}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
