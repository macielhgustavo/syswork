# Registro de verificação

## Web Enterprise · integração local

Código `cab6432`, [roteiro da prévia](rc/WEB-ENTERPRISE.md). Dados sintéticos: 41/41 unitários, 119/119 na execução de `npm test`, 26/26 no navegador com API separada e 26/26 em modo Vercel local. O segundo modo inclui o ajuste de foco do atalho após voltar pelo histórico. MFA e WebAuthn exercitados com autenticador virtual. Lint, TypeScript, build, OpenAPI (102 operações) e `npm audit --omit=dev` aprovados.

Upgrade da demo 032 → 035, instalação descartável e restore reconciliados (83 tabelas, incluindo estado MFA, contador WebAuthn e histórico de CPK). Catálogo sem violações nas regras verificadas. Pré-verificação local aprovada; configuração de produção rejeitada no ensaio do Live. Na demo, 10 de 10 contas críticas ainda sem MFA. Prévia remota e CI desta composição pendentes.

## Fechamento mensal de pneus · 20/12/2026

`feat/p1-web-operacao`, código `b9729c4`, dados sintéticos. Migration 032 local `032_fechamento_filial.sql`. Lint, build, TypeScript e contrato (93 operações) aprovados; 39/39 unitários, 114/114 na suíte de integração e 24/24 no navegador com API separada. Inclui diferença positiva e negativa sem alteração do mês original, isolamento, replay, histórico do CPK e concorrência entre leitura e rodízio. Auditoria de dependências de produção sem vulnerabilidades reportadas. Ensaio de restauração e conferência: 1.367 ms, 80 tabelas, 32 migrations, compensação entre meses conciliada.

## Operação P1 web · 20/12/2026

`feat/p1-web-operacao` até `87919c1`, sobre a composição `65d025c`. Validação local com dados sintéticos e PostgreSQL 17, usando o adaptador de PDF descrito abaixo.

- Lint, TypeScript, build, contrato de 93 operações e auditoria npm de dependências de produção aprovados. Unitários: 39/39. `npm test`: 113/113, incluindo separação de acesso, falha e recuperação do monitor, mês anterior bloqueado e nova aprovação após estorno sem herdar compensação.
- Navegador: 24/24 com API separada e 24/24 no adaptador local Vercel. Conferidos painel interno e reconciliação dos R$ 40 de diferença. O ensaio integrado também verificou 503 sem conexão de identidade e registro de sucesso do cron autenticado.
- `db:restore-drill`: 31 migrations, 79 tabelas, restauração e verificação em 1.202 ms, com conferência dos privilégios e escopo sob o papel de negócio. API local saudável e registro recente do worker sem falhas consecutivas.
- [Limites de homologação](rc/P1-WEB.md). O CI 151 cobre apenas a composição anterior.

## P1 web · 20/12/2026

Branch local `feat/p1-web-consolidado`, aplicação em `e2f0690`. Windows, PostgreSQL 17 local e dados sintéticos. [Critérios e pendências externas](rc/P1-WEB.md).

- Lint, TypeScript e build aprovados. Contrato gerado e verificado: 93 operações.
- `npm run test:unit`: 39/39. `npm test`: 113/113, incluindo permissões, proposta, marca intermediária, aprovação concorrente, recusa quando muda a prévia e vida encerrada. Para os PDFs foi usado um adaptador temporário local que salva a entrada padrão em arquivo temporário, executa o `pdftotext` Xpdf 4.06 do Git para Windows em UTF-8 e apaga o arquivo. O CI usa Poppler.
- `npm run test:e2e` e `npm run test:vercel`: 24/24 cada, incluindo correção do conserto de R$ 200 para R$ 240 e conferência do CPK de R$ 0,1500 para R$ 0,1550/km. O segundo comando usa o adaptador local.
- `npm run db:restore-drill`: 29 migrations, 78 tabelas, incluiu proposta e decisão sintéticas, restauração e conferência em 1.591 ms. Em ensaio separado, exportação cifrada com chave GPG descartável, decifragem e leitura do catálogo com `pg_restore --list`. Sem ensaio externo.
- `npm audit --omit=dev`: zero vulnerabilidades reportadas.

## Retenção e expurgo LGPD · 20/12/2026

Branch `feat/retencao-lgpd`, derivada de `fix/privilegios-catalogo` (`5bc22f8`), sem alterar `main`.

- `026_retencao_lgpd.sql` cria `retention_class_definitions`, `retention_policies`, `retention_policy_items`, `retention_holds`, `retention_runs` e `retention_run_items`, a coluna `attachments.redacted_at`, índices de expurgo e funções `SECURITY DEFINER` com `search_path` fixado. O runtime recebe apenas `SELECT` nas tabelas de retenção sob RLS que exige `internal_session()`, mais `EXECUTE` nos comandos internos e em `retention_tick`; escritas diretas de runtime são recusadas com `42501`.
- A política v1 nasce em rascunho com 15 classes. Aprovação exige operador interno ativo, motivo e registra autor e instante; versões aprovadas são imutáveis e a nova aprovação substitui a anterior. Bloqueios por empresa e/ou classe suspendem o expurgo e são liberados com motivo. Toda execução ou simulação registra contagens agregadas por classe em evidências append-only, sem dados pessoais.
- `retention_execute` e o worker (`retention_tick`) só executam com política aprovada; o tick é limitado a uma execução a cada 23 horas e a execução é serializada por advisory lock. O financeiro permanece apenas para revisão manual (`revisar`), sem eliminação automática; backups ficam fora do escopo do motor.
- O teste de integração novo em `tests/frota-api.test.ts` cobre rascunho inicial, tick sem aprovação, simulação sem mutação, bloqueios global e por empresa, aprovação e imutabilidade, execução com evidências e auditoria, anonimização de leads e motoristas, limpeza de sessões, limites, convites, códigos, chaves, auditoria, eventos, alertas, fotos e anexos, negação de escrita direta pelo runtime, tick em 23 h e nova versão de política. O ensaio de restauração inclui as seis tabelas e registros sintéticos de retenção.

Resultados locais (Windows, Node 26.10.0, PostgreSQL 17 em Compose), com as 26 migrations aplicadas em banco limpo:

| Comando | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck`, `npm run build` | Aprovados |
| `npm run api:spec:check` | 88 operações |
| `npm run test:unit` | 36 de 36 |
| `npm test` | 101 de 107. As 6 falhas são `spawnSync pdftotext ENOENT` em `tests/api.test.ts:203`, `tests/api.test.ts:727`, `tests/frota-api.test.ts:1508/1527` e `tests/jornada.ts:264` via `tests/frota-api.test.ts:1842` (ferramenta ausente neste Windows), sem falha de asserção de domínio; o teste de retenção passou |
| `npm run test:e2e` | 21 de 21 |
| `npm run test:vercel` | 21 de 21 |
| `npm run db:restore-drill` | Restaurado e verificado, 26 versões de schema e 76 tabelas no fingerprint |
| `npm audit --omit=dev` | 0 vulnerabilidades conhecidas |

## Privilégios do catálogo global · 20/12/2026

Branch `fix/privilegios-catalogo`, sobre `release/0.1.0-rc.2` (`c64a138`), sem alterar `main`.

- `025_catalogo_privilegios.sql` revoga `INSERT` em `tire_brands`, `tire_models`, `tire_sizes` e `retreaders` de `syswork_runtime` e de `PUBLIC`; o runtime mantém apenas `SELECT`. A publicação interna passa pela função `SECURITY DEFINER` `publish_catalog_entry`, com `search_path` fixado no schema da migração, execução restrita ao runtime e exigência de `internal_session()`; sem sessão interna a chamada é recusada com `42501`.
- `publish()` em `apps/api/src/platform.ts` continua validando o conteúdo com `catalogEntry` e chama a função para publicar diretamente ou aprovar uma sugestão. O caminho da transportadora permanece restrito a inserir `catalog_requests` pendentes, moderadas pelo console interno; o seed usa a conexão proprietária e não é afetado.
- Testes novos em `tests/frota-api.test.ts` provam que a role de runtime não consegue inserir diretamente nas quatro tabelas nem chamar a função sem sessão interna (`42501`), que nenhum registro é criado nesses casos, e que a publicação interna de marca (via moderação), medida, modelo e recapadora continua visível no catálogo da transportadora.

Resultados locais (Windows, Node 26.10.0, PostgreSQL 17 em Compose), com as 25 migrations aplicadas em banco limpo:

| Comando | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck`, `npm run build` | Aprovados |
| `npm run api:spec:check` | 88 operações |
| `npm run test:unit` | 36 de 36 |
| `npm test` | 100 de 106. As 6 falhas são `spawnSync pdftotext ENOENT` em `tests/api.test.ts:203`, `tests/api.test.ts:727`, `tests/frota-api.test.ts:1508/1527` e `tests/jornada.ts:264` via `tests/frota-api.test.ts:1842` (ferramenta ausente neste Windows), sem falha de asserção; o contador inclui subtestes ligados ao mesmo erro |
| `npm run test:e2e` | 21 de 21, incluindo console da plataforma |
| `npm run test:vercel` | 21 de 21 |
| `npm run db:restore-drill` | Restaurado e verificado, 25 versões de schema |
| `npm audit --omit=dev` | 0 vulnerabilidades conhecidas |

## Estorno de decisões de custo e rateio por posição · 19/12/2026

Integrado à linha candidata 5.4 (`0.1.0-rc.2`) sobre `020_demonstracoes.sql`, com as migrações `021_estorno_decisao.sql`, `022_rateio_posicao.sql`, `023_estorno_concorrencia.sql` e `024_decisao_movimento_indice.sql` aplicadas em sequência.

- A 021 mantém `tire_cost_decisions` sem atualização nem remoção para o runtime e cria `tire_cost_reversals` append-only, com motivo de 5 a 300 caracteres, decisão única, FKs compostas, RLS `reversal_write` equivalente à regra de decisão própria da 019 e grants apenas de leitura e inserção.
- Um trigger impede duas decisões ativas no mesmo movimento (`23505`, `tire_cost_decision_active`). A 023 substitui a função do trigger para adquirir um lock consultivo transacional por movimento antes da verificação, serializando inserções diretas concorrentes; a segunda só verifica depois do commit da primeira. `tire_cost_current` expõe apenas decisões não estornadas; `fleet_life_totals`, `bi_lives`, totais, CPK, rateio e o alerta de custo pendente passam a ler essa view. Estornar uma decisão aprovada ou rejeitada devolve o movimento à pendência e permite nova decisão sem apagar o histórico. A 024 restaura o índice `tire_cost_decisions(tenant,branch,movement)`, removido com a restrição única na 021, para manter indexadas a view `tire_cost_current` e a trilha de custos sem impedir decisões sucessivas.
- `POST /api/v1/frota/costs/{id}/reversal` recebe `mutationId` e `reason`, bloqueia a vida, exige decisão ativa, recusa quem registrou o custo enquanto houver outro gestor ou financeiro ativo (`403 AUTOAPROVACAO`), registra auditoria `custo.estorno` e devolve `{ id, movement }`. Replay é idempotente, `mutationId` divergente retorna 409, duas tentativas concorrentes resultam em uma criação e um conflito. `GET /frota/costs` e o detalhe do pneu exibem a trilha do estorno.
- A 022 cria `bi_position_allocations` e o relatório `attribution` ("Rateio por posição"). Cada segmento confirmado de uma vida elegível distribui km e centavos entre as posições ocupadas: usa diferenças de hodômetro quando todas as marcas do rodízio em solo são válidas e não decrescentes; sem essas marcas, usa o tempo de permanência em cada posição ou pesos iguais se todas as durações forem zero. Maiores restos distribuem km e centavos conservando os totais do segmento e da vida. A coluna Fonte indica `Hodômetro` ou `Tempo`. O ramo de durações zeradas permanece defensivo: os segmentos comprovados exigem `first_at < at`, então um segmento com mais de uma posição tem duração positiva.
- Testes de integração novos cobrem: estorno por financeiro com replay, conflito, auditoria, decisão original intacta, trilha, detalhe, totais financeiros, alocação, CPK, alerta pendente e nova aprovação; estorno de decisão rejeitada; bloqueio de autoestorno na API e por inserção direta sob RLS (`42501`); custo pendente sem estorno (`409`); corrida concorrente entre duas decisões diretas no banco, com bloqueio observado e `23505` na perdedora; e isolamento entre empresas. O rateio por posição cobre hodômetro válido (400/600 km e 4000/6001 centavos de 10001) e ausência de marca com fallback por tempo, conferindo os restos com a precisão de microssegundos do banco e a conservação dos totais. O E2E percorre estorno na tela de Custos, a trilha exibida e a nova decisão.
- O ensaio de restauração compara `tire_cost_reversals` e inclui um estorno sintético cujo custo não aumenta o saldo aprovado (`sample.approved + 1500`).

Resultados locais da integração em `release/0.1.0-rc.2` (Windows, Node 26.10.0, PostgreSQL 17 em Compose), com as 24 migrations aplicadas em banco limpo:

| Comando | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck`, `npm run build` | Aprovados |
| `npm run api:spec:check` | 88 operações |
| `npm run test:unit` | 36 de 36 |
| `npm test` | 99 de 105. Todas as mensagens de erro registradas são `spawnSync pdftotext ENOENT` em `tests/api.test.ts:203`, `tests/api.test.ts:727`, `tests/frota-api.test.ts:1502` e `tests/jornada.ts:264` (ferramenta ausente neste Windows), sem falha de asserção; o contador inclui subtestes ligados ao mesmo erro |
| `npm run test:e2e` | 21 de 21 na repetição. A primeira execução teve duas esperas de carregamento de 10 s em `tests/browser/supplies.spec.ts`, sem erro de asserção, e não se repetiu |
| `npm run test:vercel` | 21 de 21, incluindo API incorporada, 503 com correlação sem variáveis, origem recusada e cron autorizado |
| `npm run db:restore-drill` | Restaurado e verificado, 24 versões de schema, incluindo `tire_cost_reversals` |
| `npm audit --omit=dev` | 0 vulnerabilidades conhecidas |

CI Linux do mesmo candidato: [execução 105](https://github.com/macielhgustavo/syswork/actions/runs/50545202353) aprovada em `f6d52d9b38dece3eb9f821c688cf9c3c36ddeb9e` (6m53s), cobrindo `api:spec:check`, lint, build, `npm test` com `pdftotext`, E2E, `test:vercel` e `db:restore-drill`. A execução do SHA final desta anotação é o novo portão de aceite.

## Decisão de custo por outra pessoa e IP no proxy · 17/12/2026

Branch `fix/seguranca-custos-ip`, sobre `integration/bloco-05-2` (PR #9).

- `019_decisao_propria.sql` troca a política `decision_write`: quem registrou o custo não decide enquanto existir outro gestor de frota ou financeiro ativo na mesma filial. Com um único aprovador, a decisão própria continua permitida.
- `POST /frota/costs/:id/decision` responde 403 `AUTOAPROVACAO` no mesmo caso. `GET /frota/costs` devolve `decidable` e a tela de Custos mostra quem deve decidir em vez do formulário.
- O teste de integração novo cobre API, inserção direta recusada pela política (42501), decisão por outro aprovador e repetição como conflito. Os testes existentes passaram a aprovar com outra conta.
- O proxy do Next encaminha `x-forwarded-for` real ao Nest. Sem ele o limite de login por IP cairia no endereço local e valeria para todos.

Resultados locais (Windows, Node 26.10.0, PostgreSQL 17 em Compose):

| Comando | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck`, `npm run build` | Aprovados |
| `npm run api:spec:check` | 85 operações |
| `npm run test:unit` | Aprovados, incluindo geometria do mapa e fila móvel |
| `npm test` | 93 de 95. As duas falhas são `spawnSync pdftotext ENOENT` (ferramenta ausente neste Windows), fora das alterações |
| `npm run test:e2e` | 18 de 18 |
| `npm run db:restore-drill` | Restaurado e verificado, 19 versões de schema |
| `npm audit --omit=dev` | 6 moderadas em `expo`, `react-native-svg` e dependências transitivas do app nativo (já presentes no topo da pilha) |

A checagem no CI Linux com `pdftotext` e o mesmo SHA continua sendo a referência de aceite.

## F1.2 · Validação local de 14/12/2026 UTC

Antes das alterações, a branch `feat/f1-2-piloto` apontava para `30447a3de3756c4dbd8d1be9151ca878fc1fa83d`, com [CI aprovado](https://github.com/macielhgustavo/syswork/actions/runs/49193472246). A main apontava para `3b8c6de`. A validação abaixo ocorreu antes do envio ao GitHub. A instalação publicada e seu banco ficaram fora do ensaio local. Acompanhe o [CI da F1.2](https://github.com/macielhgustavo/syswork/actions/runs/49282519380) e o [CI da main](https://github.com/macielhgustavo/syswork/actions/workflows/ci.yml?query=branch%3Amain) separadamente.

Node 24, PostgreSQL 17 local, dez migrações, role de aplicação restrita, dados fictícios, Playwright e Chromium. Suíte completa com o código e cenários até `632a215`. Após ampliar o ensaio de recuperação em `e06e9bd`, repetidos lint, typecheck e restauração.

| Comando | Resultado |
|---|---|
| `npm run lint`, `npm run typecheck`, `npm run build` | Aprovados |
| `npm run api:spec:check` | 61 operações no contrato |
| `npm run test:unit` | 16 de 16, incluídos na suíte principal |
| `npm test` | 61 de 61, sem falhas ou exclusões |
| `npm run test:e2e` | 9 de 9 em 38,2 s, API separada |
| `npm run test:vercel` | Os mesmos 9 de 9 em 39,7 s, Nest integrado ao Next em loopback |
| `npm run db:restore-drill` | Restaurado e verificado em 394 ms. Comparação de 39 tabelas, com uma decisão e um conflito sintéticos e verificação do saldo aprovado |
| `npm audit --omit=dev` | Zero vulnerabilidades reportadas |

### Evidências e limites

- PostgreSQL e HTTP verificaram troca de filial, revogação, leitura e escrita entre filiais e empresas, acesso direto com a role restrita, idempotência e concorrência em decisões. Uma leitura concorrente espera a decisão antes de montar o detalhe financeiro. A carcaça, a vida e o movimento refletem a mesma aprovação.
- O Chromium percorreu os cinco perfis em sessões separadas. Incluiu criação de filial, veículo e pneu, mapa, montagem, troca com estepe, rodízio livre, retirada, conserto, recapagem, aprovação e rejeição. Após confirmar conserto, o formulário deixa de exibir o valor informado. O CPK passou de R$ 0,1250 para R$ 0,1500/km com a aprovação de R$ 200 em 8.000 km. O motorista não acessou a frota.
- Aferição e KM sobreviveram à recarga sem conexão. Na reconexão, o gestor corrigiu uma leitura regressiva. Em outro ensaio descartou a aferição coletada antes da recapagem. A nova vida ficou sem essa medição. O detalhe recuperado sem rede omitiu valores e CPK. O teste HTTP também cobre relógio adiantado e nova leitura válida.
- Em uma base descartável separada, a conta local solicitada abriu no Chromium um mapa com 11 posições e encerrou sessão. O login curto sem origem foi recusado. Em duas simulações locais com `VERCEL=1` e `VERCEL_ENV` igual a `preview` ou `production`, a mesma conta e senha retornaram 401 sem cookie. O teste unitário também rejeita URL remota. Não houve autenticação no ambiente público.
- O [diagnóstico](../scripts/diagnostico-pneus.sql) em transação de leitura encontrou, na filial Campinas da demo migrada de 007 a 010, 20 vidas com custo sem evidência, nenhuma aprovação automática e dois períodos com horário de montagem e retirada empatado no seed anterior. TX-0301 e TX-0401 permaneceram classificados como evidência insuficiente para o fechamento. Nenhum saldo ou evento foi reescrito para conciliação.
- Faltam [homologação operacional](runbooks/homologacao.md), aparelhos e conectividade reais, aferição física, validação dos responsáveis por custos e reconciliação documental de eventual legado. A duração da restauração em amostra local não mede o tempo de recuperação de produção.

## Piloto Vercel anterior à F1.2 · 14/12/2026 UTC

- A API passou a usar a raiz oficial do Supabase e o host do pooler correspondente ao projeto. A publicação de `1e656ee` teve [CI aprovado](https://github.com/macielhgustavo/syswork/actions/runs/49191217093). No domínio público, a página, a saúde e o OpenAPI retornaram 200. Sessão ausente, login inválido e cron sem autorização retornaram 401.
- Com uma terceira empresa sintética isolada, o aceite do convite retornou 201 e a reutilização retornou 403. A sessão abriu com cookie seguro e HttpOnly. A consulta aos recursos respeitou a separação da oficina. O catálogo de frota respondeu 200. O Chromium confirmou login, painel e saída. Conta de controle e empresa de teste desativadas, sem sessão restante.
- O [primeiro acesso](runbooks/vercel.md) foi ensaiado em transação revertida. Foram verificados hash, empresa, filial, expiração dos convites reemitidos, bloqueio para conta existente e permissões. Restaram duas empresas ativas, zero contas ativas e nenhum convite pendente. O banco tem sete migrations, 26 tabelas com RLS forçada e role restrita. O verificador de segurança do Supabase retornou zero alertas nessa consulta.
- Após o ajuste do limite de foto, `npm ci`, `npm run build:vercel --workspace @syswork/web` (inclui typecheck), lint e contrato de 56 operações passaram. A suíte principal aprovou 53 testes, incluindo os 15 unitários. Os mesmos seis cenários de navegador passaram com servidor separado e com Nest integrado ao Next. O segundo modo também verifica OpenAPI, origem e cron com e sem autorização. Nenhuma falha. O drill local restaurou e conferiu a cópia em 341 ms. A auditoria sem dependências de desenvolvimento reportou zero vulnerabilidades.
- A validação no domínio cobre acesso e navegação. Os ensaios de concorrência, falha induzida, processamento da outbox e restauração usam bases sintéticas locais. A operação em campo permanece pendente.

## F1.1 · Execução local de 13/12/2026

Base confirmada no GitHub em `507f8a99a13616c1fe621a90cb0ec811060b145a`, com [CI de referência aprovado](https://github.com/macielhgustavo/syswork/actions/runs/49139634885). Revisão de código ensaiada em `14983e5`. Node 24.22.3, npm 11.19.1, PostgreSQL 17.12 em volume novo do Compose e Chromium 156.0.8078.79. Apenas dados sintéticos. A integração e o navegador criaram bases descartáveis distintas.

| Verificação | Resultado observado |
|---|---|
| `npm ci`, `npm run env:init`, `docker compose up -d --wait`, `npm run db:generate` | Instalação reproduzível e serviço saudável |
| `npm run db:migrate` e `npm run db:seed` | Atualização de 006 para 007 com 38 pneus existentes. Repetição bem-sucedida. As suítes também partiram de base vazia |
| `npm run lint`, `npm run typecheck`, `npm run build` | Aprovados, incluindo build de produção Next.js |
| `npm run api:spec:check` | 56 operações. Arquivo gerado confere |
| `npm run test:unit` | 13 aprovados |
| `npm test` | 51 aprovados, incluindo os 13 unitários. Zero falhas, cancelamentos ou testes pulados |
| `npm run test:e2e` | 5 aprovados no Chromium em 17,1 s. Regressão da interface da oficina. A troca de pneus é testada via HTTP e PostgreSQL |
| `npm run db:restore-drill` | 448 ms na restauração e verificação após uma troca sintética 1E ↔ E1 pela API com replay. Hashes reconciliados, incluindo 38 pneus, 40 vidas, 84 movimentos, 22 aferições, 67 leituras, 281 auditorias e um recibo |
| `npm audit --omit=dev` | Zero vulnerabilidades reportadas pelo registro nessa consulta |

### Evidência e limites

- `tests/frota-domain.test.ts` cobre os dois sentidos das trocas, validade do mapa, hodômetro, retirada e CPK agregado. `tests/frota-api.test.ts` confronta a resposta, o mapa, o detalhe e o banco. Há casos de versões vencidas, empresas diferentes, veículo inativo, posições inválidas, descarte, replay e corpo divergente.
- As disputas usam conexões independentes e `pg_blocking_pids` para confirmar espera antes de liberar o bloqueio. Incluem ordens iguais e inversas, montagem, retirada, aferição, leitura manual, envio, retorno e descarte. A aferição com versão desatualizada é recusada. Sem versão, o teste confere o estado sob bloqueio.
- Um trigger de teste em `AFTER INSERT` no recibo só entra na barreira após localizar dois movimentos vinculados às duas auditorias. Outra conexão vê o original. A exceção intencional produz um log `api.error` e HTTP 500. O teste compara integralmente pneus, versões, vidas, movimentos, veículo, leituras, auditoria, recibo e detalhe com CPK. A mesma intenção pode ser reenviada após remover a falha.
- Na demo criada antes da 007, o diagnóstico encontrou quatro fechamentos com horários empatados, em TX-0301 e TX-0401 das duas empresas. Os eventos do seed anterior compartilhavam o horário inicial da transação. Foram classificados como insuficientes para ordenar pelo horário e preservados. O seed novo e operações válidas passaram no diagnóstico sob RLS. Casos artificiais das três classes estão cobertos. Não houve consulta a dados de produção.
- Para reproduzir o ensaio de restore com troca, usar a demo local, gestor de Rota Azul, placa RTA1B23 e os ocupantes de 1E e E1 do mapa inicial. Informar 412980 km, enviar o mesmo corpo duas vezes, encerrar a sessão e executar o drill. O CI usa o seed padrão em volume novo. A duração local não constitui RTO de produção.

A execução de referência cobre a base anterior. Conferir o SHA da entrega no [GitHub Actions da branch](https://github.com/macielhgustavo/syswork/actions/workflows/ci.yml?query=branch%3Afeat%2Ffase1-consolidacao) e registrar o aceite operacional conforme o [runbook do piloto](runbooks/homologacao.md).

## Resultado da execução local

Em 11/12/2026, a instalação em checkout separado usou Node 24.22.3, npm 11.19.1, PostgreSQL 17.12 em um novo volume Docker e Chromium 156.0.8078.79. A execução integrada incluiu API e banco reais e o build de produção do Next.js. Os testes que requerem falha externa usam o adaptador Excel explicitamente demonstrativo.

| Verificação | Comando executado | Resultado observado |
|---|---|---|
| Dependências e bootstrap | npm ci, npm run env:init, docker compose up -d --wait | Lockfile instalado, segredos aleatórios locais e banco saudável |
| Migrações e dados sintéticos | npm run db:generate, npm run db:migrate, npm run db:seed, nova execução da migration e do seed | Cinco migrations aplicadas. Repetição preservou duas organizações, oito usuários e 36 OS de demonstração |
| Análise estática e build | npm run lint, npm run typecheck, npm run build | Sucesso. O build também executou typecheck e gerou shell web e proxy de API |
| Contrato HTTP | npm run api:spec e npm run api:spec:check | 44 operações OpenAPI para 44 handlers HTTP. Arquivo versionado confere com gerador. A suíte de integração também valida respostas JSON contra os schemas nas operações cobertas |
| Domínio e integração | npm test | 16 testes aprovados, zero falhas. Dentre eles, duas regras unitárias e 14 testes agrupando cenários HTTP/DB/worker |
| Navegador | npm run test:e2e | Cinco cenários aprovados no Chromium headless. Abrangem fluxo completo, recibo, PDF/XLSX, modo escuro, cadastro e inativação, offline, reconciliação entre sessões e foto com resposta interrompida |
| Acessibilidade amostrada | npm run test:e2e, arquivo tests/browser/evidence.spec.ts | Login por teclado. axe-core no painel desktop claro e no painel escuro a 390 px, sem violações nas regras executadas. O ensaio mobile também verificou overflow horizontal |
| Backup | npm run db:backup -- DESTINO_PRIVADO | Dump custom criado com permissão privada; catálogo lido por pg_restore |
| Restauração | npm run db:restore-drill | Base separada restaurada. Comparados hashes por tabela e totais por OS. Entre os registros verificados, 36 OS, 36 itens, 168 eventos, 16 revisões, seis pagamentos e uma imagem sintética. Restauração e conferência levaram 280 ms nesse conjunto |
| Dependências | npm audit --omit=dev, npm audit | Zero vulnerabilidades reportadas pelo registro nessa consulta |
| Smoke test dos processos locais | npm start, GET / e GET /api/v1/health | Shell respondeu com o título do Syswork, API retornou status ok, 18 eventos da demo apareceram sincronizados pelo worker |
| Fontes | cmp das cópias docs/PRD.md e docs/MISSAO.md com os anexos | Conteúdos idênticos |

O registro de terminal do checkout de verificação corresponde à revisão de aplicação `9caafc6`. A ampliação das descrições de resposta no OpenAPI recebeu execução adicional de geração, verificação do contrato, typecheck e 16 testes com asserções sobre respostas reais. A imagem do painel foi capturada pelo Playwright com dados da demo.

- [Saída da instalação, build, testes e restore](evidencias/execucao-local.txt)
- [Saída adicional da validação das respostas da API](evidencias/contratos-api.txt)
- [Painel capturado durante o teste](images/painel.png)
- [Matriz de aceitação e pendências](IMPLEMENTATION_STATUS.md)

## Falhas encontradas e correções verificadas

| Observação real | Correção aplicada e verificação |
|---|---|
| O primeiro seed falhou com tipos inconsistentes no parâmetro da transição | SQL passou a tipar explicitamente o enum order_state. Seed, fluxo de transição e testes concorrentes foram reexecutados |
| A primeira suíte de integração retornou erro 500 em /me com o usuário restrito | A query solicitava lock também em tabelas globais da identidade. O lock de leitura foi limitado à membership. Os testes passaram com a mesma role sujeita a RLS |
| O agregador diário do dashboard falhou por sintaxe do alias day | Alias declarado explicitamente; os testes passaram a consultar métricas antes e depois de fechamento, recebimento e estorno |
| Três dos quatro E2E iniciais atingiram timeout ao localizar o seletor Serviço | Nome acessível explícito e localizador por papel combobox. A suíte posterior percorreu os seletores reais e concluiu a OS |
| A primeira bateria de política de fechamento rejeitou uma atualização legítima do técnico | O schema herdava um default que materializava o campo de pagamento quando ausente. A operação de execução passou a preservar sua ausência. O teste agora verifica negação de alteração financeira e autorização para atualizar KM |
| Auditoria inicial apontou dependências transitivas vulneráveis nas cadeias de XLSX e Prisma | Substituídos o leitor/escritor de planilha, atualizado Prisma para 7.10.1 e fixadas versões corrigidas de transitivas. Repetidos boot limpo, XLSX/PDF, importação, integração e auditoria |
| Retomada do ambiente interrompeu processos locais | Volume e código foram preservados. Compose e serviços foram iniciados novamente; o seed e as migrations idempotentes foram conferidos |

## Condições de ensaio

A interrupção do worker usa um processo real do runtime que termina depois de gravar o efeito na projeção e antes de confirmar a outbox. O teste antecipa a expiração da lease no banco descartável. O teste de link usa TTL de um segundo e aguarda seu vencimento real. O teste de foto interrompe no navegador a resposta depois do commit, força recarga offline e verifica uma única foto após o retry. O teste de conflito abre dois contextos autenticados, preserva a primeira escrita e exige revisão da segunda.

O tempo do ensaio de recuperação, a contagem local de avisos da auditoria npm e o resultado amostrado do axe se referem somente ao ambiente e aos dados descritos. Homologação de conta Microsoft, aparelho físico, scanner/estratégia de anexos em produção, testes de carga, PITR e documentação jurídica continuam nas pendências.

## Publicação no GitHub

O proprietário autorizou o envio após a verificação local. O Git HTTPS do ambiente tentou publicar como `rafael007rhf` e recebeu HTTP 403. A conexão GitHub de `macielhgustavo` confirmou permissão de escrita e foi usada para enviar os 101 arquivos versionados ao `main`. Cada blob remoto teve SHA idêntico ao blob local. Um clone limpo confirmou o mesmo SHA de árvore `78af0a15cb6060d8243b96bb3caf90a87842d89f` na primeira publicação. O workflow do GitHub Actions iniciou na publicação e seu resultado deve ser conferido antes de usar o status de CI como evidência.

O `main` remoto usa commits criados pela conexão GitHub. O histórico granular dos commits locais permanece na branch `implementacao/piloto-oficina` e no bundle Git entregue separadamente. Ambos contêm a mesma árvore de arquivos na revisão publicada.
