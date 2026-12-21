"use client";
import type { FormEvent } from "react";

export type RetentionItem = {
  policy: string;
  data_class: string;
  retention_days: number;
  notes: string;
  action: string;
  label: string;
  description: string;
};
export type RetentionDefinition = Omit<RetentionItem, "policy" | "retention_days" | "notes">;
export type RetentionPolicy = {
  id: string;
  version: number;
  state: "rascunho" | "aprovada" | "substituida";
  notes: string;
  created_at: string;
  updated_at: string;
  approved_at: string | null;
  approval_reason: string | null;
  created_email: string | null;
  approved_email: string | null;
  items: RetentionItem[];
};
export type RetentionHold = {
  id: string;
  tenant: string | null;
  tenant_name: string | null;
  data_class: string | null;
  data_label: string | null;
  reason: string;
  authority: string;
  reference: string;
  created_at: string;
  released_at: string | null;
  release_reason: string | null;
  created_email: string | null;
  released_email: string | null;
};
export type RetentionRun = {
  id: string;
  mode: "simulacao" | "execucao";
  policy: string;
  policy_version: number;
  policy_state: string;
  state: string;
  started_at: string;
  finished_at: string | null;
  error_code: string | null;
  actor_email: string | null;
  items: {
    data_class: string;
    action: string;
    retention_days: number;
    candidates: number;
    affected: number;
    held: number;
    status: string;
    detail: Record<string, number>;
  }[];
};
export type RetentionBoard = {
  definitions: (RetentionDefinition & { data_class: string })[];
  policies: RetentionPolicy[];
  holds: RetentionHold[];
  releasePage: number;
  moreReleases: boolean;
  runs: RetentionRun[];
};
type Named = { id: string; name: string };
const actions: Record<string, string> = {
  excluir: "Excluir",
  anonimizar: "Anonimizar",
  limpar_binario: "Limpar binário",
  revisar: "Revisar manualmente",
};
const states: Record<string, string> = {
  rascunho: "Rascunho",
  aprovada: "Aprovada",
  substituida: "Substituída",
  simulacao: "Simulação",
  execucao: "Execução",
  concluida: "Concluída",
  falha: "Falha",
  em_execucao: "Em execução",
  simulada: "Simulada",
  aplicada: "Aplicada",
  revisao_pendente: "Revisão pendente",
};
const details: Record<string, string> = {
  decisoes_custo: "Decisões de custo",
  estornos_custo: "Estornos de custo",
  abastecimentos: "Abastecimentos",
  pagamentos: "Pagamentos",
  recibos: "Recibos",
  escalas_anonimizadas: "Escalas anonimizadas",
};
const date = (v: string) =>
  new Date(v).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
}
export function Retention({
  data,
  releases,
  tenants,
  busy,
  command,
}: {
  data: RetentionBoard;
  releases: (page: number) => void;
  tenants: Named[];
  busy: boolean;
  command: (value: object) => Promise<void>;
}) {
  const draft = data.policies.find((p) => p.state === "rascunho");
  const approved = data.policies.find((p) => p.state === "aprovada");
  const target = draft ?? approved;
  const activeHolds = data.holds.filter((h) => !h.released_at);
  return (
    <div className="workbench">
      <div>
        <section className="panel">
          <h2>Política de retenção</h2>
          {!approved && (
            <p role="status">
              Nenhuma política aprovada. O expurgo permanece bloqueado até a
              aprovação interna explícita de uma versão.
            </p>
          )}
          {approved && (
            <p>
              Política aprovada v{approved.version} em{" "}
              {approved.approved_at && date(approved.approved_at)}
              {approved.approved_email ? " por " + approved.approved_email : ""}.
              Justificativa: {approved.approval_reason}.
            </p>
          )}
          {!draft && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void command({
                  kind: "retentionNewDraft",
                  notes:
                    "Nova revisão da política aprovada. Ajuste os prazos antes de aprovar.",
                });
              }}
            >
              <button className="primary" disabled={busy || !approved}>
                Criar rascunho de revisão
              </button>
            </form>
          )}
          {draft && (
            <>
              <form
                key={draft.id + draft.updated_at}
                onSubmit={(e) => {
                  const v = fields(e);
                  void command({
                    kind: "retentionSaveDraft",
                    policy: draft.id,
                    notes: v.notes,
                    items: draft.items.map((item) => ({
                      dataClass: item.data_class,
                      retentionDays: Number(
                        v["days-" + item.data_class],
                      ),
                      notes: item.notes,
                    })),
                  });
                }}
              >
                <h3>Rascunho v{draft.version} — não aplicado</h3>
                <div className="scroll" tabIndex={0} role="region" aria-label="Prazos do rascunho">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Classe</th>
                        <th scope="col">Ação</th>
                        <th scope="col">Prazo (dias)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.items.map((item) => (
                        <tr key={item.data_class}>
                          <td>
                            <strong>{item.label}</strong>
                            <small>{item.description}</small>
                          </td>
                          <td>{actions[item.action] ?? item.action}</td>
                          <td>
                            <input
                              type="number"
                              name={"days-" + item.data_class}
                              aria-label={`Prazo em dias para ${item.label}`}
                              defaultValue={item.retention_days}
                              min={0}
                              max={36500}
                              required
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <label>
                  Notas do rascunho
                  <textarea
                    name="notes"
                    defaultValue={draft.notes}
                    maxLength={500}
                    rows={3}
                  />
                </label>
                <button className="primary" disabled={busy}>
                  Salvar rascunho
                </button>
              </form>
              <form
                onSubmit={(e) => {
                  const v = fields(e);
                  void command({
                    kind: "retentionApprove",
                    policy: draft.id,
                    reason: v.reason,
                  });
                }}
              >
                <label>
                  Justificativa da aprovação
                  <input name="reason" required minLength={8} maxLength={240} />
                </label>
                <button className="primary" disabled={busy}>
                  Aprovar rascunho v{draft.version}
                </button>
              </form>
            </>
          )}
          {target && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void command({
                  kind: "retentionRun",
                  policy: target.id,
                  mode: "simulacao",
                });
              }}
            >
              <button disabled={busy}>
                Simular {draft ? "rascunho" : "política aprovada"} v
                {target.version}
              </button>
            </form>
          )}
          {approved && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void command({
                  kind: "retentionRun",
                  policy: approved.id,
                  mode: "execucao",
                });
              }}
            >
              <p>
                A execução aplica os prazos aprovados, respeita bloqueios e
                registra contagens sem dados pessoais. A rotina agendada também
                executa no máximo uma vez a cada 23 horas.
              </p>
              <button className="primary" disabled={busy}>
                Executar política aprovada v{approved.version}
              </button>
            </form>
          )}
        </section>
        <section className="panel">
          <h2>Execuções e evidências</h2>
          {!data.runs.length && <p>Nenhuma execução registrada.</p>}
          {data.runs.map((run) => (
            <article key={run.id}>
              <div className="biSplit">
                <strong>
                  {states[run.mode] ?? run.mode} — política v
                  {run.policy_version} ({states[run.policy_state] ?? run.policy_state})
                </strong>
                <small>
                  {date(run.started_at)} — {run.actor_email || "rotina agendada"}
                </small>
              </div>
              <p>
                {states[run.state] ?? run.state}
                {run.finished_at ? " em " + date(run.finished_at) : ""}
                {run.error_code ? " — código " + run.error_code : ""}
              </p>
              {run.items.map((item) => (
                <small key={item.data_class}>
                  {item.data_class}: {states[item.status] ?? item.status} —{" "}
                  {item.candidates} candidatos, {item.affected} afetados,{" "}
                  {item.held} retidos por bloqueio
                  {Object.keys(item.detail ?? {}).length
                    ? " — " +
                      Object.entries(item.detail)
                        .map(([k, v]) => (details[k] ?? k) + ": " + v)
                        .join(", ")
                    : ""}
                </small>
              ))}
            </article>
          ))}
        </section>
      </div>
      <div>
        <section className="panel">
          <h2>Bloqueios de retenção</h2>
          <p>
            Bloqueios ativos suspendem o expurgo da empresa e/ou classe
            indicada. Sem empresa ou classe, valem para todo o escopo global.
          </p>
          <form
            onSubmit={(e) => {
              const v = fields(e);
              const payload: Record<string, string> = {
                kind: "retentionHold",
                reason: v.reason,
              };
              if (v.tenant) payload.tenant = v.tenant;
              if (v.dataClass) payload.dataClass = v.dataClass;
              if (v.authority) payload.authority = v.authority;
              if (v.reference) payload.reference = v.reference;
              void command(payload);
            }}
          >
            <label>
              Transportadora (opcional)
              <select name="tenant" defaultValue="">
                <option value="">Todas</option>
                {tenants.map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Classe (opcional)
              <select name="dataClass" defaultValue="">
                <option value="">Todas</option>
                {data.definitions.map((d) => (
                  <option value={d.data_class} key={d.data_class}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Motivo do bloqueio
              <input name="reason" required minLength={8} maxLength={240} />
            </label>
            <label>
              Autoridade ou processo
              <input name="authority" maxLength={160} />
            </label>
            <label>
              Referência
              <input name="reference" maxLength={160} />
            </label>
            <button className="primary" disabled={busy}>
              Registrar bloqueio
            </button>
          </form>
          {activeHolds.length > 0 && <h3>Ativos</h3>}
          {activeHolds.map((hold) => (
            <article key={hold.id}>
              <strong>
                {hold.tenant_name || "Global"} —{" "}
                {hold.data_label || "Todas as classes"}
              </strong>
              <p>
                {hold.reason}
                {hold.authority ? " — " + hold.authority : ""}
                {hold.reference ? " — " + hold.reference : ""}
              </p>
              <small>
                {date(hold.created_at)} — {hold.created_email || "sistema"}
              </small>
              <form
                onSubmit={(e) => {
                  const v = fields(e);
                  void command({
                    kind: "retentionRelease",
                    id: hold.id,
                    reason: v.reason,
                  });
                }}
              >
                <label>
                  Motivo da liberação
                  <input name="reason" required minLength={8} maxLength={240} />
                </label>
                <button disabled={busy}>Liberar bloqueio</button>
              </form>
            </article>
          ))}
          {(data.releasePage > 0 || data.holds.some((h) => h.released_at)) && (
            <details>
              <summary>Histórico de liberações</summary>
              {data.holds
                .filter((h) => h.released_at)
                .map((h) => (
                  <p key={h.id}>
                    {h.tenant_name || "Global"} —{" "}
                    {h.data_label || "Todas as classes"} — {h.reason} — liberado em{" "}
                    {h.released_at && date(h.released_at)} por{" "}
                    {h.released_email || "sistema"}: {h.release_reason}
                  </p>
                ))}
              {(data.releasePage > 0 || data.moreReleases) && (
                <div className="pagination">
                  <button type="button" disabled={busy || !data.releasePage}
                    onClick={()=>releases(data.releasePage-1)}>Liberações anteriores</button>
                  Página {data.releasePage+1}
                  <button type="button" disabled={busy || !data.moreReleases}
                    onClick={()=>releases(data.releasePage+1)}>Próximas liberações</button>
                </div>
              )}
            </details>
          )}
        </section>
        <section className="panel">
          <h2>Classes e ações</h2>
          {data.definitions.map((d) => (
            <details key={d.data_class}>
              <summary>
                {d.label} — {actions[d.action] ?? d.action}
              </summary>
              <p>{d.description}</p>
            </details>
          ))}
        </section>
      </div>
    </div>
  );
}
