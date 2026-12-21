"use client";
import { useState } from "react";
import { brl } from "../../../packages/domain";
import { formatCpk } from "../../../packages/domain/frota";
import { useRead, useWork } from "../lib/context";
import { api, message } from "../lib/model";
import { dateTime, distance } from "./fleet-shared";

type Option = {
  period: string;
  origin: string;
  stamp: string;
  historical: boolean;
  target: string;
  label: string;
  kind: "km" | "custo";
  original: number;
};
type Impact = Option & {
  limits?: { minimum: number; maximum: number };
  proposed: number;
  effects: {
    fire: string;
    life: number;
    before: number | null;
    after: number | null;
    distance: number;
    nextKm: number;
  }[];
};
type Row = {
  id: string;
  impact: Impact;
  reason: string;
  author: string;
  at: string;
  accepted: boolean | null;
  can_review: boolean;
  reversed: boolean;
  reviewed_at: string | null;
  review: string;
  reviewer: string;
};
const path = "frota/adjustments";
const month = (period: string) => period.split("-").reverse().join("/");
type Period = {
  period: string;
  open: boolean;
  approved: number;
  adjustments: number;
  reversals: number;
  total: number;
};
const amount = (item: Option, n: number) =>
  item.kind === "km" ? distance(n) : brl(n);

function Summary({ item }: { item: Impact }) {
  return (
    <div aria-live="polite">
      <strong>
        {item.label} · {amount(item, item.original)} →{" "}
        {amount(item, item.proposed)}
      </strong>
      {item.kind === "custo" && item.period && (
        <p>
          Origem: {month(item.origin)} · Diferença de{" "}
          {brl(item.proposed - item.original)} em {month(item.period)}.
          {item.origin !== item.period &&
            " O saldo do mês encerrado permanece igual."}
        </p>
      )}
      {item.limits && (
        <p>
          Limites pelas marcas registradas: {distance(item.limits.minimum)} a{" "}
          {distance(item.limits.maximum)}.
        </p>
      )}
      {item.historical && (
        <p>
          Marca intermediária: mantém o hodômetro atual e a distância dos
          segmentos.
        </p>
      )}
      {item.effects.map((e) => (
        <p key={e.fire}>
          {e.fire} · Vida {e.life} · {distance(e.distance)} →{" "}
          {distance(e.nextKm)} · CPK {formatCpk(e.before)} →{" "}
          {formatCpk(e.after)}
        </p>
      ))}
      {!item.effects.length && <p>Sem pneus montados para calcular o CPK.</p>}
    </div>
  );
}
export function Adjustments() {
  const { me, notice, reload } = useWork();
  const { data, error } = useRead<{
    enabled: boolean;
    periods: Period[];
    options: Option[];
    rows: Row[];
  }>(path);
  const [target, choose] = useState("");
  const [selected, selectPeriod] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{
    impact: Impact;
    preview: string;
    reason: string;
    mutationId: string;
  }>();
  const [problem, warn] = useState("");
  if (error) return <p role="alert">Correções: {error}</p>;
  if (!data?.enabled) return null;
  const option = data.options.find((o) => o.target === target);
  const open = data.periods.find((p) => p.open);
  const period = data.periods.find((p) => p.period === selected) ?? open;
  async function send(url: string, body: object, simulate = false) {
    setBusy(true);
    warn("");
    try {
      const result = await api(url, "POST", body, me.member);
      if (simulate)
        setDraft({ ...body, ...result, mutationId: crypto.randomUUID() });
      else {
        setDraft(undefined);
        notice("Correção registrada na auditoria.");
        await reload();
      }
    } catch (e) {
      warn(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {period && (
        <details className="panel formPanel">
          <summary>
            Fechamento mensal da filial · {month(period.period)} ·{" "}
            {period.open ? "Aberto" : "Encerrado"}
          </summary>
          <p>
            Custos de pneus · O mês fecha automaticamente à meia-noite do
            primeiro dia do mês seguinte ({me.timezone}).
          </p>
          <label>
            Competência
            <select
              value={period.period}
              onChange={(e) => selectPeriod(e.target.value)}
            >
              {data.periods.map((p) => (
                <option key={p.period} value={p.period}>
                  {month(p.period)} · {p.open ? "Aberto" : "Encerrado"}
                </option>
              ))}
            </select>
          </label>
          <div className="odEvidence">
            <span>Aprovações: {brl(period.approved)}</span>
            <span>Compensações: {brl(period.adjustments)}</span>
            <span>Estornos: {brl(period.reversals)}</span>
            <strong>Saldo do mês: {brl(period.total)}</strong>
          </div>
          <p>
            O saldo considera toda a filial, sem os filtros da lista. Diferenças
            aprovadas entram apenas no mês aberto.
          </p>
        </details>
      )}
      <details className="panel formPanel">
        <summary>
          Correções de hodômetro e custos ·{" "}
          {data.rows.filter((r) => r.accepted === null).length} pendentes
        </summary>
        <p>
          Demonstração · Leituras manuais do mês aberto e custos de vidas
          abertas, inclusive de meses anteriores. Outra pessoa deve conferir:
          gestor para km, financeiro para custos.
        </p>
        {problem && <p role="alert">{problem}</p>}
        {!data.options.length ? (
          <p>
            Nenhum registro elegível nesta filial. Registre uma leitura manual
            em <a href="#/veiculos">Veículos</a> ou confira um custo aprovado.
          </p>
        ) : (
          <form
            className="formPanel"
            onChange={() => setDraft(undefined)}
            onSubmit={(e) => {
              e.preventDefault();
              if (!option || busy) return;
              const form = new FormData(e.currentTarget);
              const proposed = Math.round(
                Number(form.get("value")) * (option.kind === "km" ? 1 : 100),
              );
              void send(
                path + "/preview",
                {
                  target,
                  kind: option.kind,
                  proposed,
                  reason: form.get("reason"),
                },
                true,
              );
            }}
          >
            <label>
              Registro original
              <select
                required
                disabled={busy}
                value={target}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Selecione uma placa ou pneu</option>
                {data.options.map((o) => (
                  <option key={o.target} value={o.target}>
                    {o.label} · {amount(o, o.original)} ·{" "}
                    {o.kind === "custo" && `Aprovação ${month(o.origin)} · `}
                    {dateTime(o.stamp, me.timezone)} · {o.target.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            {option && (
              <fieldset key={target} disabled={busy} className="formPanel">
                <label>
                  {option.kind === "km"
                    ? "Hodômetro corrigido (km)"
                    : "Valor corrigido (R$)"}
                  <input
                    name="value"
                    type="number"
                    min={option.kind === "km" ? 0 : 0.01}
                    step={option.kind === "km" ? 1 : 0.01}
                    required
                  />
                </label>
                <label>
                  Motivo da proposta
                  <input name="reason" required minLength={8} maxLength={300} />
                </label>
                <button>Simular impacto</button>
              </fieldset>
            )}
          </form>
        )}
        {draft && option && (
          <>
            <Summary item={draft.impact} />
            <button
              disabled={busy}
              onClick={() =>
                send(path, {
                  kind: draft.impact.kind,
                  target: draft.impact.target,
                  proposed: draft.impact.proposed,
                  reason: draft.reason,
                  preview: draft.preview,
                  mutationId: draft.mutationId,
                })
              }
            >
              Enviar para conferência
            </button>
          </>
        )}
        {data.rows.map((r) => (
          <article className="panel formPanel" key={r.id}>
            <Summary item={r.impact} />
            {r.accepted === null && r.impact.period !== open?.period && (
              <p>Prévia vencida. Recuse e simule novamente no mês aberto.</p>
            )}
            {r.reversed && (
              <p>Decisão de origem estornada · sem efeito no CPK atual.</p>
            )}
            <p>
              {r.author} · {dateTime(r.at, me.timezone)} · {r.reason}
            </p>
            {r.accepted !== null ? (
              <p>
                {r.accepted ? "Aprovada" : "Recusada"} por {r.reviewer} ·{" "}
                {r.review}{" "}
                {r.reviewed_at && `· ${dateTime(r.reviewed_at, me.timezone)}`}
              </p>
            ) : !r.can_review ? (
              <p>Aguardando conferência</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  void send(`${path}/${r.id}/review`, {
                    mutationId: crypto.randomUUID(),
                    accepted: form.get("decision") === "yes",
                    reason: form.get("reason"),
                  });
                }}
              >
                <label>
                  Decisão
                  <select required name="decision" defaultValue="">
                    <option value="">Selecione</option>
                    {!r.reversed && r.impact.period === open?.period && (
                      <option value="yes">Aprovar correção</option>
                    )}
                    <option value="no">Recusar correção</option>
                  </select>
                </label>
                <label>
                  Justificativa
                  <input required minLength={8} maxLength={300} name="reason" />
                </label>
                <button disabled={busy}>Confirmar decisão</button>
              </form>
            )}
          </article>
        ))}
      </details>
    </>
  );
}
