# Auditoria técnica, segurança e risco residual

## Ponto de partida de 18/12/2026

Branch de trabalho integration/bloco-05-4, base integration/bloco-05-3 em 51839189720db46dc81cefaf885079b61a93204b. [PR 10](https://github.com/macielhgustavo/syswork/pull/10) aberta em rascunho. GitHub Actions retornou success para push e pull_request da referência. Main e fix/seguranca-custos-ip em dab001452561651df7b9ac38e56ed61c2638951f. Ancestral comum 4b145ea1fefe26cf6201e41445ab211932078d31. O único patch divergente da main já está em 151b79b, confirmado pelo sinal negativo de git cherry. Sem merge.

Pontas ancestrais verificadas por git branch -r --no-merged na base. Integrações 01 2119950, 02 306b1c1, 03 54cd9c6, 04 122df66, 05-1 417592f, 05-2 40ffe4f. Features f1-2-piloto 6622e09, fase1-consolidacao 74bb8a2, fase1-pneus f2469d3, mobile-nativo 2fdca08 e ui-crystal-blue 4aafeaf. Para repetir, comparar os hashes remotos com git ls-remote origin refs/heads/main refs/heads/integration/bloco-05-4 e inspecionar o histórico da PR 11.

## Fronteiras

- Monorepo npm, Next 16, React 19 e Geist. Web/PWA, console e site no mesmo build. A raiz abre o aplicativo. Login e operação dependem de sessão. Cache e fila do navegador são diferentes da persistência nativa. API Nest 11, contratos Zod compartilhados, Prisma e SQL pg. O [inventário](inventario.md) liga rotas e tabelas. Ver ADRs 001–010 e migrations 001–020 para transações e políticas.
- Escopo definido na transação por identidade, organização e filial, com RLS no banco operacional. O console usa sw_control, senha e código descartável, não sw_session. O cliente nativo usa Bearer separado. Sessão web de oito horas, nativa até cinco horas limitada pelo início da sessão original. O suporte permite diagnóstico limitado por autorização, sem assumir o usuário.
- Worker usa eventos persistidos, concessão temporária, recuperação e projeção local. Aplicação Expo com SQLite em WAL, chunks cifrados, chave no SecureStore e leitura controlada do legado. Movimentações complexas ficam online. Ver [mobile](mobile.md) e [operação](operacao.md).
- Não foram encontrados marcadores TODO, FIXME ou HACK na busca textual dos fontes TS, TSX e MJS. Não é prova de ausência de código morto. O adaptador local de Excel, os dados demonstrativos do site e as políticas de teste não comprovam integrações comerciais.

## Matriz de permissões resumida

Aplicar vínculo ativo, segmento e filial antes da função. Ações em packages/domain/index.ts, security.ts, frota.ts, platform.ts, operations.ts e supplies.ts. Esta é uma matriz operacional, não uma concessão SQL.

| Identidade | Ações relevantes | Limite a testar |
|---|---|---|
| Operador Syswork | Plano, contrato, ativação, contatos e catálogo | Sessão distinta, suporte restrito por concessão |
| Admin da transportadora | Equipe, cadastro, movimento e consulta financeira | Não decide custo de pneu |
| Gestor de frota | Gestão, movimentos, decisão e relatórios | Sem decisão própria havendo outro aprovador elegível |
| Financeiro | Custos, decisões, conciliações, exportação permitida | Sem montagem ou alteração física |
| Borracheiro | Consulta operacional, movimento e aferição | Sem cadastro de carcaça ou campos financeiros |
| Motorista | Escala, coleta permitida e abastecimento | Sem BI financeiro ou administração |
| Técnico de frota | Execução operacional de manutenção | Sem acesso geral a custo de pneus |
| Comprador | Pedidos e fornecedor | Não recebe como almoxarife |
| Almoxarife | Depósito e recebimento de compras aprovadas | Valores ocultos, sem aprovação de compra |
| Oficina | Admin, gestor, atendimento, técnico e financeiro conforme ordem e atribuição | Sem rotas da transportadora por compartilhar nome de função |

## Registro de achados

| Risco | Impacto e evidência | Tratamento e situação |
|---|---|---|
| P0 | Sem ponteiro e primeiro slot, fragmentos remanescentes eram tratados como fila vazia em outbox.ts | Leitura interrompida sem sobrescrever. Testes de fragmentos e migração. Validada apenas localmente, aguarda teste físico |
| P1 | Recibo malformado podia baixar aferição de conflito | UUID obrigatório antes da baixa. Regressão local aprovada |
| P1 | Vida inicial avançada reduzia indevidamente CPK de carcaça | Consulta lateral agora confere sequência. Teste cadastra vida 2 e verifica exclusão do total e preservação da vida |
| P1 | TX-0105 aparecia com custo zero sem valor aprovado | Mapa e ficha identificam ausência. Central continua parcial conforme ADR 004. Usar coorte reconciliada para avaliação financeira |
| P1 | Alternância de formulário reaproveitava entrada confidencial | Remontagem e teste de máscara/campos vazios, validada apenas localmente |
| P1 | Falha de configuração antes do Nest retornava 503 sem ID | Logging restrito e teste com segunda instância isolada. Aguardando homologação externa |
| P1 | Restauração não comparava demo_requests | Registro sintético, verificação do catálogo e hashes. Validada apenas localmente |
| P1 | Runtime único com acesso a tabelas de identidade fora de RLS | ADR 009. Migração 025 retira `INSERT` direto do runtime no catálogo global e exige sessão interna na publicação; ainda revisar grants de leitura das tabelas de autenticação e separar papéis antes de dados reais. Implementada parcialmente |
| P1 | Retenção LGPD sem política aprovada e sem ensaio com dados reais | ADR 011. Migração 026 adiciona política versionada em rascunho, aprovação explícita no console, bloqueios, simulação, execução serializada pelo worker a cada 23 h, evidências sem dados pessoais e comandos por funções restritas; financeiro apenas para revisão manual. Aprovação jurídica, definição de controlador/operador e backup externo continuam pendentes |
| P1 | Retificação retroativa de hodômetro já aceito e compensação formal de custo de pneu não demonstradas | Bloquear edição direta. Projetar evento compensatório, reconstrução de segmentos, aprovação dupla e reprocessamento, com aceite financeiro. Não iniciada para esses dois fluxos |
| P1 | Sem evidência de plantão, restore remoto, cadência de alertas e uso físico | Testes do runbook e ensaio em campo antes da entrada. Bloqueada a liberação |
| P2 | Seis alertas moderados no npm audit, cadeias Expo e SVG | Overrides restritos de minimatch e css-what, lock e instalação limpa. Auditoria retornou zero. Confirmar APK e uso de SVG na versão atualizada |
| P2 | Tab pulava links e zoom podia ocultar seleção | Alteração de foco e limites, Playwright e axe locais |
| P2 | Leitura de 5.000 veículos supera 3 s na amostra | Examinar plano em clone, filtros por período e agregação. Evitar cache entre filiais. Não bloqueia o escopo de 50 |
| P3 | Recuperação sem chave e autenticação resistente a phishing | Planejar WebAuthn conforme ADR 009 e recuperação com dupla aprovação. Não iniciada |

## Segurança e limites da evidência

Os testes verificam recusa HTTP, efeitos SQL, transações revertidas, ocultação de custos, vínculo vencido, revogação, contrato suspenso, mudança de filial, suporte expirado, tentativa de decisão própria, reenvio e concorrência. Ver testes api, frota-api, jornada, connection, browser e mobile. Em src/application.ts mutações exigem cabeçalho e origem permitida quando informada. O proxy local substitui o endereço encaminhado. Login limita por IP e e-mail. Cookies HttpOnly e SameSite estrito, Secure na Vercel. A prévia deve confirmar os cabeçalhos de origem e o proxy reais.

CSP bloqueia enquadramento e objetos mas ainda permite scripts e estilos inline. Avaliar nonce em build separado. Há validação de fotos, tamanho e links temporários. Faltam revisão independente de XSS, CORS, autorização de todos os identificadores e objetos, uploads, consultas dinâmicas, ciclo de segredos, abuso distribuído, isolamento do cache offline e retenção de logs. Não houve ataque de credenciais ou sondagem de clientes. Nenhum selo de conformidade. Rever o risco da exceção de aprovação em filiais pequenas. Exigir dois aprovadores elegíveis no piloto.
