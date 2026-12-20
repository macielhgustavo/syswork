# Syswork 0.1.0-rc.2 • bloco 5.4

**Decisão em 19/12/2026 — manter em validação.** A jornada sintética fecha o ciclo da primeira aferição ao relatório e à suspensão. Faltam aceite físico, ambiente autenticado, solução para correções retroativas e decisões sobre segurança e operação. Não autorizar dados reais ou lançamento comercial. Identificador documental do candidato baseado na versão 0.1.0 do monorepo. Sem tag, publicação ou alteração da versão de protocolo.

[PR em rascunho](https://github.com/macielhgustavo/syswork/pull/11) · [Execuções por SHA](https://github.com/macielhgustavo/syswork/actions?query=branch%3Aintegration%2Fbloco-05-4) · [Prévia protegida](https://syswork-git-integration-bloco-05-4-gustavos-projects-99423559.vercel.app/site)

## Atualização da RC.2

O CI da RC.1 em f8fb43b passou no [push](https://github.com/macielhgustavo/syswork/actions/runs/50411990803), na [PR](https://github.com/macielhgustavo/syswork/actions/runs/50411996421) e no [Android](https://github.com/macielhgustavo/syswork/actions/runs/50411996582). Para a ponta atual conferir o SHA na PR 11. A matriz abaixo registra o corte anterior.

- Troca de filial e renovação móvel preservam o identificador revogável e o instante de emissão. A troca web não estende a validade. A rotação só atualiza a linha ainda válida. Testes de regressão em tests/frota-api.test.ts.
- Cron autorizado registra duração e ID de correlação. Monitorar outbox.failed, atrasos e falhas parciais em outbox.completed. Não presumir agendamento contínuo na prévia.
- [Homologação isolada e reversão](operacao.md). Migrações 001–020 conferidas. A revisão local da RC.2 passou em 37 testes unitários, lint, tipos web e mobile, build e contrato de 87 operações.
- Evidência externa da ponta e decisão final devem acompanhar a PR após o CI. Não utilizar dados reais.

## Matriz de aceite

Avaliar cada dimensão por dois requisitos de mesmo valor, escolhidos pelo risco à operação de 50 veículos. A coluna de pontos conta apenas critérios com evidência, metade do peso por requisito. A ausência de prova não significa que a funcionalidade não existe. Um P0 ou P1 de integridade, segurança ou continuidade sem mitigação aceita bloqueia entrada independentemente da soma. Esta fotografia local antecede o CI do SHA final. Atualizar a decisão em ata após os ensaios externos.

| Dimensão e peso | Requisito com evidência local | Segundo requisito, ainda aberto | Pontos |
|---|---|---|---:|
| Engenharia 10 | Instalação limpa, geração, lint, tipos e build | CI final incluindo Android | 5 |
| Completude 20 | Jornada sintética e relatórios reconciliados | Retificação e compensação de pneus validadas | 10 |
| Visual 10 | 5 larguras, 6 geometrias, teclado e axe nos recortes | Uso do mapa com equipe de campo e toque real | 5 |
| Segurança 20 | Testes negativos de API e persistência | Revisão de grants, configuração e autorização na prévia | 10 |
| Confiabilidade 20 | Concorrência, rollback, atualização e restore local | Fila em celular e recuperação remota comprovadas | 10 |
| Operação 15 | Carga mista de 50 com zero erros e leitura p95 inferior a 1 s | Alerta, suporte e contingência ensaiados pelo responsável | 7,5 |
| Comercial 5 | Contato, plano, convite, suspensão e reativação sintéticos | Preço, contrato, privacidade e aceite assinados | 2,5 |

**50 de 100 pontos de evidência no corte local.** Não é percentual de código pronto. O limiar de um segundo é proposta interna para leitura local, não SLA. CI verde posterior acrescenta 5 pontos quando os três fluxos obrigatórios do mesmo SHA terminarem com sucesso.

## Notas da versão e matriz funcional

| Área | Alteração ou verificação | Estado |
|---|---|---|
| Pneus | Vida avançada sinaliza histórico parcial. A vida conhecida mantém CPK. Disputa de montagem, rodízio, estepe e rollback testados | Validada apenas localmente |
| Operações | Checklist, ordem, manutenção, abastecimento, estoque e estornos existentes | Validada apenas localmente |
| Financeiro | Compra aprovada por terceiro, exportações, rateio e coortes. Correção de leitura já validada e de custo de pneu permanecem lacunas | Implementada parcialmente |
| Plataforma | Planos, limite, importação, sessão, suporte e contato | Validada apenas localmente |
| Intelligence | 11 relatórios, filtros selecionados e worker exercitados. Sem garantia de frequência em preview | Aguardando homologação externa |
| Campo | Proteção de fragmentos, isolamento de legado e confirmação por UUID | Aguardando teste físico |
| Web | Senha ao trocar modo, menu, zoom e ausência de custo aprovado | Validada apenas localmente |
| Infraestrutura | Diagnóstico de 503 e reconciliação de todas as tabelas | Aguardando homologação externa |
| Pagamento | Cobrança real excluída do contrato de teste | Não aplicável ao ensaio |
| Termos, preço e início | Minutas internas disponíveis | Aguardando decisão comercial |

## Evidência reproduzível

Node 24.24.0, PostgreSQL 17.12 descartável com autenticação SCRAM e Chromium 158 headless. O ambiente não tinha Docker nem binário do Chromium no local indicado pelo wrapper. Foi usada instalação isolada do PostgreSQL e CHROMIUM_PATH. A CLI tsx tentava abrir um socket IPC indisponível, por isso o executor usa node --import tsx. Nenhum teste removido.

| Ciclo | Execução e resultado |
|---|---|
| 1 | [Baseline, arquitetura e achados](auditoria.md), [87 operações e 69 tabelas](inventario.md). npm ci, Prisma e api:spec:check verificadas |
| 2 | [Fila móvel](mobile.md) 17/17 e acesso negativo. npm audit passou de 6 moderados para 0 conhecidos no lock avaliado |
| 3 | npm test 102/102, zero ignorados, incluindo 36 unitários. [Jornada](jornada.md) por HTTP e SQL em 2,61 s. R$ 123,45 / 1.000 km = R$ 0,12345/km. Divisão de R$ 100,01 em 50,00 e 50,01. Leitura de PDF e XLSX nos 11 relatórios |
| 4 | [Desempenho](perf.md) 252 operações sem erro. Com 50 veículos leitura p95 65,04 ms e escrita p95 8,16 ms. Com 500 leitura p95 774,08 ms. Com 5.000 mediana 3.559,17 ms, seis leituras. [Web](visual.md) 21/21 Playwright. Navegação da landing em uma coleta 141 ms, recursos transferidos 667.672 bytes, sem inferência de percentil |
| 5 | npm run test:vercel 21/21 em Next local, cron autorizado e recusado, origem recusada e 503 sem variáveis testados. Preview externa bloqueada por autenticação. Lint, typecheck e build web passaram localmente |
| 6 | Banco limpo 001–020. Arquivo Git de 40ffe4f migrado e semeado em 018, atualizado e reaplicado em 020 sem alteração das contagens de 38 pneus, 18 veículos e 82 movimentos. Restore local comparou 69 tabelas incluindo contato e validou saldos. 12 constraints de legado verificadas em transação revertida. 293 ms para restaurar e conferir o clone pequeno na repetição com essas verificações, sem contar geração, transporte, detecção ou retorno do serviço |

Cobertura V8 dos 36 testes unitários com --experimental-test-coverage e filtros packages/domain/**/*.ts e apps/mobile/src/**/*.ts. Nos sete arquivos carregados, 94,89% de linhas, 91,43% de ramos e 83,26% de funções. Não extrapolar para monorepo, React Native ou API. As duas execuções web repetem os mesmos 21 cenários em topologias diferentes.

## Antes e depois

[Mapa anterior](../images/refino-web/m-mapa.png) · [390 px atual](telas/rc-mapa-390.png) · [Desktop atual](telas/rc-mapa-1440.png) · [Login](telas/rc-login-390.png) · [Console](telas/rc-console-390.png) · [Site](telas/site-390.png). Capturas sintéticas, sem sessão exportada. O recorte anterior é histórico, não uma comparação pixel a pixel. Na inspeção intermediária TX-0105 aparecia como R$ 0,0000/km. A ficha atual identifica ausência de custo aprovado e a regressão confere o rótulo após cancelar rodízio.

## Checklist para nova decisão

- [x] Evidência local de isolamento, CPK, idempotência, migração, recuperação e carga do piloto.
- [ ] Confirmar árvore e CI da ponta em GitHub, incluindo assinatura, hash e emulador do APK de homologação.
- [ ] Executar [runbook](operacao.md) em prévia isolada, validar usuário e fila, testar restore remoto e monitoramento.
- [ ] Aprovar fluxo de correção financeira e de km, papéis de acesso e contingência. Não editar registros originais.
- [ ] Cumprir [roteiro de campo](mobile.md), conciliar aparelhos e obter aceite de UX.
- [ ] Proprietário escolhe infraestrutura autorizada para uso comercial, frequência de alertas, escala de suporte, RPO/RTO e dois aprovadores.
- [ ] Aprovar [minutas](privacidade.md), valores e limites de contrato, canal de incidentes e [onboarding de 60 dias](piloto.md). Registrar autorização expressa antes do início.

Backlog posterior ao fechamento dos bloqueios. Priorizar WebAuthn e recuperação assistida, política CSP com nonce, acessibilidade manual, análise de planos de execução a partir de 500 veículos e automação de retenção aprovada. Ver riscos P0–P3 na auditoria.
