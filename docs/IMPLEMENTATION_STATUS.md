# Matriz de implementação

## Bloco 5.1 · em validação

- Console interno em /plataforma, versões de planos, convite do responsável, contratos simulados, uso consolidado, moderação e eventos administrativos.
- Primeiros passos e Minha segurança na transportadora. Controle transacional de faixa, convites de uso único, revogação, chave de recuperação e suporte temporário limitado a contadores.
- Aceite pendente de operação do proprietário, revisão de segurança, recuperação sem chave e política de acesso offline. Sem cobrança real ou benchmarking externo.
- [ADR 009](adr/009-plataforma.md) · [Capturas da aplicação](images/bloco-05-1/README.md)

## Bloco 04 · aceite parcial

| Área | Evidência | Pendente |
|---|---|---|
| Intelligence | 12 análises exportáveis, filtros, consulta entre filiais autorizadas, série de despesas, coortes de pneus e rateio por posição | Custos totais de propriedade, ajuste por rota e carga, comparações externas e dados representativos de produção |
| Rateio | Fechamento da vida por km comprovados, decisão tardia, maiores restos, estorno append-only de decisões de pneus com trilha e auditoria, e atribuição por posição por hodômetro ou tempo testados | Aceite operacional com dados reais e atribuição em vidas sem segmentos comprovados |
| Alertas | Worker com retentativas, regras pessoais e roteamento entre gestores ou administradores da filial | Agendador permanente da prévia, falhas exclusivamente locais e links individuais em módulos sem rota |
| Suprimentos | Perfis comprador e almoxarife, estornos integrais de recebimentos, materiais, avulsos e combustível conciliado | Aceite operacional dos perfis e revisão dos critérios de período |
| Operação | Ensaio com quatro leitores concorrentes e paginação de análises, movimentos de estoque e alertas | Retenção aprovada, paginação de históricos legados, carga mista, testes físicos e tecnologia assistiva |

[Fechamento, carga e retenção proposta](adr/008-fechamento-operacional.md) · [ADR 007](adr/007-intelligence.md) · [Capturas e desempenho](images/bloco-04/README.md)

## Bloco 03 · escopo em validação

| Área | Evidência | Em aberto |
|---|---|---|
| Sistema visual | Tokens, diálogo, busca por teclado, gráfico de distribuição, lista ordenável de pneus, login, navegação | Migração integral das telas legadas e validação completa com tecnologia assistiva |
| Mapa | Seis chassis, 0 a 2 estepes, sete modos autorizados na web, composição visual, seleção, prévia e confirmação | Aceite físico de toque e desempenho no Android |
| Abastecimento | Escala, anexo de campo privado, recibo, fila protegida, decisões, validação de km, cálculo entre cheios | Classificação avançada de anomalias, integração fiscal e bancária |
| Estoque e compras | Livro por depósito, mínimo, reserva, consumo em manutenção, solicitação, segundo aprovador e entregas parciais | Estorno formal, custeio contábil e perfis exclusivos |
| Homologação | Ambiente local isolado, verificação de quatro perfis e ensaio de restauração no CI | Ensaios físicos dos blocos 02 e 03. Prévia web em homologação |

[Arquitetura](adr/006-mapas-suprimentos.md) · [Galeria](images/bloco-03/README.md) · [Roteiro](runbooks/homologacao-bloco-03.md)

## Bloco 02 · aceite aberto

| Área | Evidência | Falta validar |
|---|---|---|
| Motoristas e vínculos | API e PostgreSQL 17, cadastro, edição, CNH vencida, exclusividade, histórico e bloqueios simultâneos | Procedimento da transportadora e retenção de dados |
| Inspeções | Versão de retorno, envio repetido, foto privada, permissão por filial e empresa, rollback após ordem, revisão | Câmera e recuperação de fila em Android físico |
| Manutenção | Ciclo por km e data, concorrência com worker, transições, conclusão, peças e serviços, isolamento técnico e financeiro | Carga, durações e periodicidades em operação real |
| Central e jornada web | Chromium desktop e 375 px, claro e escuro, recarga offline, retomada e consulta de custo | CPK histórico e rateio continuam sem base reconciliada |
| Aplicativo | APK de homologação, testes da fila e rotas por papel com dependências nativas simuladas | Instalação, sessão, câmera, SecureStore, encerramento forçado e quota no aparelho |

[CI da PR em 32c2444](https://github.com/macielhgustavo/syswork/actions/runs/49928330380) com 78 testes, 11 cenários E2E em cada modo de API e restauração com os registros operacionais. [Android](https://github.com/macielhgustavo/syswork/actions/runs/49928319479) com build de release para homologação. A bateria de 28 testes unitários está incluída nos 78. O [roteiro USB](runbooks/homologacao-bloco-02.md) separa validação local do aceite de campo.

Capturas do Chromium com dados sintéticos do PostgreSQL, incluindo a interface web estreita. [Central](images/bloco-02/operacao.png) · [Motoristas](images/bloco-02/motoristas.png) · [Inspeção offline](images/bloco-02/inspecao-mobile.png) · [Agenda](images/bloco-02/manutencao.png) · [Ordem](images/bloco-02/ordem-mobile.png) · [Preventivas](images/bloco-02/preventivas.png)


## F1.1 · Integridade do domínio de pneus

| Entrega | Estado e evidência | Limite |
|---|---|---|
| Rodízio entre duas vagas ocupadas e manutenção da rota de vaga livre | VERIFIED local. [ADR 003](adr/003-rodizio-atomico.md), contratos, OpenAPI e API NestJS | Mesmo veículo próprio ativo. Integração HTTP |
| Estados, posições, vidas, estepes, hodômetro, sulcos e CPK | VERIFIED local. Domínio e consultas com PostgreSQL 17 em `npm test` | [Diagnóstico do legado](../scripts/diagnostico-pneus.sql) separado e sem alterações automáticas |
| Concorrência, isolamento, recibo e rollback | VERIFIED local. Duas empresas sintéticas, bloqueios observados no banco, auditorias correlacionadas e exceção após escrita do recibo | Medir filas com carga representativa |
| [Piloto Vercel](runbooks/vercel.md) | Interface da oficina e API Nest publicadas com PostgreSQL restrito. Login, painel, isolamento e catálogo de frota verificados com dados sintéticos | Excel simulado. Rodízio via API. Aceite operacional pendente |
| Operação em campo | BLOCKED até [homologação da transportadora](runbooks/homologacao.md) | Conferência física, validação dos procedimentos e aceite dos responsáveis |

O [registro de verificação](VERIFICACAO.md) separa os resultados locais e os critérios de CI. Para o aceite técnico, exigir sucesso do [workflow do mesmo SHA](https://github.com/macielhgustavo/syswork/actions/workflows/ci.yml?query=branch%3Afeat%2Ffase1-consolidacao), inclusive restauração. Este registro descreve o encerramento da F1.1.

## F1.2 · Operação da transportadora no navegador

| Frente | Entrega da F1.2 em `main` | Limite de validação |
|---|---|---|
| Acesso | Sessão por vínculo ativo, seleção de unidade, revogação, RLS restritiva e chaves compostas de frota | PostgreSQL 17 e HTTP em duas filiais da mesma empresa e em outra empresa sintética |
| Custos | Operação imediata, decisão única do gestor de frota ou financeiro, justificativa, histórico e CPK por vida e carcaça. Admin consulta. Borracheiro não consulta valores nem CPK. Quem registrou o custo não decide enquanto houver outro gestor ou financeiro ativo na filial; com um único aprovador, a decisão própria continua permitida. Estorno por linha compensatória com motivo preserva a decisão original, expõe trilha e auditoria e devolve o custo à pendência até nova decisão | Testes de aprovação concorrente, nova consulta durante a decisão, repetição, rejeição, autoaprovação bloqueada na API e na política RLS, legado sem comprovante, estorno de decisões aprovadas e rejeitadas, replay, conflito concorrente, duas decisões diretas concorrentes, atribuição por posição por hodômetro ou tempo e recomputação de totais, CPK, rateio e alerta pendente |
| Navegador | Equipe, filial, veículo, mapa, pneus, montagem, retirada, rodízio livre e atômico, aferição, KM, conserto, recapagem, custos e histórico | Chromium com cinco perfis e dados fictícios. O perfil motorista continua sem acesso à frota |
| Sincronização | Fila por vínculo para aferições e KM, conflitos com justificativa e revisão exclusiva do gestor | Recarga, reconexão, hodômetro regressivo e versão antiga. Movimentações e decisões exigem rede |
| Homologação | [Roteiro por perfil](runbooks/homologacao.md) e [evidência local](VERIFICACAO.md) | Pendentes teste em aparelho físico, política de custos e aceite da transportadora |

A publicação é para o [piloto sintético na Vercel](runbooks/vercel.md). O checklist que abre uma OS na sincronização permanece fora desta entrega e depende do aceite do piloto.

## Oficina · matriz histórica

**Decisão de release.** R0/R1 têm uma jornada executável e verificações automatizadas locais. A liberação do piloto continua BLOCKED por homologação da oficina, do aparelho e do destino Excel. R2 e R3 aguardam esse gate. A matriz registra o escopo exato de cada verificação.

Estados utilizados: TODO (em backlog), IN_PROGRESS (há entrega parcial), VERIFIED (evidência executada no escopo indicado) e BLOCKED (dependência identificada). Os testes referidos abaixo são os do repositório. Resultados, regressões e ambiente estão em [Verificação](VERIFICACAO.md).

## Épicos e requisitos funcionais

| Épico | Requisito e estado | AC | Implementação e evidência | Comando | Bloqueio ou limite | Próximo passo |
|---|---|---|---|---|---|---|
| E0 | Fundação · VERIFIED local | 01,19 | Monorepo, lockfile, Compose com imagem por digest, migrations com checksum, seed idempotente, CI definida, bootstrap sem superusuário no runtime | npm ci, npm run db:migrate, npm run build, npm test | Workflow de CI foi iniciado no GitHub e aguarda resultado | Conferir execução do GitHub Actions |
| E1 | RF-001 · VERIFIED no piloto local | 01,02,18 | Login, organizações e filiais, membership, cinco funções fixas, convite expirável, troca de unidade, revogação e RLS | npm test | SSO, MFA e recuperação via provedor fora da entrega | Definir provedor antes da implantação comercial |
| E2 | RF-002 · IN_PROGRESS | 01,02,04 | Clientes e contatos, veículos e frotas, catálogo e histórico, pessoas por convite. Busca, deduplicação e inativação. CSV/XLSX com prévia, mapeamento por coluna e confirmação para clientes, veículos e serviços. Placa normalizada e exceção justificada por gestor | npm test, npm run test:e2e | Sem importação de pessoas/contatos/frotas em lote, mesclagem assistida ou editor de máscara por tenant. Importação de veículo usa frota textual; o formulário aceita vínculo relacional | Validar layout de importação e regra de placa com a oficina |
| E3 | RF-003 · VERIFIED no fluxo demonstrado | 03–07 | OS numerada por unidade, data auditável, placa, motorista, vendedor, frota, km, serviços e quantidades, item livre, ocorrência, total, método previsto, alinhador e fotos. Editor, consulta e servidor | npm test, npm run test:e2e | Preços e catálogo fornecidos pela oficina ainda não validados | Homologar formulário com exemplar autorizado |
| E3 | RF-004 · VERIFIED | 06,08,11 | Rascunho → aberta → atribuída → execução → revisão → conclusão; retorno para execução, cancelamento motivado e reabertura por política, com motivo, estorno e preservação das revisões | npm test, npm run test:e2e | Política da demo desabilita reabertura por padrão | Acordar política com o gestor |
| E3 | RF-005 · VERIFIED para valores e recebimento local | 02–05,17 | Half-up por linha, quantidades em milésimos, snapshot, desconto na OS, pagamentos e estornos compensatórios | npm test, npm run test:e2e | Desconto é global na OS; sem desconto individual por linha | Confirmar necessidade de desconto por item |
| E4/E5 | RF-006 · VERIFIED no piloto local | 01,03,12,16,18 | Fotos autenticadas normalizadas e privadas, links temporários, revisão PDF e XLSX tipado com abas OS/Itens e filtros por unidade | npm test, npm run test:e2e | Comprovantes consultados na OS; PDF não incorpora fotos. Storage local em PostgreSQL com limite de tamanho | Confirmar política de impressão e dimensionar storage |
| E5 | RF-007 · IN_PROGRESS | 14,15,28 | Exportador XLSX real, outbox transacional, worker com lease, mock local persistente, mapeamento de colunas e reconciliação. Reprocessamento de falhas em tela | npm test, npm run test:e2e | Microsoft Graph e workbook real dependem de homologação | Confirmar se o Excel é local ou em nuvem |
| E4 | RF-008 · IN_PROGRESS | 09–13,20 | PWA instalável, fila IndexedDB, catálogo e consultas recentes por membership, criação e edição de rascunhos, transições e fotos com replay, conflitos explícitos e bloqueio local | npm test, npm run test:e2e | Janela offline de 4 h, até 20 consultas de OS; sem garantia de execução em background, criptografia própria ou retenção sob pressão do aparelho | Executar roteiro de dispositivo e quota |
| E5 | RF-009 · VERIFIED nos indicadores implementados | 16,17 | Painel com competência explícita, relatórios por período, serviço e responsável, mediana de duração, ranking por volume, clientes, retrabalho e exportação filtrada | npm test, npm run test:e2e | Prazo/SLA e custo não são capturados no piloto | Validar denominadores e baseline |
| E1/E5 | RF-010 · VERIFIED para eventos do piloto | 08,14,17,18 | Eventos, correlação, histórico, exportações, configuração, recebimentos, revogação e avisos in-app por condição de OS e falhas. Fila local informa conflitos e pendências | npm test, npm run test:e2e | Avisos ativos por consulta; central multicanal e preferências em R2 | Definir retenção e supervisão |
| E6 | Homologação · BLOCKED | 09,12,15,19,20 | Restore local com reconciliação; roteiro de campo, contingência e aceite disponíveis | npm run db:restore-drill | Aparelho físico, planilha, conta autorizada e aceite da oficina | Executar o roteiro de homologação |
| E7 | RF-011, RF-012 · TODO | 21 | Formulários e workflows dinâmicos versionados descritos no PRD | — | Gate R1 | Implementar versionamento e simulador |
| E8 | RF-013, RF-014, RF-015, RF-024 · TODO | 22,23 | Agenda, orçamentos, portal e comunicação comercial especificados | — | E7 e gate comercial | Iniciar por orçamento versionado e aprovação |
| E9 | RF-016, RF-017, RF-018, RF-020 · TODO | 24,26,27 | Financeiro avançado, estoque transacional, contratos/SLA e ativos no PRD | — | Gate R2 | Implementar movimentações e concorrência |
| E10 | RF-019, RF-021, RF-022 · TODO para plataforma avançada | 25 | Importação e Excel local cobertos em R1. DSL de automações, webhooks, planos, limites e administração SaaS permanecem em backlog | — | Gate R2 e integrações autorizadas | Priorizar integrações com demanda confirmada |
| E11 | RF-023 e templates setoriais de RF-020 · TODO | 27 | Inteligência determinística, métricas de escala e segundo segmento previstos | — | Gates anteriores | Validar segundo segmento sem fork |

## Matriz de aceitação

| AC | Estado | Evidência e comando | Limite ou próximo passo |
|---|---|---|---|
| 01 | VERIFIED | npm test contrasta dois tenants e membership de filial, busca por placa, exportação, foto e acesso direto. Consulta runtime sem GUC retorna zero OS | Repetir por recurso novo |
| 02 | VERIFIED | npm test rejeita mudança de preço, método de execução e recebimento por técnico, mantém consultas restritas às OS atribuídas | Manter regressão de RBAC |
| 03 | VERIFIED | npm test e npm run test:e2e verificam R$ 150 × 1 + R$ 45 × 2 − R$ 10 = R$ 230 na prévia, banco, texto extraído do PDF e célula numérica XLSX | Validar com preços reais autorizados |
| 04 | VERIFIED | npm test altera catálogo depois da abertura; lê snapshot original na conclusão e preserva versão PDF após reabertura | Conferir política comercial |
| 05 | VERIFIED | npm test cobre quantidade zero, desconto inválido, total enviado pelo cliente e arredondamento half-up | Manter limites ao expandir unidades |
| 06 | VERIFIED | npm test rejeita fechamento sem KM, método e foto quando exigidos. Técnico autorizado registra execução e revisão conclui após correção | Definir exigências do cliente |
| 07 | VERIFIED | npm test solicita 12 OS concorrentes numa unidade e verifica números distintos | Carga de produção a medir |
| 08 | VERIFIED | npm test cobre transição inválida, edição após fechamento, concorrência por versão e imutabilidade de documento antigo | Monitorar alterações de workflow |
| 09 | VERIFIED | npm run test:e2e cria e edita offline, recarrega e reabre o rascunho; IDs, valores e fila sobrevivem | BLOCKED homologação de persistência em aparelho real |
| 10 | VERIFIED | npm test repete a mesma mutationId em paralelo após resultado já aplicável; existe uma OS e um evento, payload divergente retorna 409 | Definir retenção antes de limpeza de recibos |
| 11 | VERIFIED | npm run test:e2e usa duas sessões, edita a mesma base, apresenta conflito, exige revisão e salva a conciliação | Homologar linguagem de resolução |
| 12 | VERIFIED | npm run test:e2e interrompe resposta da foto após commit, recarrega offline e reenvia. Uma foto persiste. npm test valida política de comprovante | BLOCKED câmera/aparelho físico |
| 13 | VERIFIED | npm run test:e2e remove a sessão enquanto offline, reautentica e drena a fila preservada. npm test rejeita mutation com sessão revogada | Homologar aparelho compartilhado e janela offline |
| 14 | VERIFIED | npm test induz timeout após efeito persistido, reconcilia versão e conteúdo e valida mapeamento por unidade | Workbook real em AC-15 |
| 15 | BLOCKED | Outbox mantém fechamento independente do consumidor; nenhum workbook externo foi fornecido | Obter autorização, conta e arquivo de homologação |
| 16 | VERIFIED | npm test lê XLSX por biblioteca independente, confere data, valores numéricos, texto iniciado por = e abas; pdftotext confere versão e valores do PDF | Homologar impressão |
| 17 | VERIFIED | npm test confronta painel antes/depois de conclusão, cancelamento, pagamentos concorrentes e estorno repetido | Aprovar conceito de competência |
| 18 | VERIFIED | npm test verifica convite expirado, sessão revogada, link de foto realmente expirado e troca de unidade com rotação de cookie | Definir MFA para uso comercial |
| 19 | VERIFIED | npm run db:restore-drill restaura dump em base isolada e verifica hashes das tabelas, vínculos, foto e soma financeira | Testar backup externo e metas operacionais em staging |
| 20 | IN_PROGRESS | npm run test:e2e usa viewport de 390 × 844, teclado no login, medição de overflow, ação sem rede, axe em painel claro e escuro no Chromium | BLOCKED leitura assistiva e validação manual física; cobertura automatizada é parcial |
| 21 | TODO | Schema histórico de formulário dinâmico, E7 | Gate R1 |
| 22 | TODO | Aprovação de orçamento obsoleto, E8 | Gate R1 |
| 23 | TODO | Isolamento do portal externo, E8 | Gate R1 |
| 24 | TODO | Reserva concorrente e cancelamento de estoque, E9 | Gate R2 |
| 25 | TODO | DSL com limite de recursão e idempotência, E10 | Gate R2 |
| 26 | TODO | Recorrência e SLA por calendário, E9 | Gate R2 |
| 27 | TODO | Segundo segmento por template. Criar segunda organização da mesma oficina já funciona e é testado | Gate comercial e template setorial |
| 28 | VERIFIED | npm test inicia processo de worker, encerra após commit do efeito e antes de confirmar, avança a lease para o ensaio e recupera sem duplicar | Repetir no provedor real quando autorizado |

## Pendências operacionais e de UX

O piloto permite onboarding administrativo após login e convite de funcionários. Recuperação de senha por provedor, filtros pessoais salvos, operações em lote de OS, busca local além dos registros em cache e exclusão auditada de foto não integram esta versão. Configurações sensíveis e pagamentos exigem rede. A assinatura e o portal externo dependem das decisões de R2.

A arquitetura mantém Redis/BullMQ e S3 como opções de evolução. A implementação desta entrega usa fila SQL e fotos privadas no banco, documentadas no ADR 001. Meta de disponibilidade, p95 em volume real, retenção LGPD, RPO/RTO, custo e ROI exigem medições e aceite específicos.

**Próximo épico de liberação:** E6, homologação controlada do fluxo na oficina. Registrar modelo de aparelho, versão do navegador, tipo de Excel, matriz de permissões, numeração e políticas. O roteiro detalha conciliação diária, contingência e aceite antes de encerrar o processo anterior.

## Bloco 1 · integração de frotas em 16/12/2026

| Épico e critério | Estado e evidência | Limite e próximo passo |
|---|---|---|
| RF-001/009 · central sob RLS, sem teto de 200 e com CPK ponderado | VERIFIED no PostgreSQL 17 local. npm test, tests/frota-api.test.ts, filial vazia, duas empresas e mais de 200 pneus | Comparativos financeiros por data de aprovação. Medir tempo em volume de cliente |
| RF-008 · coleta idempotente, reinício, concorrência, falha de escrita e revogação | VERIFIED em testes de lógica com adaptadores simulados e integração HTTP separada. npm run test:unit e npm test | IN_PROGRESS em dispositivo. Ensaiar cookies, quota, desligamento e recuperação real |
| RF-009 · abertura, atalhos, custos restritos e tema | VERIFIED em Chromium. npm run test:e2e, tests/browser/fleet.spec.ts. [Desktop](images/central.png) e [web estreita](images/central-dark.png) com dados sintéticos | Validar leitores de tela e uso no pátio. A captura estreita é da web |
| Cliente nativo | IN_PROGRESS. Typecheck do workspace e export Android Hermes. Workflow Android APK de teste na integração | Aceite em Android e iOS e API de homologação compatível pendentes |
| Aceite de release | BLOCKED para produção. Exigir CI, restauração e aceite da transportadora | Conferir Actions do SHA da PR. Sem deploy ou merge neste bloco |
| Módulos futuros | TODO. [Contratos e critérios](EVOLUCAO-FROTAS.md) e [ADR 004](adr/004-central-e-coleta.md) | Aguardar autorização de escopo |

## Bloco 5.3 · Revisão visual e comercial

Consulte [site, fontes, limites e roteiro de teste](SITE-5-3.md). Acesso em /site e /site/contato. A homologação física do aplicativo continua pendente.

## Integração 0.1.0-rc.2 · release

A branch `release/0.1.0-rc.2` integra `feat/estorno-rateio-posicao` à linha 5.4, com as migrations `020_demonstracoes.sql` a `024_decisao_movimento_indice.sql`, 88 operações OpenAPI, estorno append-only de decisões de custo e relatório `attribution` (Rateio por posição). Consulte [verificação](VERIFICACAO.md) e [processo de release](runbooks/release.md). A promoção para `main`, tag e produção permanecem BLOCKED até CI do mesmo SHA, autorização explícita e aceite externo.

## Privilégios do catálogo global · em validação

A branch `fix/privilegios-catalogo`, derivada de `release/0.1.0-rc.2` sem alterar `main`, aplica `025_catalogo_privilegios.sql`: remove `INSERT` direto do runtime nas tabelas globais de catálogo e concentra a publicação interna em `publish_catalog_entry`, função `SECURITY DEFINER` que exige sessão interna. Sugestões de transportadoras continuam pendentes em `catalog_requests` até moderação. Testes de integração, E2E, build e ensaio de restauração (25 versões) registrados em [verificação](VERIFICACAO.md). A separação ampla de papéis e a revisão dos grants de identidade seguem pendentes antes de dados reais.

## Consolidação P1 web

Ver [situação por frente](rc/P1-WEB.md) para a combinação local de Overdrive, rateio e retenção, correções de km e custos em demonstração, proteção da identidade e recuperação.

## Retenção e expurgo LGPD · em validação

A branch `feat/retencao-lgpd`, derivada de `fix/privilegios-catalogo` sem alterar `main`, aplica `026_retencao_lgpd.sql`: política versionada com minuta v1 em rascunho, aprovação interna com autor, instante e motivo, bloqueios por empresa/classe, simulação sem mutação, execução serializada, evidência append-only e rotina de worker limitada a uma execução a cada 23 horas. O [ADR 011](adr/011-retencao-lgpd.md) registra a matriz sugerida, os limites (revisão financeira manual, backups fora do banco, revisão jurídica pendente) e o pré-requisito de proprietário com `BYPASSRLS`/superusuário para o expurgo atravessar RLS forçada. O runtime só lê metadados sob sessão interna e executa comandos por funções `SECURITY DEFINER`; escrita direta e exclusão de auditoria/eventos são recusadas. Nenhum prazo é aplicado automaticamente antes da aprovação no console.
