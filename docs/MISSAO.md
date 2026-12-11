# MISSÃO CODEX — Construção da plataforma operacional B2B

Use o arquivo `PRD_Plataforma_B2B.md` como fonte de requisitos. Se não existir no repositório, copie a versão fornecida para `docs/PRD.md` preservando o conteúdo. Esta missão é de implementação real, não de gerar um protótipo estático ou apenas um plano.

## Objetivo

Construir um produto multi-tenant de gestão operacional, começando pelo fluxo completo de ordens de serviço de uma oficina de alinhamento e balanceamento. Entregar uma base extensível para formulários, workflows, equipes, agenda, orçamentos, portal, financeiro, estoque e automações. Priorizar um piloto confiável antes de ampliar o escopo.

## Regras de execução

1. Inspecione o repositório, branch, dependências, convenções e testes antes de editar. Se estiver vazio, inicialize o monorepo conforme PRD. Se houver código funcional, preserve-o e documente divergências; não apague nem reescreva gratuitamente. Não suponha que um repositório específico foi autorizado.
2. Mantenha um backlog em `docs/IMPLEMENTATION_STATUS.md` com épico, requisito, AC, estado, evidência, comando de teste, bloqueio e próximo passo. Estados: TODO, IN_PROGRESS, VERIFIED, BLOCKED. Só marque VERIFIED com evidência real.
3. Registre decisões de arquitetura em ADRs curtos; fixe dependências compatíveis e lockfile. Use PostgreSQL real local, não simule persistência em memória nas jornadas principais. Docker Compose para DB, Redis e storage compatível quando necessário.
4. Trabalhe por fatias verticais; cada entrega inclui UI, API, autorização, persistência, validação, testes e feedback de erro. Não use botões falsos, telas vazias, links inertes, valores hardcoded de produção ou resultados simulados sem identificação.
5. Implemente isolamento por tenant no servidor e no banco, incluindo jobs, anexos, busca, relatórios e cache. Crie duas organizações fictícias e teste acesso cruzado. Não confie em tenant enviado pelo cliente sem membership validada.
6. Preserve segurança: segredos fora do repo, `.env.example`, cookies/tokens seguros, CSRF conforme arquitetura, schemas de entrada, rate limit, auditoria, storage privado, logs redigidos. Nenhum dado real, credencial, cobrança, envio de mensagens, publicação pública ou alteração externa sem autorização. Não copie código, marca ou telas de concorrentes.
7. Use dados sintéticos claramente identificados; fixtures para cenários normais, conflito, falha, cancelamento e pagamentos. Não invente preços reais ou requisitos confirmados.
8. Execute testes relevantes após cada fatia; se ambiente não permitir, informe exatamente o que faltou. Não invente aprovação. Corrija regressões; preserve histórico e migrations. Não use git push, deploy ou alterações destrutivas sem autorização.
9. Avance até o limite do ambiente e da sessão. Em bloqueios externos, implemente adapter/teste local seguro, rotule o bloqueio e continue tarefas independentes. Não trate integração simulada como produção.

## Stack e direção visual

Next.js + TypeScript, Tailwind + shadcn/ui ou componentes equivalentes, NestJS, PostgreSQL + Prisma, Redis/BullMQ, IndexedDB, storage S3-compatible, OpenAPI, testes unitários/integração e Playwright. PWA inicial, sem app nativo prematuro. Se o repositório já tiver stack compatível e funcional, justifique preservar em ADR em vez de migrar automaticamente.

Interface própria profissional, clara e responsiva, tema claro/escuro, Geist ou equivalente, tabela densa desktop e fluxo mobile otimizado. Referências de qualidade: Linear, Stripe, Raycast; sem copiar layouts literalmente. Localização pt-BR, BRL, UTC no banco e fuso configurável. Acessibilidade e estados loading/empty/error/offline/forbidden em todo fluxo relevante.

## Fase 0 — Fundação

- Inspeção inicial e baseline de testes; criar README, scripts padronizados, CI, compose, migrations, seed sintético, `.env.example`, OpenAPI inicial, healthchecks.
- Monorepo `apps/web`, `apps/api`, `apps/worker`, `packages/domain`, `packages/db`, `packages/ui`, `packages/contracts` e estrutura de docs, ou equivalente justificado.
- Auth, organizações, filiais, membership, RBAC, convites, sessão, revogação, auditoria e shell web. Testes de acesso cruzado desde a primeira migration.
- Gate: instalação limpa reproduzível; lint/typecheck/build/test; duas organizações isoladas.

## Fase 1 — MVP completo e utilizável

- Cadastros de clientes, contatos, veículos, frotas, serviços e funcionários; busca, filtros, importação com prévia e inativação.
- OS conforme RF-003: número, data, placa, motorista, vendedor, frota, KM, serviços, quantidade, preço, outros, ocorrência, total, pagamento, alinhador, anexos. Catálogo configurável, preços snapshot; semântica de valores em centavos, cálculo server-side e testes de arredondamento.
- Máquina de estados, responsável, histórico, revisão, conclusão e cancelamento; pagamentos simples separados do status operacional. Documento PDF versionado; XLSX com abas OS e Itens e proteção contra fórmulas.
- Dashboard com indicadores definidos e relatórios filtráveis; não mostrar margem quando custo não existe.
- PWA instalável, fila persistente, IDs estáveis, idempotência, conflitos explícitos, fotos com retry, estados de sync e reautenticação; validar limitações em dispositivo real antes de afirmar suporte.
- Outbox transacional, worker, integração Excel por adapter e mock determinístico; configuração, mapeamento, reconciliação e falhas. Integração real Microsoft Graph somente com ambiente autorizado e compatibilidade confirmada. Se arquivo local, exportação XLSX funciona independentemente.
- Gate: AC-01 a AC-20 e AC-28 conforme escopo; testes reais de DB, duplicação, concorrência, isolamento, rede e recuperação. Os que dependem de conta/aparelho/cliente ficam BLOCKED com instruções de homologação.

## Fase 2 — Produto comercial

Somente após gate técnico do MVP e sem mascarar pendências do piloto: formulários dinâmicos versionados com lógica condicional, workflows versionados e validados, agenda, orçamentos com aprovação e conversão idempotente, portal isolado e notificações. Implementar RF-011 a RF-015, RF-024 e AC-21 a AC-23. Onboarding de segundo tenant por configuração. Feature flags e limites por plano, sem cobrança real não autorizada.

## Fase 3 — Plataforma avançada

Ativos, estoque transacional, contratos/SLA, recebíveis/custos, automações com DSL segura, webhooks assinados, templates setoriais e administração SaaS. Executar RF-016 a RF-023 conforme backlog, com AC-24 a AC-27. Inteligência operacional inicialmente determinística. Não introduzir IA paga por padrão.

## Entrega ao fim de cada execução

- Resumo do que foi implementado, arquivos principais e decisões tomadas.
- Matriz de requisitos/AC concluídos com evidência e comandos executados (incluindo falhas).
- Como rodar localmente do zero e usuários sintéticos de demonstração (sem credenciais reais).
- Migrations, setup, variáveis necessárias, OpenAPI, runbook de backup/restore e fluxo de sync.
- Bloqueios, riscos e limitações reais, funcionalidades ainda não implementadas, próximo épico.
- Se houver commit local permitido, faça commits pequenos com mensagens claras; informe branch e estado do Git. Não faça push/deploy sem autorização.

Comece pela inspeção e implemente a primeira fatia funcional imediatamente. Não se limite a responder com recomendações. O critério de qualidade é uma jornada real: login -> nova OS -> seleção de serviços -> cálculo -> execução -> conclusão -> PDF/XLSX -> dashboard, persistida em banco, autorizada, testada e preparada para sincronização offline. A expansão só deve ocorrer sobre esta base validada.
