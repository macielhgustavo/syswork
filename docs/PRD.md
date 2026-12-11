# PRD + especificação técnica — Plataforma de Gestão Operacional B2B

**Versão:** 1.0 | **Data:** 10/12/2026 | **Status:** proposta para validação e implementação | **Nome:** provisório, não definido

## 1. Visão e escopo

Transformar processos executados em papel, planilhas e mensagens dispersas em operações digitais rastreáveis. A plataforma compartilha infraestrutura e oferece configurações por empresa e segmento. O primeiro caso de uso é uma oficina de alinhamento e balanceamento. O sistema não deve depender de Excel para manter integridade: PostgreSQL é a fonte de verdade, Excel é uma integração de saída.

### 1.1 Fontes e distinção entre fatos e hipóteses
- Documento fornecido: `Resumo App Ordem de Servico_261210_230848.pdf`, pp. 1–2. Requisitos explícitos: OS com campos atuais, serviços e quantidades/valores, total automático, pagamento, funcionário, envio ao Excel, relatórios futuros, foto do comprovante, autenticação e modo offline se necessário. A localização do Excel, dispositivos e quantidade de funcionários não estão definidos.
- Produttivo: documentação pública confirma formulários editáveis, fotos, assinatura, offline, gestão de OS e criação/importação de formulários. Não foram testados planos, API, performance nem usabilidade. https://www.produttivo.com.br/sistema-de-ordem-de-servico/ ; https://help.produttivo.com.br/pt-BR/articles/11932899-como-criar-e-editar-formularios-no-produttivo
- Auvo: documentação pública confirma gestão de equipes, agenda, OS e roteirização. https://www.auvo.com/auvo-service ; https://www.auvo.com/app-de-campo
- Todos os demais requisitos são propostas de produto, não exigências já confirmadas pelo cliente. Preços, prazos e indicadores-alvo são hipóteses. Não copiar código, marca ou telas de terceiros.

### 1.2 Objetivos e critérios de valor
- Eliminar redigitação de OS e divergências de total; permitir operação contínua sem internet dentro do escopo offline aprovado.
- Rastrear responsáveis, histórico, aprovação, execução e fechamento.
- Configurar uma segunda empresa sem fork de código.
- Medir antes/depois: tempo mediano por OS, tempo administrativo, correções/OS, OS sem cobrança, taxa de adoção, falhas de sync.
- Metas iniciais propostas para o piloto: reduzir em 40% tempo mediano de registro, 50% retrabalho; >=90% das OS elegíveis registradas no sistema na segunda semana; zero perda de OS em testes controlados. Validar baseline e denominadores antes de afirmar ROI. Não tratar metas como resultados garantidos.

### 1.3 Limites
Não construir ERP fiscal, contabilidade, adquirência, folha de pagamento, rastreamento contínuo, IA generativa ou marketplace na primeira versão. Não usar IA para preencher ou aprovar dados sem revisão humana. Não prometer integração com ERP/Excel de desktop sem validar ambiente.

## 2. Releases e prioridades

| Release | Escopo | Gate |
|---|---|---|
| R0 Fundação | mono-repo, design system, auth, tenancy, CI, migrations, seed | dois tenants isolados; ambiente local reproduzível |
| R1 Piloto | cadastros, OS oficina, painel, catálogo, valores, PDF, XLSX, sync offline, integração Excel quando autorizada | jornada ponta a ponta, testes de rede e reconciliação |
| R2 Comercial | construtor de formulários, workflows, agenda, orçamentos, portal, notificações, integrações | onboarding de segundo tenant por configuração |
| R3 Operação avançada | estoque, contratos/SLA, financeiro operacional, regras visuais, indicadores, módulos setoriais | conciliação e auditoria, testes de concorrência |
| R4 Escala | app nativo se necessário, SSO, webhooks avançados, inteligência operacional, roteirização opcional | capacidade, segurança e custo validados |

R1 é indivisível para piloto quando offline/Excel forem necessários ao fluxo real. Estimativa anterior de seis meses não é compromisso; executar por gates. Funcionalidades posteriores podem mudar após entrevistas.

## 3. Personas e RBAC

Permissões por ação, recurso, organização e filial; técnico limitado às OS atribuídas (ou fila de unidade autorizada). Controle no servidor, não apenas no menu.

| Ação | Dono/Admin | Gestor | Atendimento | Técnico | Financeiro | Cliente externo |
|---|---|---|---|---|---|---|
| Configurar organização / usuários | S | restrito | N | N | N | N |
| Gerir catálogo/preços | S | S | leitura | leitura autorizada | leitura | N |
| Abrir/editar rascunho OS | S | S | S | atribuída | N | solicitação R2 |
| Atribuir e agendar | S | S | S | N | N | N |
| Executar serviços | S | S | N | atribuída | N | N |
| Aprovar qualidade / finalizar | S | S | por permissão | enviar revisão | N | N |
| Registrar pagamento | S | por permissão | por permissão | N | S | N |
| Exportar dados | S | por permissão | limitado | N | financeiro | próprios docs |
| Ver auditoria | S | unidade autorizada | N | N | escopo financeiro | N |

Admin da plataforma não deve ter acesso automático aos dados dos clientes; suporte excepcional com autorização, duração limitada e trilha de auditoria. R1 pode usar funções fixas; R2 permite funções configuráveis. Convites expiram, revogação encerra acesso online, acesso offline limitado por política de expiração.

## 4. Navegação e telas

Web desktop: sidebar recolhível, seletor de empresa/unidade, busca global por OS/placa/cliente, breadcrumbs, filtros salvos, notificações, perfil. Mobile: Início, OS, Nova OS (se permitido), Sincronização, Perfil. Portal do cliente separado. Toda tela inclui loading, empty, erro, acesso negado, estados offline quando pertinentes e layout responsivo.

| ID | Rota sugerida | Conteúdo e ações | Release |
|---|---|---|---|
| T01 | /login | autenticar, recuperar acesso, estados de convite | R0 |
| T02 | /onboarding | empresa, filial, fuso, moeda, modelo oficina, convite | R0 |
| T03 | /app/dashboard | abertas, atrasadas, concluídas, valores e filtros; distinguir valor OS e recebido | R1 |
| T04 | /app/orders | tabela, busca por placa/número, status, responsável, período, ações em lote autorizadas | R1 |
| T05 | /app/orders/new | cliente/veículo, campos papel, itens, pagamento, salvar rascunho | R1 |
| T06 | /app/orders/:id | resumo, itens, execução, fotos, revisão, timeline, exportar, cancelar/reabrir por permissão | R1 |
| T07 | /app/clients | lista, cadastro, contatos, histórico, importação com prévia | R1 |
| T08 | /app/vehicles | placa, frota, modelo opcional, cliente e histórico | R1 |
| T09 | /app/catalog | serviços, categorias, preços, inativação, histórico | R1 |
| T10 | /app/team | funcionários, convites, unidade, papéis, ativação | R0 |
| T11 | /app/reports | serviços, funcionários, clientes, valores e exportação | R1 |
| T12 | /app/integrations | conexão Excel, planilha, mapeamento, fila, reprocessar, reconciliar | R1 |
| T13 | /app/settings | organização, unidades, numeração, política de desconto, configurações de dados | R0/R1 |
| T14 | /mobile | minhas OS, fila, busca local, nova OS, estado de sync | R1 |
| T15 | /mobile/orders/:id | preencher por etapas, itens, fotos, observações, rascunho local, finalizar | R1 |
| T16 | /mobile/sync | pendentes, conflitos, falhas, tentar novamente, última sincronização | R1 |
| T17 | /app/forms | modelos, editor visual, preview, publicação, histórico | R2 |
| T18 | /app/workflows | estados, transições, regras, permissões e publicação | R2 |
| T19 | /app/schedule | calendário, disponibilidade, alocação e alertas de conflito | R2 |
| T20 | /app/quotes | orçamento, versões, aprovação e conversão em OS | R2 |
| T21 | /portal | próprias OS, solicitações, orçamentos, documentos e aprovações | R2 |
| T22 | /app/notifications | preferências, histórico e eventos | R2 |
| T23 | /app/finance | a receber, recebido, estorno, conciliação e margem estimada | R3 |
| T24 | /app/inventory | SKUs, locais, entradas, saídas, reservas e ajustes | R3 |
| T25 | /app/contracts | contratos, SLA, recorrência, ativos e vigência | R3 |
| T26 | /app/automations | gatilho, condições, ações, simulação, execuções | R3 |
| T27 | /app/assets | ativos genéricos, histórico, QR, manutenção preventiva | R3 |
| T28 | /app/audit | eventos filtrados e exportação autorizada | R0/R1 |
| T29 | /platform | tenants, planos, saúde de serviços, uso agregado; sem dados operacionais por padrão | R2 |
| T30 | /app/intelligence | alertas de anomalias, capacidade, gargalos, explicação dos indicadores | R4 |

### 4.1 Direção visual
Design próprio inspirado na clareza de Linear, Stripe e Raycast, sem reproduzir suas telas. Geist ou equivalente, base neutra, cor de ação provisória azul índigo, status semânticos acompanhados de texto. Tema claro/escuro, WCAG 2.2 AA como meta, foco visível, teclado, labels e mensagens de erro úteis. Priorizar tabelas densas no desktop e controles grandes no celular. Sem gradientes decorativos, dados falsos em produção ou botões sem função. Componentes: DataTable, StatusBadge, MoneyInput, ServicePicker, Timeline, OfflineBanner, ErrorState, PermissionGate, AttachmentUploader, EmptyState, ConfirmDialog. Valores em pt-BR, datas no fuso da organização; armazenar timestamps em UTC.

## 5. Requisitos funcionais do piloto

### RF-001 — Empresas, login e isolamento
Cadastro/invites, sessão segura, autorização por membership e filial, seletor de tenant. A API deriva tenant de sessão e associação válida; nunca confia em tenant_id fornecido isoladamente pelo cliente. Revogação testada. Ambiente demo claramente separado de produção.

### RF-002 — Cadastros
Clientes pessoa/empresa, contatos, veículo/placa, motorista, vendedor, frota, catálogo de serviços e funcionários. Placa normalizada em maiúsculas sem separadores, formatos brasileiros configuráveis; permitir exceções justificadas. Deduplicação por tenant com revisão antes de mesclar. Inativação não apaga histórico. Importação XLSX/CSV com mapeamento, prévia, erros por linha e confirmação; não sobrescrever silenciosamente.

### RF-003 — Formulário de OS da oficina
Campos explicitamente solicitados no PDF e extensões propostas:

| Campo | Tipo | Regra proposta |
|---|---|---|
| Nº da OS | sequência por unidade | servidor atribui atomicamente; offline usa UUID temporário visível |
| Data | datetime | padrão agora, alteração autorizada/auditada |
| Placa | texto/relação | obrigatória para modelo oficina na finalização |
| Motorista | texto ou contato | opcional até validação com cliente |
| Vendedor | relação/texto | opcional até validação |
| Frota | texto/relação | opcional |
| KM | inteiro >=0 | obrigatório conforme configuração, avisar regressão em relação ao histórico |
| Serviços | linhas | ao menos um item válido para fechar |
| Quantidade | decimal positivo | escala definida por unidade do serviço |
| Valor unitário | dinheiro | snapshot do catálogo; edição exige permissão |
| Outros | item livre | descrição e valor explícitos; não ocultar cobrança |
| Relato de ocorrência | texto | opcional ou requerido por regra |
| Total geral | calculado | somente leitura; servidor recalcula |
| Forma de pagamento | enum configurável | obrigatório apenas quando política exigir; separada de pagamento efetivo |
| Alinhador | usuário/relação | responsável obrigatório para fechar |
| Comprovante/fotos | anexo | opcional por padrão; obrigatório se regra aprovada |
| Cliente, filial, responsável | relações | extensões propostas; filial e responsável necessários |
| Desconto | dinheiro | opcional, com permissão e limite configurável |

Catálogo inicial (sem preços reais): alinhamento dianteiro, alinhamento tração, alinhamento truck, alinhamento eixo, balanceamento, cambagem, troca de terminal e outros. Validar nomes, unidade e preços na OS original. A seleção de serviços é configurável, não codificada no front-end.

### RF-004 — Máquina de estados
RASCUNHO -> ABERTA -> ATRIBUÍDA -> EM_EXECUÇÃO -> EM_REVISÃO -> CONCLUÍDA. Transições opcionais do piloto: ABERTA -> EM_EXECUÇÃO se autoatribuição autorizada; EM_REVISÃO -> EM_EXECUÇÃO para correção; estados não terminais -> CANCELADA com motivo. CONCLUÍDA é imutável para edição direta: corrigir por revisão auditada ou adendo, sem sobrescrever documento anterior. Reabrir exige permissão, motivo e política para pagamento/exportação. Status de pagamento e sync são independentes da execução. Toda transição valida status anterior e versão esperada, grava ator/data/motivo/evento atomicamente. R2 permite workflows versionados, nunca mudança retroativa silenciosa.

### RF-005 — Valores e fechamento
Dinheiro em BRL, centavos inteiros (ou decimal fixo equivalente no DB), quantidades decimal; preço snapshot e desconto por linha/OS sem dupla incidência. Total linha = arredondamento half-up(qtd * preço unitário em centavos); subtotal = soma das linhas; total = subtotal - descontos autorizados + adicionais explícitos. Proibir resultado negativo; desconto não excede base. Cliente mostra prévia, servidor recalcula; divergência gera aviso, nunca aceita total do cliente como autoridade. Pagamentos parciais/split podem ser introduzidos quando confirmados; registrar método, valor, data, referência e estado; estorno como lançamento compensatório. Valor faturado, recebido e pendente não são sinônimos. Sem cobrança real via gateway em R1.

### RF-006 — Anexos, relatório e Excel
Upload autenticado, chave por tenant, tipo/tamanho verificados no servidor, URL temporária, quarentena/verificação antes de compartilhar, retry, exclusão autorizada e auditada. PDF de OS a partir de versão final contendo empresa, número, data, veículo, serviços, valores e responsável; foto/comprovante conforme configuração. Assinatura simples em R2 (ou R1 se acordada) não é assinatura qualificada; registrar consentimento, identidade e versão. Exportação XLSX por filtros, abas OS e Itens, datas e moeda tipadas, proteção contra injeção de fórmulas em campos livres.

### RF-007 — Integração com Excel
Se arquivo em OneDrive/SharePoint e houver autorização: avaliar Microsoft Graph e permissões mínimas para a conta/drive/arquivo real; validar compatibilidade do workbook e autenticação antes de produção. Não assumir que todos os endpoints suportam credenciais de aplicativo. Usar adapter e mock para desenvolvimento; mock não equivale a integração real. Se Excel exclusivamente local, oferecer download XLSX ou estudar agente/conector autorizado em etapa separada. Não substituir dados manualmente alterados sem política.

Mapeamento padrão (ajustável): tabela `Ordens` com `external_id`, `numero_os`, `data`, `placa`, `motorista`, `vendedor`, `frota`, `km`, `ocorrencia`, `total`, `forma_pagamento`, `alinhador`, `status`, `updated_at`, `version`; tabela `ItensOS` com `external_item_id`, `external_id`, `servico`, `quantidade`, `valor_unitario`, `total_item`, `status`. Escrever por chave estável, não append cego; outbox com tentativas, backoff, fila de falhas, reconciliação por ID e versão e controle de concorrência por workbook. Se resposta ambígua após timeout, reconciliar antes de repetir. Cancelamentos e correções atualizam versão/status, sem apagar evidências. Conector inicialmente unidirecional. Alertar gestor sobre falhas; conclusão de OS não depende de Excel online.

### RF-008 — Offline e sincronização
PWA instalável como primeira hipótese, validar Android/iOS e navegador real; não garantir sync em segundo plano, persistência ilimitada ou suporte de todos os dispositivos. Primeiro login e carga de catálogo exigem rede. Cache apenas dados autorizados e mínimos; IndexedDB por sessão/tenant, separação de contas, política de expiração, limpar no logout conforme política de segurança sem descartar pendências silenciosamente. Se armazenamento insuficiente, avisar e preservar o que puder. Não guardar token de longa duração acessível por JS. Avaliar app nativo se compartilhamento de dispositivos, criptografia local ou confiabilidade exigirem.

Protocolo: cada mutation tem `mutationId`, `entityId` UUID, `baseVersion`, operação, payload e timestamps. Persistir fila local antes de mostrar salvo; estado PENDENTE/SINCRONIZANDO/SINCRONIZADO/CONFLITO/FALHA. API valida sessão atual, tenant, escopo e idempotência. Transação server-side aplica mutation + resultado deduplicado + outbox. Repetição devolve mesmo resultado; versão conflitante retorna 409 e dados permitidos para revisão. Não aplicar last-write-wins em preço, pagamentos, status ou evidências; apresentar resolução explícita ao gestor. Fotos usam IDs estáveis, fila própria e confirmação de integridade; se exigidas, conclusão definitiva somente após upload. Reprocessar ao reabrir app e quando online; oferecer botão manual. Operador offline vê claramente rascunho local e conclusão pendente; número oficial após sync. Cancelamento de acesso offline não é instantâneo, limitar janela e dados locais. Testar rede intermitente, reinício, duplicação, dois aparelhos, quota, token expirado, anexos e troca de usuário.

### RF-009 — Dashboard e relatórios
Indicadores filtrados por unidade, período, serviço e funcionário. Definir data de competência para cada KPI: abertura, conclusão ou pagamento. Quantidade de OS por status; tempo mediano abertura-conclusão excluindo canceladas; valor concluído líquido; recebido líquido; saldo a receber; ranking por volume (não confundir com qualidade); taxa de retrabalho com definição explícita. Sem margem real quando custo não cadastrado; mostrar indisponível. Dados de demo identificados. Exportação respeita filtros e permissões.

### RF-010 — Auditoria e notificações básicas
Eventos append-only em fluxo normal: criação, edição, estado, desconto, pagamento, exportação, acesso excepcional e configuração. Registrar ator, tenant, unidade, recurso, ação, timestamp, correlationId e diff mínimo redigido; nunca senhas/tokens. Logs técnicos separados. R1 in-app: falhas de sync, OS pendentes e revisão; R2 e-mail/WhatsApp por provedor autorizado, consentimento aplicável, limites e opt-out. Evitar notificações duplicadas.

## 6. Requisitos da plataforma completa

| ID | Módulo | Regras e critérios de aceitação |
|---|---|---|
| RF-011 | Formulários dinâmicos | Editor com seções, texto, número, data, seleção, foto, assinatura, repetidores, referência a cadastros e fórmulas restritas; validação de dependências sem ciclos; preview; publicar versão imutável; respostas antigas continuam renderizáveis; permissões por campo quando necessário. |
| RF-012 | Workflows | Estados e transições configuráveis, papéis, campos exigidos, motivo, ações e prazo; validar estados inalcançáveis e transições inválidas; simular antes de publicar; cada OS mantém versão fixada; migração explícita. |
| RF-013 | Agenda/equipes | Calendário por unidade e técnico, disponibilidade, duração, conflitos, reagendamento e auditoria; bloquear sobreposição ou permitir override justificado; fuso por unidade; sem rastreamento contínuo. |
| RF-014 | Orçamentos | Itens, validade, impostos informativos quando aplicáveis, versões, aprovação/rejeição; link com token expirável, acesso restrito e confirmação de versão; conversão idempotente em OS, preços preservados. |
| RF-015 | Portal | Usuário externo vinculado ao cliente e escopo específico; solicitações, status simplificado, documentos e aprovação; não exibir comentários internos, custos ou outros clientes; revogar compartilhamento. |
| RF-016 | Financeiro operacional | Recebíveis, pagamentos parciais, vencimentos, estornos, conciliação manual/importada, custos diretos e margem de contribuição; lançamentos imutáveis/compensatórios; não é contabilidade fiscal. |
| RF-017 | Estoque | SKU, unidade, depósito, saldo, reserva e movimentos; consumo vinculado à OS, transações atômicas, impedir saldo negativo conforme política; cancelamentos devolvem reserva ou exigem movimento compensatório. |
| RF-018 | Contratos/SLA | Vigência, serviços cobertos, recorrência, ativos, prazos, calendários úteis; gerar OS idempotente por ocorrência; alertas de vencimento e SLA; alteração não afeta histórico. |
| RF-019 | Automações | Trigger de domínio, condição tipada e ação permitida; execução assíncrona, idempotência, limites por tenant, retry e logs; sem eval ou JS arbitrário; impedir ciclos/recursão, preview e kill switch. |
| RF-020 | Ativos e módulos setoriais | Tipos configuráveis, atributos, histórico, QR com ID opaco sem dados privados, planos preventivos; modelo oficina/frota, assistência técnica e manutenção como templates versionados, sem fork de código. |
| RF-021 | Integrações | Adapters Excel, importação CSV/XLSX e webhooks; credenciais criptografadas, scopes mínimos, assinatura HMAC de eventos, proteção SSRF e replay, quotas, reprocessamento. WhatsApp e ERP apenas após autorização e confirmação de API. |
| RF-022 | Administração SaaS | Onboarding, limites de uso e feature flags por plano, faturamento SaaS posterior, saúde agregada, suspensão com política de acesso/exportação; acesso excepcional auditado. |
| RF-023 | Inteligência operacional | Regras determinísticas para gargalos, atrasos e divergências; mostrar evidências, denominadores, período e recomendações; não atribuir desempenho individual sem contexto. IA opcional com avaliação, consentimento e orçamento definidos. |
| RF-024 | Comunicação | Central de notificações, modelos versionados, canais autorizados, preferências, entrega e falhas; evitar enviar dados sensíveis por canais públicos. |

## 7. Modelo de dados relacional

Todas as tabelas de negócio têm `id UUID`, `tenant_id`, timestamps de criação/alteração quando mutáveis, e referências compostas com tenant quando aplicáveis. O banco aplica integridade entre entidades do mesmo tenant; serviço aplica RBAC e RLS como defesa adicional quando viável. O schema definitivo é entregue via migrations. Identificadores abaixo são nomes conceituais, a serem padronizados no código.

| Entidade | Campos essenciais / vínculos | Release |
|---|---|---|
| organizations | name, slug, timezone, currency, status, settings | R0 |
| branches | tenant_id, name, address opcional, timezone, active | R0 |
| users | identidade global, email normalizado, auth_subject, status | R0 |
| memberships | tenant_id, user_id, role_id, status; unique tenant/user | R0 |
| membership_branches | membership_id, branch_id | R0 |
| roles / permissions / role_permissions | role, action, resource, scope | R0 |
| invitations | email, membership scope, token_hash, expires_at, redeemed_at | R0 |
| customers / contacts | name, external_ref, contact details mínimos, customer_id | R1 |
| fleets | customer_id, name, external_ref | R1 |
| vehicles | customer_id, fleet_id opcional, plate_normalized, odometer_last, active | R1 |
| service_categories / services | code, name, unit, price_minor, active, category_id | R1 |
| service_price_history | service_id, price_minor, effective_at, actor | R1 |
| order_sequences | branch_id, series, next_value; unique tenant/branch/series | R1 |
| work_orders | branch_id, number, customer_id, vehicle_id, driver, seller, fleet snapshot, km, status, assigned_to, opened_at, completed_at, occurrence, version, totals_minor | R1 |
| work_order_items | work_order_id, service_id opcional, description_snapshot, quantity, unit_price_minor, discount_minor, total_minor | R1 |
| work_order_events | order_id, from_state, to_state, actor, reason, happened_at, version | R1 |
| work_order_revisions | order_id, version, immutable_snapshot, issued_at | R1 |
| attachments | order_id, uploader, object_key, mime, size, checksum, scan_status | R1 |
| payment_entries | order_id, amount_minor, method, state, external_ref, reversal_of, paid_at | R1 |
| audit_events | actor, branch_id, entity_type, entity_id, action, diff_redacted, correlation_id | R0 |
| mutation_receipts | tenant_id, actor, mutation_id, payload_hash, result, expires_at | R1 |
| outbox_events | event_type, entity_id, version, payload, status, attempts, available_at | R1 |
| integrations | provider, config, secret_reference, state | R1 |
| integration_jobs / sync_mappings | integration_id, event_id, external_key, version, attempts, status, last_error | R1 |
| report_exports | requested_by, filters, object_key, state, expires_at | R1 |
| notifications | recipient, event_id, channel, status, read_at | R1/R2 |
| form_templates / form_versions | name, version, schema_json, state, published_at | R2 |
| form_submissions | order_id, form_version_id, answers_json, version | R2 |
| workflow_templates / workflow_versions | name, version, schema_json, state | R2 |
| schedule_entries | order_id, assignee, start_at, end_at, state | R2 |
| quotes / quote_versions / quote_items / approvals | customer_id, version, totals, validity, approved_version, actor | R2 |
| portal_grants | customer_id, principal, scope, expiry | R2 |
| assets / asset_types | customer_id, type_id, attributes, serial, status | R3 |
| warehouses / stock_items / stock_movements / reservations | sku, unit, quantity, movement_kind, order_id | R3 |
| contracts / sla_rules / recurrence_instances | customer_id, asset_id, terms, due_at, occurrence_key | R3 |
| receivables / cost_entries | order_id, amount_minor, due_at, category, source, state | R3 |
| automation_rules / automation_versions / automation_runs | trigger, conditions, actions, result, dedupe_key | R3 |
| webhook_endpoints / webhook_deliveries | URL validada, secret_ref, event_id, attempt, state | R3 |
| plans / entitlements / subscriptions | plan, feature, limit, tenant, status | R2/R3 |

Índices: tenant+branch+status+opened_at em OS, tenant+plate_normalized em veículos, tenant+branch+number único, tenant+order_id em itens e pagamentos, outbox por status+available_at, mutation_id único por tenant, evento+integration_id único quando aplicável. Paginação por cursor em tabelas de alto volume. FKs e constraints para quantidade, versão e valores; não confiar somente em validação do ORM. Não excluir registros financeiros/concluídos em cascata. Retenção de recibos idempotentes deve cobrir janela offline e política de retry; vencimento exige ressincronização segura.

## 8. API e eventos

REST JSON `/api/v1` com OpenAPI; erros tipados contendo code, message, correlationId e fieldErrors quando aplicável. 401 sessão inválida, 403 ação não permitida, 404 para recursos fora do escopo quando apropriado, 409 conflito, 422 regra de negócio, 429 limite. Autenticação por cookie HttpOnly/Secure/SameSite quando same-origin; CSRF para mutações com cookie; avaliar tokens curtos para clientes nativos. Não expor IDs ou dados de outros tenants em erro.

| Método e rota | Operação |
|---|---|
| GET /me | identidade e memberships |
| POST /organizations; POST /invitations | onboarding e convites |
| GET/POST /customers; GET/PATCH /customers/:id | cadastros |
| GET/POST /vehicles; GET/PATCH /vehicles/:id | veículos |
| GET/POST /services; PATCH /services/:id | catálogo |
| GET/POST /orders; GET/PATCH /orders/:id | lista, criação, detalhe, rascunho |
| POST /orders/:id/items; PATCH/DELETE /orders/:id/items/:itemId | itens antes do fechamento |
| POST /orders/:id/transitions | mudança de estado com expectedVersion e motivo |
| POST /orders/:id/payments; POST /payments/:id/reverse | recebimento e estorno |
| POST /orders/:id/attachments/init; POST /attachments/:id/complete | upload em duas etapas |
| GET /orders/:id/documents/:version | PDF autorizado |
| POST /exports; GET /exports/:id | geração e status de XLSX/CSV |
| GET /dashboard; GET /reports | indicadores filtrados |
| GET /sync/bootstrap; POST /sync/mutations; GET /sync/changes | dados mínimos, fila de mutações e cursor de alterações |
| GET/POST /integrations; POST /integrations/:id/test | configuração e teste explícito |
| POST /integration-jobs/:id/retry; GET /integration-jobs | fila e reprocessamento |
| GET /audit | trilha autorizada |
| GET /health/live; GET /health/ready | saúde sem segredos |

R2/R3 acrescentam recursos `/forms`, `/workflows`, `/schedule`, `/quotes`, `/portal`, `/assets`, `/inventory`, `/contracts`, `/finance`, `/automations`, `/webhooks`, `/entitlements`, com schemas, permissões e estados definidos em RF-011 a RF-024 antes da implementação de cada release.

Exemplo de entrada de mutation (dados fictícios):
```json
{"mutationId":"uuid-estavel","entityId":"uuid-da-os","baseVersion":3,"operation":"order.update","payload":{"odometer":120000,"occurrence":"Revisão"},"clientCreatedAt":"2026-12-10T18:00:00Z"}
```
IDs acima são marcadores; em runtime validar UUID real. Resposta de sucesso inclui entityId, serverVersion, status e officialNumber quando disponível. Batch retorna resultado individual; definir ordem de dependências e evitar sucesso parcial invisível. Eventos: `order.created`, `order.updated`, `order.completed`, `order.cancelled`, `payment.recorded`, `payment.reversed`, `attachment.verified`, `integration.failed`, `quote.approved`, `stock.moved`. Contratos versionados, deduplicação por eventId, payload mínimo, consumidores idempotentes.

## 9. Arquitetura e estrutura do repositório

Monorepo TypeScript com pnpm workspaces. Escolha proposta: Next.js (web e PWA), NestJS (API modular), PostgreSQL + Prisma, Redis + BullMQ (worker), IndexedDB (Dexie ou equivalente), armazenamento S3-compatible, OpenAPI, Vitest/Jest conforme pacote, Playwright. Validar versões suportadas e fixar lockfile ao iniciar. Evitar microserviços prematuros e abstração excessiva; API modular monolítica, worker separado. Não depende de IA nem de provedor específico para execução local.

```text
apps/
  web/              # gestão, PWA, portal futuramente
  api/              # auth, tenancy, orders, catalog, sync, reports, integrations
  worker/           # outbox, exports, attachments, Excel adapter
packages/
  domain/           # dinheiro, estados, schemas e regras puras
  db/               # Prisma, migrations, seed sintético
  ui/               # componentes e tokens
  contracts/        # DTOs, tipos e eventos versionados
  config/           # lint, TS, configuração compartilhada
  test-utils/       # fixtures e helpers
infra/              # compose local, healthchecks, deploy docs
docs/               # PRD, ADRs, runbooks, OpenAPI, piloto
```

Fluxo: Web/PWA -> API -> PostgreSQL; transação de negócio grava outbox; worker consome e atualiza estado; arquivos no object storage; Redis auxilia filas, não é fonte de verdade. Se Redis cair, eventos persistidos são recuperados. PWA usa cache de shell + dados mínimos e fila local; nunca cachear respostas autenticadas indiscriminadamente. Em produção separar ambiente e segredos; Vercel é candidato para web, API/worker precisam hosting compatível com processos persistentes ou arquitetura equivalente comprovada. Não rodar worker BullMQ como função serverless de curta duração sem adaptação.

## 10. Segurança, privacidade e operação

- HTTPS, validação server-side, rate limits, cookies seguros, CSRF/XSS, CORS restrito, CSP, proteção contra IDOR, consultas parametrizadas, upload verificado, secret manager, dependências auditadas. MFA para administradores antes da implantação comercial quando suportado. Nunca logar credenciais.
- LGPD: mapear finalidade, base legal, controlador/operador, acesso e retenção por categoria; contrato e aviso de privacidade revisados por responsáveis; exportação e solicitações de titulares com verificação de identidade; exclusão/anonimização quando aplicável e compatível com retenções legítimas. Não declarar conformidade jurídica automática. Não coletar localização contínua ou documentos pessoais desnecessários.
- Isolamento em API, queries, cache, jobs, anexos, exportações e testes. Limites por tenant. Chaves de storage e URL assinada somente após autorização. Testar links expirados, revogação, troca de tenant e acesso externo.
- Backups automatizados, recuperação pontual quando disponível, teste de restauração em ambiente isolado. Metas iniciais de piloto: RPO <= 24h, RTO <= 4h, sujeitas à infraestrutura e validação; verificar antes de uso real. Migrações reversíveis quando possível, estratégia expand/contract, rollback documentado sem perda silenciosa.
- Logs estruturados redigidos, métricas de fila, falhas de sync, latência, erros, alertas de backup e integração. SLO proposto após piloto: 99,9% disponibilidade mensal para API central, p95 <= 500ms para leituras comuns sob carga definida; excluir apenas janelas explicitamente pactuadas. Medir, não prometer antes de teste.
- Ambientes demo/staging/prod isolados. Fixtures sintéticas apenas. Segredos fora do Git; `.env.example` sem valores reais. Dependências, licenças e custos documentados. Sem envio de notificações reais, criação de conta paga ou deploy público sem autorização.

## 11. Matriz de aceitação e testes

| ID | Cenário (Dado/Quando/Então resumido) | Nível |
|---|---|---|
| AC-01 | Dois tenants com IDs conhecidos; usuário A tenta recurso B via API, exportação, busca e arquivo; nenhum dado de B é revelado. | integração/E2E |
| AC-02 | Técnico sem permissão tenta editar preço/pagamento; recebe erro e nenhum efeito persistido. | integração |
| AC-03 | Catálogo com 150,00 x1 e 45,00 x2; subtotal 240,00; desconto 10,00; total 230,00 no cliente, DB, PDF e XLSX. | unitário/E2E |
| AC-04 | Preço alterado após OS criada; snapshot antigo permanece e fechamento é consistente. | integração |
| AC-05 | Desconto negativo, quantidade zero, total adulterado; servidor rejeita entrada inválida ou recalcula de forma explícita. | unitário/integração |
| AC-06 | OS sem campo obrigatório; transição de fechamento rejeitada com mensagem localizada. | E2E |
| AC-07 | Dois clientes concorrentes solicitam números; não há duplicação por unidade. | integração |
| AC-08 | Transição inválida, versão antiga ou tentativa de editar concluída; rejeição e histórico preservado. | integração |
| AC-09 | Dispositivo previamente inicializado offline; cria/edita OS, reinicia, reabre; fila mantém dados no ambiente testado. | navegador/dispositivo |
| AC-10 | Resposta de sync perdida após commit; mesmo mutationId reenviado; uma OS e uma mudança efetiva. | integração |
| AC-11 | Dois aparelhos editam mesma versão; conflito visível, sem perda silenciosa ou sobrescrita financeira. | E2E |
| AC-12 | Rede cai durante foto; upload retoma/reprocessa; sem anexo duplicado; fechamento depende de requisito. | E2E |
| AC-13 | Token expira offline; preservar fila com segurança, exigir reautenticação e não aplicar mutation revogada. | integração/E2E |
| AC-14 | Excel mock recebe evento repetido e timeout ambíguo; reconciliar sem duplicar linha. | integração |
| AC-15 | Workbook real autorizado indisponível; OS permanece concluída, integração falha visivelmente e recupera. | homologação |
| AC-16 | XLSX exporta valores numéricos e texto malicioso não executa como fórmula; PDF mostra versão correta. | integração |
| AC-17 | Cancelamento/estorno; dashboard não confunde concluído com recebido e não duplica valor. | integração |
| AC-18 | Convite expirado, sessão revogada, URL de arquivo expirada e mudança de tenant; acesso negado. | segurança |
| AC-19 | Backup restaurado com OS, itens, eventos e vínculo de arquivos; reconciliação confirma integridade. | operacional |
| AC-20 | Mobile em tela pequena, teclado, contraste, erros e sem rede; tarefas essenciais executáveis. | acessibilidade/E2E |
| AC-21 | Formulário v1 publicado, v2 criada; resposta v1 mantém schema e renderização histórica. | R2 |
| AC-22 | Cliente aprova orçamento v1 depois de v2; sistema rejeita versão obsoleta ou exige aprovação correta. | R2 |
| AC-23 | Portal de cliente A tenta acessar documento de B ou comentário interno; negado. | R2 |
| AC-24 | Estoque concorrente, reserva e cancelamento; saldo consistente e sem movimento duplicado. | R3 |
| AC-25 | Automação com loop e evento repetido; limites impedem recursão e ações duplicadas. | R3 |
| AC-26 | SLA e recorrência atravessam mudança de fuso/calendário; geração única e prazo auditável. | R3 |
| AC-27 | Segundo segmento ativado por template; sem alteração de código do núcleo. | R2/R3 |
| AC-28 | Worker cai após gravar efeito externo; reprocessamento recupera evento ou sinaliza conciliação sem duplicar. | integração |

Cobertura orientada a risco: regras monetárias, estados, tenancy e idempotência devem ter testes de casos positivos, negativos e concorrência. CI: format/lint, typecheck, unit, integração com PostgreSQL real, build, E2E Playwright em jornadas críticas. Teste manual em aparelho real antes do piloto; emulador não substitui validação de armazenamento e câmera. Registrar comandos e resultados reais, inclusive falhas; não afirmar que testes não executados passaram.

## 12. Backlog de implementação por épicos

| Épico | Entregas | Dependência / gate |
|---|---|---|
| E0 | setup repo, compose, env, CI, ADR, lint/test/build | nenhum |
| E1 | auth, tenants, branches, roles, seed de 2 organizações | E0 / AC-01,02,18 |
| E2 | design system, shell, cadastros, catálogo, importação | E1 |
| E3 | OS, itens, dinheiro, estados, timeline, pagamentos simples | E2 / AC-03 a 08,17 |
| E4 | PWA, local DB, sync API, conflitos, anexos | E3 / AC-09 a 13 |
| E5 | PDF, XLSX, relatórios, dashboard, outbox, Excel mock | E3 / AC-14,16,28 |
| E6 | Excel real em homologação, backup, segurança, aparelho real, piloto | E4+E5 / AC-15,19,20 |
| E7 | forms versionados e workflow engine | R1 aprovado / AC-21 |
| E8 | agenda, orçamentos, portal e comunicação | E7 / AC-22,23 |
| E9 | ativos, estoque, financeiro operacional e contratos | R2 / AC-24,26 |
| E10 | automações, integrações, administração comercial | R2 / AC-25 |
| E11 | templates setoriais, métricas e escala | E7–E10 / AC-27 |

Paralelizar E4/E5 quando equipe permitir; não abrir R2 antes de estabilizar os riscos do piloto. Cada épico exige migration, testes, documentação, estados de interface e critérios verificáveis. Feature flag não substitui autorização. Não criar navegação com módulos vazios apresentados como prontos.

## 13. Plano de piloto e indicadores

1. Obter exemplar autorizado da OS atual, planilha e catálogo real; confirmar campos obrigatórios, unidades, descontos, pagamentos, aprovação, número de usuários, dispositivos e conectividade. Não copiar dados pessoais para demo.
2. Medir baseline com amostra acordada (por exemplo 30 OS), tempo do funcionário e administração, erros, divergências e registros não cobrados. Definir método de observação e denominadores.
3. Configurar tenant, catálogo, usuários e modelo; treinar em ambiente sintético; validar integração em planilha de teste e dispositivos reais.
4. Operação paralela com papel por 1–2 semanas, conforme documento original; conciliar diariamente OS, valores e IDs; registrar ocorrências e feedback. Se houver risco de perda/duplicação, manter processo manual de contingência.
5. Encerrar papel somente após aceite do responsável, reconciliação, backup restaurável, rotina de suporte e plano de reversão. Registrar aceite e itens pendentes.
6. Comparar métricas e custo total; decidir R2 com base em uso, não em volume de funcionalidades.

ROI mensal estimado = (horas economizadas * custo/hora validado) + redução de perdas comprovadas - mensalidade - custos incrementais. Não contar duas vezes economia e margem. Mensurar cenário conservador e sensibilidade. Preços anteriores (149/349/699 reais por mês) são hipóteses; validar disposição a pagar, suporte, implantação e custos antes de cobrar. O PDF estima custos iniciais de infraestrutura, mas não é orçamento atualizado nem garantia de custo real.

## 14. Decisões pendentes e riscos

| Decisão / risco | Tratamento |
|---|---|
| Excel local ou nuvem | Exportação XLSX sempre; sync real depende de autorização e teste da conta/arquivo. |
| Android/iOS e rede | PWA inicial é hipótese; validar armazenamento, câmera e reinstalação. App nativo se necessário. |
| OS original e lista completa | PDF é resumo; campos e preços reais precisam de validação. |
| Permissões, descontos, fechamento e assinatura | Defaults propostos; ajustar com gestor antes de uso real. |
| Multi-tenancy e offline | Complexidade prioritária; testes de isolamento, conflito, quota e revogação. |
| Plataforma genérica cedo demais | Módulos avançados em releases posteriores; primeiro fluxo completo. |
| Concorrentes maduros | Fazer benchmark autorizado com tarefas reais e critérios iguais; não afirmar superioridade antes de testar. |
| Comercial e operação | Nome, marca, plano, contratos, suporte, hosting, orçamento e equipe ainda não definidos. |
| Integrações reais e LGPD | Exigem acesso autorizado, avaliação de segurança e responsabilidades definidas. |

Benchmark futuro: criar OS, editar modelo, concluir offline, sincronizar, exportar, configurar segunda unidade, gerir conflito e calcular indicadores. Medir tempo, cliques, erros e limitações em tarefas equivalentes; não pressupor que concorrente não tem funcionalidade não observada.

## 15. Definition of Done geral

Funcionalidade existe de ponta a ponta (UI/API/DB quando aplicável), valida permissões e regras, tem migração e testes reproduzíveis, suporta estados de erro e acessibilidade, não contém dados/segredos reais no repo, tem documentação de uso e operação, não quebra jornada anterior e apresenta evidência verificável. Integração simulada é rotulada como tal. Pendência de credenciais, dispositivo, ambiente ou validação humana fica registrada como bloqueio, não como tarefa concluída. Produto só é considerado pronto para piloto quando E0–E6 e critérios relevantes estiverem aprovados e decisões específicas do cliente forem confirmadas.
