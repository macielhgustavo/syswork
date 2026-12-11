# Registro de verificação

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
