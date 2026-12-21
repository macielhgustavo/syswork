"use client";
import { useRouteFilter } from "./filters";
import { Adjustments } from "./adjustments";
import { useEffect, useState } from "react";
import { can, brl } from "../../../packages/domain";
import { Busy, Empty } from "../../../packages/ui";
import { useRead, useWork } from "../lib/context";
import {
  Action,
  dateTime,
  distance,
  eventName,
  Km,
  value,
  type Rows,
} from "./fleet-shared";
import type { Detail } from "./fleet-tire";
import { api, message } from "../lib/model";

type CostReversal = {
  id: string;
  decision: "aprovado" | "rejeitado";
  note: string;
  reviewer: string;
  decided_at: string;
  reason: string;
  actor: string;
  at: string;
};
type Cost = {
  id: string;
  tire: string;
  life: number;
  fire_number: string;
  type: "cadastro" | "retorno_recapagem" | "conserto";
  state: string;
  author: string;
  cost_cents: number;
  original_cents?: number;
  closed?: boolean;
  period?: string;
  at: string;
  decided_at?: string;
  reviewer?: string;
  note?: string;
  decidable: boolean;
  reversals?: CostReversal[];
};
export function Costs({ tire }: { tire?: string }) {
  const { me, online } = useWork();
  const { data, error } = useRead<Rows<Cost>>("frota/costs");
  const [mode, setMode] = useRouteFilter("history", tire ? "all" : "");
  const all = mode === "all";
  const [query, search] = useRouteFilter("cost");
  const [order, sort] = useRouteFilter("costSort");
  if (!data) return error ? <Empty>{error}</Empty> : <Busy />;
  const scope = tire ? data.rows.filter((c) => c.tire === tire) : data.rows;
  const approved = scope.filter((c) => c.state === "aprovado");
  const open = scope.filter((c) => c.state === "pendente");
  const rows = (all ? scope : open).filter((c) =>
    [c.fire_number, c.author, c.state, eventName(c.type)]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  if (order === "amount") rows.sort((a, b) => b.cost_cents - a.cost_cents);
  const selected = rows.filter((c) => c.state === "aprovado");
  const original = selected.reduce((sum,c)=>sum+(c.original_cents ?? c.cost_cents),0);
  const effective = selected.reduce((sum,c)=>sum+c.cost_cents,0);
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Custos</h1>
          {tire && (
            <p>
              Filtro por pneu · {scope[0]?.fire_number ?? "Sem lançamentos"}　
              <a href="#/custos">Ver todos os pneus</a>
            </p>
          )}
          <p>
            {open.length} pendentes · Somente valores aprovados entram no CPK.
          </p>
        </div>
        <button onClick={() => setMode(all ? "" : "all")}>
          {all ? "Ver pendentes" : "Ver histórico"}
        </button>
      </div>
      {!tire && online && <Adjustments key={me.member} />}
      {tire && scope.length > 0 && (
        <div className="odEvidence">
          <strong>
            {approved.length
              ? brl(approved.reduce((total, c) => total + c.cost_cents, 0)) +
                " aprovados nos lançamentos consultados"
              : "Sem aprovação nos lançamentos consultados"}
          </strong>
          <span>
            {open.length
              ? brl(open.reduce((total, c) => total + c.cost_cents, 0)) +
                " aguardando decisão"
              : "Sem pendências nesta consulta"}
          </span>
          <a href={"#/pneus/" + scope[0].tire}>Ver vida e CPK ↗</a>
        </div>
      )}
      <div className="filterRail">
        <span>
          {rows.length} lançamentos ·{" "}
          {brl(
            rows
              .filter((c) => c.state === "pendente")
              .reduce((s, c) => s + c.cost_cents, 0),
          )}{" "}
          pendentes na seleção
        </span>
        {(query || order) && (
          <button
            onClick={() => {
              search("");
              sort("");
            }}
          >
            Limpar filtros
          </button>
        )}
        <input
          type="search"
          aria-label="Buscar custo"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Fogo, responsável ou situação"
        />
        <select
          aria-label="Ordenar custos"
          value={order}
          onChange={(e) => sort(e.target.value)}
        >
          <option value="">Ordem original</option>
          <option value="amount">Maior valor</option>
        </select>
      </div>
      {all && selected.length > 0 && (
        <div className="odEvidence">
          <strong>Aprovados na seleção · {brl(effective)}</strong>
          <span>Originais: {brl(original)} · Compensações vigentes: {brl(effective-original)}</span>
        </div>
      )}
      <div className="fleetGrid">
        {rows.map((c) => (
          <article key={c.id} className="panel formPanel">
            <div className="panelHead">
              <a href={"#/pneus/" + c.tire}>{c.fire_number}</a>
              <strong>{brl(c.cost_cents)}</strong>
            </div>
            {c.original_cents != null && c.original_cents !== c.cost_cents && (
              <small>Original: {brl(c.original_cents)} · Compensação: {brl(c.cost_cents-c.original_cents)}</small>
            )}
            <b>
              {eventName(c.type)} · Vida {c.life} ·{" "}
              {c.state === "sem_evidencia" ? "Sem comprovação" : c.state}
            </b>
            <small>
              {c.author} · {dateTime(c.at, me.timezone)}
            </small>
            {c.decided_at && (
              <p>
                {c.note} · {c.reviewer} · {dateTime(c.decided_at, me.timezone)}
              </p>
            )}
            {(c.reversals ?? []).map((r) => (
              <p key={r.id}>
                Estorno: {r.reason} · {r.actor} ·{" "}
                {dateTime(r.at, me.timezone)} · Decisão anterior: {r.decision}{" "}
                por {r.reviewer} em {dateTime(r.decided_at, me.timezone)} ·{" "}
                {r.note}
              </p>
            ))}
            {c.closed && <p>Competência {c.period} encerrada. Estorno bloqueado.</p>}
            {!c.closed && online &&
              can(me.role, "fleet_decide") &&
              (c.state === "aprovado" || c.state === "rejeitado") &&
              (c.decidable ? (
                <Action
                  label="Estornar decisão"
                  success="Decisão estornada. O custo voltou para pendência."
                  build={(d) => ({
                    path: "frota/costs/" + c.id + "/reversal",
                    body: { reason: value(d, "reason") },
                  })}
                >
                  <label>
                    Motivo do estorno
                    <input
                      name="reason"
                      required
                      minLength={5}
                      maxLength={300}
                    />
                  </label>
                </Action>
              ) : (
                <p>
                  Você registrou este custo. Outro gestor ou o financeiro precisa
                  decidir.
                </p>
              ))}
            {online &&
              can(me.role, "fleet_decide") &&
              c.state === "pendente" &&
              (c.decidable ? (
                <Action
                  label="Confirmar decisão"
                  build={(d) => ({
                    path: "frota/costs/" + c.id + "/decision",
                    body: {
                      decision: value(d, "decision"),
                      note: value(d, "note"),
                    },
                  })}
                >
                  <label>
                    Decisão
                    <select required name="decision">
                      <option value="">Selecione</option>
                      <option value="aprovado">Aprovar</option>
                      <option value="rejeitado">Rejeitar</option>
                    </select>
                  </label>
                  <label>
                    Justificativa
                    <input name="note" required maxLength={500} />
                  </label>
                </Action>
              ) : (
                <p>
                  Você registrou este custo. Outro gestor ou o financeiro
                  precisa decidir.
                </p>
              ))}
          </article>
        ))}
      </div>
      {!rows.length && <Empty>Nenhum custo nesta seleção.</Empty>}
    </>
  );
}

type Conflict = {
  id: string;
  issue: string;
  author: string;
  label: string;
  current_km: number | null;
  valid_clock: boolean;
  version: number;
  position: string;
  life: number;
  reading: {
    kind: string;
    observedAt: string;
    mutationId?: string;
    km?: number;
    odometerKm?: number;
    baseVersion?: number;
    pressurePsi: number;
    grooveExt: number;
    grooveCenter: number;
    grooveInt: number;
  };
  resolution?: { action: string; note: string; km?: number };
  reviewer?: string;
  resolved_at?: string;
};
function Receipt({ conflicts }: { conflicts?: Conflict[] }) {
  const { me, queue, online, revision } = useWork();
  const ref = history.state?.inspectionRef;
  const scoped =
    ref &&
    ref.member === me.member &&
    ref.branch === me.branch &&
    ref.tenant === me.tenant &&
    ref.role === me.role &&
    Number.isFinite(Date.parse(ref.observedAt)) &&
    /^[a-f0-9-]{36}$/i.test(ref.entity);
  const target = scoped ? ref.entity : "";
  const pending = queue.some((q) => q.id === ref?.mutationId);
  const conflict = conflicts?.find(
    (c) => c.reading.mutationId === ref?.mutationId && !!ref?.mutationId,
  );
  const observed = scoped ? ref.observedAt : "";
  const tire = scoped && ref.kind === "afericao";
  const verify = online && tire && !pending && !conflict && !!conflicts;
  const [proof, show] = useState<{ key: string; description: string }>();
  const key = [me.member, target, observed, revision].join(":");
  useEffect(() => {
    if (!verify) return;
    let live = true;
    api<Detail>("frota/tires/" + target, "GET", undefined, me.member)
      .then((d) => {
        const row = d.inspections.find(
          (i) =>
            i.observed_at && Date.parse(i.observed_at) === Date.parse(observed),
        );
        if (live)
          show({
            key,
            description: row
              ? d.tire.fire_number +
                " · " +
                (row.position ?? "Sem posição") +
                " · " +
                row.pressure_psi +
                " psi · " +
                (
                  Math.min(row.groove_ext, row.groove_center, row.groove_int) /
                  10
                ).toLocaleString("pt-BR") +
                " mm · " +
                row.actor
              : "",
          });
      })
      .catch(() => {
        if (live) show({ key, description: "" });
      });
    return () => {
      live = false;
    };
  }, [verify, key, me.member, observed, target]);
  if (!target) return null;
  const detail = proof?.key === key ? proof.description : "";
  return (
    <section className="odEvidence" aria-label="Conferência do envio">
      <div role="status">
        <strong>
          {pending
            ? "Envio pendente neste dispositivo"
            : !online
              ? "Sem rede para consultar o registro"
              : conflict
                ? conflict.resolution
                  ? "Conflito com decisão registrada"
                  : "Conflito · requer decisão"
                : !conflicts
                  ? "Resultado ainda não confirmado"
                  : !tire
                    ? "Confira o hodômetro atualizado"
                    : proof?.key !== key
                      ? "Conferindo histórico…"
                      : detail
                        ? "Aferição localizada no histórico"
                        : "Aferição não confirmada no histórico recente"}
        </strong>
        <p>
          {detail && verify ? detail + " · " : ""}
          {dateTime(observed, me.timezone)}
        </p>
      </div>
      <a className="odVerify" href={(tire ? "#/pneus/" : "#/painel/") + target}>
        {tire ? "Ver perfil e trajetória" : "Ver veículo"} ↗
      </a>
    </section>
  );
}
export function Readings() {
  const { me, online, queue, sync, notice } = useWork();
  const { data, error } = useRead<Rows<Conflict>>("frota/conflicts");
  const [busy, set] = useState(false);
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>Sincronização</h1>
          <p>
            {online ? "Conectado" : "Sem conexão"} · {queue.length} na fila
            local
          </p>
        </div>
        <button
          disabled={!online || busy}
          onClick={async () => {
            set(true);
            try {
              await sync();
            } catch (e) {
              notice(message(e));
            } finally {
              set(false);
            }
          }}
        >
          Sincronizar agora
        </button>
      </div>
      {queue
        .filter((q) => q.body.kind !== "check")
        .map((q) => (
          <article className="panel formPanel" key={q.id}>
            <a
              href={
                q.body.kind === "km"
                  ? "#/painel/" + q.entity
                  : "#/pneus/" + q.entity
              }
            >
              {q.body.kind === "km"
                ? distance(q.body.km)
                : "Aferição · " + q.body.pressurePsi + " psi"}
            </a>
            <p>
              {q.state} · {dateTime(new Date(q.at).toISOString(), me.timezone)}{" "}
              {q.error}
            </p>
          </article>
        ))}
      {queue.some((q) => q.body.kind === "check") && (
        <a href="#/inspecoes">Revisar inspeções na fila</a>
      )}
      <Receipt conflicts={data?.rows} />
      <div className="syncState" role="status">
        <strong>
          {queue.length
            ? "Envios pendentes no dispositivo"
            : "Fila local vazia"}
        </strong>
        <span>
          {online && data
            ? data.rows.filter((c) => !c.resolution).length +
              " conflitos sem decisão na consulta"
            : "Situação da filial ainda não confirmada"}
        </span>
      </div>
      <h2>Conflitos na filial</h2>
      {!online ? (
        <p>Reconecte para consultar as decisões do gestor.</p>
      ) : error ? (
        <Empty>{error}</Empty>
      ) : !data ? (
        <Busy />
      ) : !data.rows.length ? (
        <Empty>Nenhum conflito recebido.</Empty>
      ) : (
        data.rows.map((c) => <ConflictItem key={c.id} c={c} />)
      )}
    </>
  );
}
function ConflictItem({ c }: { c: Conflict }) {
  const { me } = useWork();
  const [action, set] = useState("");
  const v = c.reading;
  const mismatch = v.kind === "afericao" && v.baseVersion !== c.version;
  const km = v.km ?? v.odometerKm;
  return (
    <article className="panel formPanel">
      <h3>
        {c.label} · {v.kind === "km" ? "Hodômetro" : "Aferição"} ·{" "}
        {c.resolution ? "Resolvido" : "Pendente"}
      </h3>
      <p>
        {c.issue}{" "}
        {mismatch && "Descarte e faça uma nova aferição no mapa atual."}
      </p>
      <small>
        {c.author} · {dateTime(v.observedAt, me.timezone)}
      </small>
      {v.kind === "afericao" && (
        <p>
          {[v.grooveExt, v.grooveCenter, v.grooveInt]
            .map((n) => n / 10)
            .join(" / ")}{" "}
          mm · {v.pressurePsi} psi · Versão coletada {v.baseVersion}, atual{" "}
          {c.version} · Vida {c.life} · {c.position ?? "Fora do veículo"}
        </p>
      )}
      {km !== undefined && (
        <p>
          Informado {distance(km)} · Atual {distance(c.current_km)}
        </p>
      )}
      {c.resolution ? (
        <p>
          {c.resolution.action === "corrigir"
            ? "Corrigido para " + distance(c.resolution.km!)
            : "Descartado"}{" "}
          · {c.resolution.note} · {c.reviewer} ·{" "}
          {dateTime(c.resolved_at!, me.timezone)}
        </p>
      ) : me.role === "gestor_frota" ? (
        <Action
          label="Resolver conflito"
          build={(d) => ({
            path: "frota/conflicts/" + c.id + "/resolve",
            body: {
              action,
              note: value(d, "note"),
              ...(action === "corrigir" ? { km: Number(d.get("km")) } : {}),
            },
          })}
        >
          <label>
            Resolução
            <select
              value={action}
              onChange={(e) => set(e.target.value)}
              required
            >
              <option value="">Selecione</option>
              {c.valid_clock && !mismatch && km !== undefined && (
                <option value="corrigir">Corrigir KM</option>
              )}
              <option value="descartar">Descartar leitura</option>
            </select>
          </label>
          {action === "corrigir" && <Km label="KM conferido" />}
          <label>
            Justificativa
            <input name="note" required maxLength={500} />
          </label>
        </Action>
      ) : (
        <p>Aguardando revisão do gestor de frota.</p>
      )}
    </article>
  );
}
