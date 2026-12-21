# ADR 011 · Retenção e expurgo LGPD

Decisão técnica em validação na branch `feat/retencao-lgpd`, derivada de `fix/privilegios-catalogo` sem alterar `main`. A matriz de prazos abaixo é uma **minuta técnica sujeita a revisão jurídica, contratual e do proprietário**. A migration cria a política v1 como **rascunho** e não elimina, anonimiza ou limpa nenhum dado até que uma versão seja aprovada explicitamente no console interno. Nenhum dado real deve ser tratado antes das definições de controlador, operador, bases legais, canais e responsáveis.

## Classes e prazos da minuta

| Classe (`data_class`) | Ação | Prazo sugerido | Referência do prazo | Efeito |
|---|---|---|---|---|
| `leads` | `anonimizar` | 90 dias | `demo_requests.received_at` | Limpa `contact`, `company` e `email`; preserva `fingerprint`, `consent_version` e `received_at` |
| `sessions` | `excluir` | 0 dias | `sessions.expires_at` | Remove sessões expiradas do cliente |
| `platform_sessions` | `excluir` | 0 dias | `platform_sessions.expires_at` | Remove sessões internas expiradas |
| `login_limits` | `excluir` | 1 dia | `login_limits.started_at` | Remove contadores fora da janela de tentativas |
| `invitations` | `excluir` | 30 dias | `coalesce(redeemed_at, expires_at)` | Remove convites vencidos ou já resgatados há mais de 30 dias |
| `platform_codes` | `excluir` | 30 dias | `platform_codes.used_at` | Remove apenas códigos de uso único já consumidos |
| `recovery_keys` | `excluir` | 30 dias | `recovery_keys.expires_at` | Remove chaves de recuperação expiradas |
| `audit` | `excluir` | 5 anos (1825 dias) | `audit.at` | Remove auditoria operacional por empresa |
| `platform_events` | `excluir` | 5 anos (1825 dias) | `platform_events.at` | Remove eventos internos administrativos |
| `fleet_alerts` | `excluir` | 12 meses (365 dias) | `bi_inbox.resolved` | Remove apenas alertas já resolvidos |
| `attachments` | `limpar_binario` | 24 meses (730 dias) | `coalesce(orders.completed_at, orders.updated_at)` | Zera `bytes`, preenche `redacted_at` e mantém metadados operacionais/financeiros |
| `fleet_check_photos` | `limpar_binario` | 24 meses (730 dias) | `fleet_checks.observed` | Define `photo = null`, mantendo o checklist |
| `fuel_log_photos` | `limpar_binario` | 24 meses (730 dias) | `fuel_logs.observed` | Define `photo = null`, mantendo o lançamento |
| `fleet_drivers` | `anonimizar` | 90 dias | maior `fleet_shifts.ended` do motorista ou `fleet_drivers.at` | Exige `availability='inativo'`, sem escala aberta e último registro operacional anterior ao corte. Anonimiza nome, CNH, categoria, validade, sufixo e impressão digital; pseudonimiza `driver_name` das escalas e preserva histórico |
| `financeiro` | `revisar` | 1.825 dias por evento (minuta) | `at` de decisões de custo, estornos de custo, abastecimentos com valor positivo, pagamentos e recibos | **Não exclui nada automaticamente**: apenas registra contagens para revisão jurídica/contábil |

O corte implementado não usa encerramento de exercício. A contagem não inclui propostas e decisões de correção da migration 027. O tratamento dessas evidências e o marco inicial de guarda dependem do [aceite financeiro e jurídico](../rc/ACEITES-P1-WEB.md). Os prazos em dias são parâmetros técnicos, não uma declaração de prazos legais.

Backups ficam fora do escopo do banco: a janela sugerida de 30 dias, a cópia externa cifrada e o PITR continuam pendentes de infraestrutura e aprovação. A retenção de logs técnicos do item de privacidade mantém a revisão contratual antes de produção.

## Controles do motor

- `retention_policies` versionada e imutável após aprovação. Aprovação exige operador interno ativo, instante e justificativa de 8 a 240 caracteres, registrando autor e motivo. Só existe um rascunho e uma política aprovada por vez; aprovar uma nova versão marca a anterior como `substituida`. Rascunhos e políticas já decididos são protegidos por gatilhos também contra escrita direta pelo proprietário.
- `retention_policies.state = 'rascunho'` na carga inicial. `retention_tick()` e o console não executam expurgo sem política `aprovada`; a simulação pode ser feita em rascunho ou aprovada e nunca altera dados.
- `retention_holds` suspende o expurgo por empresa e/ou classe. Sem empresa, o bloqueio vale para o escopo global (inclusive classes sem empresa, como leads e códigos internos); sem classe, vale para todas as classes da empresa indicada. Bloqueio de empresa não bloqueia classes globais. A liberação exige motivo e mantém histórico.
- Toda execução grava `retention_runs` e `retention_run_items` com modo (`simulacao`/`execucao`), política, versão, estado, contagens de candidatos/afetados/retidos e detalhes agregados. Evidências são append-only por gatilho; não armazenam valores pessoais. Em falha, o estado fica `falha` com o SQLSTATE.
- `retention_execute` serializa execuções com advisory lock transacional. `retention_tick()` chamado pelo worker só executa se houver política aprovada e se não existir execução (`mode='execucao'`) iniciada nas últimas 23 horas.
- Fotos de ordens já limpas por `attachments.redacted_at` ou com `bytes` vazio não são mais entregues pelo endpoint de fotos; retornam 404. Fotos de inspeção e abastecimento ficam nulas e deixam de ser expostas pelas consultas existentes.
- O motor roda sob funções `SECURITY DEFINER` com `search_path` fixado. O runtime recebe apenas `SELECT` nas tabelas de retenção sob RLS/política que exige `internal_session()` e `EXECUTE` nas funções de comando (`retention_new_draft`, `retention_save_draft`, `retention_approve`, `retention_hold`, `retention_release`, `retention_run_internal`, `retention_tick`). Escritas diretas de runtime são recusadas com `42501`. `retention_run_internal` e os comandos de console exigem sessão interna e operador ativo; `retention_tick` é a via permitida ao worker.
- **Pré-requisito operacional:** o proprietário das funções (`syswork_owner` nas migrations) precisa ser superusuário ou ter `BYPASSRLS` para que o expurgo atravesse tabelas com `FORCE ROW LEVEL SECURITY`. O padrão local Compose/Supabase satisfaz esse requisito; um cluster com proprietário sem `BYPASSRLS` deve ser ajustado antes de habilitar execuções. O runtime (`syswork_runtime`) continua sem `BYPASSRLS` e sem `DELETE` direto em auditoria e eventos internos.

## Limites e pendências

- A minuta não substitui política de privacidade, contratos, base legal por finalidade, resposta a incidentes ou revisão jurídica. O console apenas registra decisões internas e evidências.
- O expurgo financeiro é intencionalmente manual (`revisao_pendente`); não há eliminação automática de custos, pagamentos, comprovantes ou abastecimentos.
- Restaurações de backup podem reintroduzir dados já expurgados; reaplicar restrições e revisar a retenção após restore.
- A aprovação da política em console não altera `main` nem promove release; depende de autorização explícita no processo de release.
