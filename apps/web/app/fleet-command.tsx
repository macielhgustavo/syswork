import { BasisPanel } from "./signature-panels";
import { useRouteFilter, useInvestigation } from "./filters";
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
  const [show, change] = useRouteFilter("showBasis");
  const basis = show === "yes";
  const link = useInvestigation();
  const first = d?.priorities[0];
  const counts = d
    ? ([
        ["Crítico", d.critical, "#ff8585"],
        ["Atenção", d.attention, "#ffd077"],
        [
          "Regular",
          Math.max(0, d.mounted - d.critical - d.attention - d.unchecked),
          "#50d9bd",
        ],
        ["Sem leitura", d.unchecked, "#91a8c5"],
      ] as const)
    : [];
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
          <section
            className="dispatch"
            aria-label="Condição dos pneus montados"
          >
            <div>
              <span className="caption">
                {first ? "Prioridade de inspeção" : "Situação da filial"}
              </span>
              <h2>
                {first ? (
                  <>
                    {(first.groove / 10).toFixed(1).replace(".", ",")} mm
                    <span>
                      {first.fire} {first.plate && " · " + first.plate} · abaixo
                      de 1,6 mm
                    </span>
                  </>
                ) : d.unchecked ? (
                  "Completar as aferições"
                ) : d.attention ? (
                  "Revisar pneus em atenção"
                ) : d.mounted ? (
                  "Sem sulcos críticos registrados"
                ) : (
                  "Sem pneus montados"
                )}
              </h2>
              {first ? (
                <a href={"#/pneus/" + first.id}>
                  Ver histórico do pneu <ArrowUpRight size={16} />
                </a>
              ) : (
                <a href="#/pneus">
                  Abrir inventário <ArrowUpRight size={16} />
                </a>
              )}
            </div>
            <div>
              <div className="conditionTitle">
                Condição dos montados <b>{d.mounted} pneus</b>
              </div>
              <div className="conditionBar" aria-hidden="true">
                {counts.map(
                  ([k, n, c]) =>
                    n > 0 && <i key={k} style={{ flex: n, background: c }} />,
                )}
              </div>
              <div className="conditionLabels">
                {counts.map(([k, n, c]) => (
                  <span key={k}>
                    <i style={{ background: c }} />
                    {k} <b>{n}</b>
                  </span>
                ))}
              </div>
            </div>
          </section>
          <section className="panel strip" aria-label="Resumo da filial">
            {f && (
              <div>
                <button
                  className="sigLink"
                  aria-expanded={basis}
                  onClick={() => change(basis ? "" : "yes")}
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
              <small>
                {d.missingKm ? (
                  <a {...link("veiculos", { scope: "missing" })}>
                    {d.missingKm} ativos sem hodômetro ↗
                  </a>
                ) : d.active ? (
                  "Todos com hodômetro"
                ) : (
                  "Sem veículos ativos"
                )}
              </small>
            </div>
            <div>
              <span>Pneus montados</span>
              <strong>{d.mounted}</strong>
              <small>
                {d.unchecked ? (
                  <a
                    className="odMissing"
                    {...link("pneus", { risk: "none", onlyMounted: "1" })}
                  >
                    {d.unchecked} sem aferição nesta vida ↗
                  </a>
                ) : d.mounted ? (
                  "Todos com leitura nesta vida"
                ) : (
                  "Sem montagem para aferir"
                )}
              </small>
            </div>
            {f ? (
              <div>
                <a href="#/custos">Aprovado · 30 dias ↗</a>
                <strong>
                  {!d.tires && !f.current ? "—" : money(f.current)}
                </strong>
                <small>
                  {f.previous > 0
                    ? (f.current / f.previous - 1).toLocaleString("pt-BR", {
                        style: "percent",
                        signDisplay: "exceptZero",
                        maximumFractionDigits: 1,
                      }) + " sobre os 30 anteriores"
                    : "Sem base anterior positiva"}
                </small>
              </div>
            ) : (
              <div>
                <span>Sulco crítico</span>
                <strong className={d.critical ? "urgent" : ""}>
                  {d.critical}
                </strong>
                <small>Montados abaixo de 1,6 mm</small>
              </div>
            )}
          </section>
          {basis && f && <BasisPanel />}
          {!d.vehicles && !d.tires && (
            <section className="odEvidence">
              <div>
                <strong>Filial sem cadastros</strong>
                <p>
                  Comece pelas placas e pelos números de fogo. Após a montagem,
                  registre os sulcos e a pressão.
                </p>
              </div>
              {me.role === "admin" ? (
                <a href="#/ativacao">Validar lote de cadastros ↗</a>
              ) : (
                <a href="#/veiculos">Ver veículos ↗</a>
              )}
            </section>
          )}
          <div className="commandGrid">
            <AxleProfile priority={d.priorities[0]?.plate ?? undefined} />
            <section className="panel">
              <h2>Prioridades do pátio</h2>
              <p>
                {d.critical
                  ? "Confirme a condição antes da liberação. Até cinco posições críticas."
                  : !d.mounted
                    ? "Aguardando a primeira montagem."
                    : d.unchecked
                      ? "Há posições sem leitura. Confira antes de concluir a revisão."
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
              <a {...link("pneus", { risk: "atencao", onlyMounted: "1" })}>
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
                  <p>Pneus · aprovações, compensações e estornos por data de lançamento</p>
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
                            (Math.abs(v) / Math.max(Math.abs(f.current), Math.abs(f.previous), 1)) * 100 +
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
