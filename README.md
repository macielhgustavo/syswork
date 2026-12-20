# Syswork

[Bloco 5.4 • avaliação do candidato 0.1.0-rc.2](docs/rc/README.md) · Integração em validação. Consulte este relatório antes das instruções históricas. [Processo de release](docs/runbooks/release.md).

[Integração de frotas e próximos módulos](docs/EVOLUCAO-FROTAS.md) · [Estado e evidências](docs/IMPLEMENTATION_STATUS.md) · [Aplicativo nativo](apps/mobile/README.md)

Plataforma de gestão operacional B2B em português. A primeira entrega atende oficinas de alinhamento e balanceamento. A fonte de verdade é PostgreSQL. O piloto técnico inclui duas oficinas sintéticas, abertura e execução de ordens, fechamento por política da unidade, recebimentos, documentos e fila offline. O aceite comercial e em aparelho físico está pendente.

## Bloco 02 em homologação local

[Configuração web, API e Android por USB](docs/runbooks/homologacao-bloco-02.md) · [Decisões e limites](docs/adr/005-operacoes.md). A versão do bloco 02 requer o backend desta branch. O piloto abaixo pertence à entrega anterior.

## Piloto publicado

[Abrir o Syswork](https://syswork.vercel.app) · [Primeiro acesso e operação na Vercel](docs/runbooks/vercel.md). Use somente dados sintéticos. A instalação local abaixo tem contas e credenciais próprias.

## Executar do zero

Requisitos locais: Node.js 22.13+ ou 24 LTS, npm com suporte a workspaces, Docker Compose v2. Para os testes de PDF instale o utilitário `pdftotext` (pacote `poppler-utils` em Debian/Ubuntu). Para E2E use o Chromium do sistema ou instale o navegador do Playwright.

```bash
npm ci
npm run env:init
docker compose up -d --wait
npm run db:generate
npm run db:migrate
npm run db:seed
npm run build
npm start
```

Se o `.env` da demonstração local é anterior à migration 030, pare a aplicação e rode `node scripts/identity-env.mjs` antes de `npm run db:migrate`. Instalações novas já recebem `IDENTITY_DATABASE_URL` em `env:init`. Veja [operação e identidade](docs/runbooks/operacao-web.md).

Abra `http://localhost:3000`. O comando de início sobe Next.js, API em loopback e worker local. Use `npm run dev` durante desenvolvimento. A PWA registrada pelo build de produção permite o ensaio offline. `env:init` cria um .env privado e recusa sobrescrever um arquivo existente. Migration e seed podem ser executados novamente. O seed exige APP_MODE=demo e preserva organizações já criadas. Para encerrar a demo e manter o banco, use Ctrl+C e `docker compose stop`.

## Usuários sintéticos

| Empresa | Administradora | Técnico | Financeiro | Atendimento |
|---|---|---|---|---|
| Oficina Aurora | admin@aurora.example | tecnico@aurora.example | financeiro@aurora.example | atendimento@aurora.example |
| Oficina Horizonte | admin@horizonte.example | tecnico@horizonte.example | financeiro@horizonte.example | atendimento@horizonte.example |

A senha das contas de demonstração é o valor de `DEMO_PASSWORD` no .env local. A instalação gera esse valor aleatoriamente. Para consultar somente a senha de demonstração, execute `node --env-file=.env -p "process.env.DEMO_PASSWORD"` na raiz. A alteração posterior da variável não redefine senhas existentes. O proprietário do ambiente pode consultar o arquivo em um editor local. Preços, empresas, nomes e transações do seed são sintéticos.

## Transportadora piloto · F1.2

A jornada da transportadora funciona pelo navegador. Na Vercel, use o [convite do piloto](docs/runbooks/vercel.md#primeiro-administrador). As contas da tabela abaixo são exclusivas da demonstração local com as dez migrações. O seed preserva organizações existentes. Na migração de dados anteriores, valores sem evidência de aprovação exigem conciliação.

| Perfil | Rota Azul | Cargas Sul |
|---|---|---|
| Administrador | admin@rotaazul.example | admin@cargasul.example |
| Gestor | gestor@rotaazul.example | gestor@cargasul.example |
| Borracheiro | borracheiro@rotaazul.example | borracheiro@cargasul.example |
| Financeiro | financeiro@rotaazul.example | financeiro@cargasul.example |
| Motorista | motorista@rotaazul.example | motorista@cargasul.example |

As contas acima usam a senha aleatória da demonstração. Comece em **Veículos** e siga o [guia da transportadora](docs/GUIA_OPERADOR.md#transportadoras). Para validar os perfis em paralelo, use sessões separadas do navegador. Confira também o [roteiro de homologação](docs/runbooks/homologacao.md) antes do uso em campo.

## Percorrer a jornada da oficina

1. Entre como administradora da Aurora. O painel abre na unidade atual.
2. Use **Nova OS**, selecione veículo e alinhador, inclua alinhamento dianteiro a R$ 150 e duas unidades de balanceamento a R$ 45. Com R$ 10 de desconto, o total da OS é R$ 230. Salve o rascunho e confira o número oficial.
3. Abra a OS, atribua, inicie a execução, envie para revisão e conclua. O painel de execução permite registrar KM e ocorrência. Em **Configurações**, a administradora define exigência de KM, comprovante e forma prevista, métodos disponíveis, fuso e limite de desconto.
4. Baixe o PDF da versão concluída. Registre o recebimento na OS e consulte o painel. Cada estorno gera um lançamento compensatório.
5. Em **Ordens de serviço** ou **Relatórios**, aplique filtros e baixe o XLSX. Em **Integração Excel**, acompanhe o adaptador local.
6. Para ensaiar offline, carregue o catálogo e abra a OS desejada, desative a rede, salve um rascunho e abra **Sincronização**. Recarregue e reconecte. Os testes automatizados cobrem cenários específicos listados na matriz.

![Visão geral da operação com dados das oficinas sintéticas](docs/images/painel.png)

## Documentação

| Documento | Conteúdo |
|---|---|
| [Missão](docs/MISSAO.md) e [PRD](docs/PRD.md) | Fontes fornecidas, preservadas integralmente |
| [Matriz de implementação](docs/IMPLEMENTATION_STATUS.md) | Épicos, RF, AC, comandos, evidência, pendências e próximos passos |
| [Registro de verificação](docs/VERIFICACAO.md) | Execuções locais, regressões corrigidas e limites |
| [Guia do operador](docs/GUIA_OPERADOR.md) | Uso por perfil e tela, importação, fechamento, divergências e recebimentos |
| [Guia técnico](docs/TECNICO.md) | Arquitetura, modelo, segurança, configuração e operação |
| [Contrato OpenAPI](docs/openapi.json) | Rotas e entradas; também disponível em GET /api/v1/openapi.json |
| [ADR 001](docs/adr/001-fundacao.md) e [ADR 002](docs/adr/002-sincronizacao.md) | Stack, isolamento, armazenamento, integração e concorrência |
| [Backup e restore](docs/runbooks/backup-restore.md) | Backup protegido e ensaio com reconciliação |
| [Release](docs/runbooks/release.md) | Candidato, portões por SHA, responsáveis e promoção |
| [Sincronização](docs/runbooks/sync.md) | Fila local, conflitos, foto, outbox e reprocessamento |
| [Homologação](docs/runbooks/homologacao.md) | Evidência a obter da oficina, dispositivo e workbook autorizado |

## Verificação

```bash
npm run lint
npm run typecheck
npm run api:spec:check
npm run build
npm run test:unit
npm test
npm run test:e2e
npm run test:vercel
npm run db:restore-drill
npm audit --omit=dev
```

`npm test` cria um banco efêmero com nome exclusivo, aplica migrations, semeia duas oficinas e duas transportadoras e inicia uma API real em porta livre. E2E cria outro banco e executa o build Next.js sob Chromium. O runner remove apenas seus bancos temporários. Para o navegador instalado pelo Playwright use `npx playwright install chromium`. Em Linux com Chromium de sistema, o runner detecta /usr/bin/chromium. CHROMIUM_PATH permite escolher outro executável compatível. CI está em .github/workflows/ci.yml.

O repositório é `macielhgustavo/syswork`. A publicação da F1.2 usa a branch `main`. O comando `test:vercel` exercita o modo integrado em loopback. Os [resultados locais](docs/VERIFICACAO.md) identificam a revisão de partida do CI e os limites da validação.
