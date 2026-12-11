# Guia técnico

## Componentes e dependências

| Caminho | Responsabilidade |
|---|---|
| apps/web/app | Shell Next.js, login, cadastro, dashboard, editor, detalhe, relatórios e configurações |
| apps/web/lib | Cliente HTTP, sessão de trabalho, IndexedDB e recuperação de alterações |
| apps/web/public | Service worker, manifesto, ícones e fotografia da tela de login |
| apps/api/src | Controllers NestJS, autorização, transações, regras, documentos e relatórios |
| apps/worker/src | Consumo periódico da outbox e adaptador Excel local |
| packages/domain | Papéis, permissões, transições, limites e aritmética de valores |
| packages/contracts | Schemas Zod compartilhados das operações principais |
| packages/db | Pool PostgreSQL, geração Prisma para identidade, migrations e seed sintético |
| packages/ui | Componentes visuais comuns e estados acessíveis |
| scripts, tests | Bootstrap, supervisão local, contrato, backup, testes e CI |

O processo Next encaminha /api/v1 para a API em loopback, propagando somente os cabeçalhos necessários. Estáticos são públicos. Dados operacionais exigem sessão. Nest concentra o fluxo de negócio e o worker roda continuamente. A escala horizontal requer limites globais, balanceador de borda, métricas e capacidade dimensionados. O contador de login no banco e os locks da fila funcionam entre instâncias.

## Configuração

| Variável | Consumidor e finalidade |
|---|---|
| POSTGRES_PASSWORD | Compose, senha do proprietário local |
| DATABASE_ADMIN_URL | Migration, seed e ensaio administrativo. Nunca expor ao cliente |
| APP_DB_PASSWORD | Senha aleatória para criação inicial da role restrita |
| DATABASE_URL | API e worker. Usar syswork_runtime sem SUPERUSER/BYPASSRLS |
| DEMO_PASSWORD, APP_MODE | Somente bootstrap demonstrativo e indicação da demo. APP_MODE=demo habilita seed |
| APP_ORIGIN | Origem exata usada para validação de mutações; HTTPS habilita cookie Secure |
| SYSWORK_DB_PORT | Porta local do PostgreSQL. Padrão 55432; env:init usa a mesma porta nas duas URLs |
| PHOTO_SIGNING_KEY | Chave HMAC de 32 bytes em hexadecimal para links privados. Compartilhar somente entre réplicas da API; rotação invalida links vigentes |
| ATTACHMENT_LINK_TTL_SECONDS | TTL de link de foto entre 1 e 60 segundos; padrão 60 |
| API_PORT, PORT | API de loopback 3101 e web 3000 por padrão |
| CHROMIUM_PATH | Executável alternativo para E2E |

Cookies são HttpOnly, SameSite=Strict e recebem Secure em HTTPS. Token aleatório de 256 bits é armazenado no banco por hash, com validade de oito horas. Senhas usam bcrypt com custo 12 sobre digest SHA-256 de comprimento fixo. Convites usam token aleatório, hash, vínculo ao endereço e vencimento de 24 horas. Resgate para conta existente exige a senha dessa identidade. Links de convite transitam no fragmento da URL. A aplicação não envia e-mails.

Mutações exigem X-Syswork-Request e validam Origin quando presente. Não há CORS permissivo. A troca de unidade valida membership e rotaciona sessão. Cada acesso online revalida organização, filial, pessoa e vínculo ativos. Revogação invalida sessões da membership. O técnico atua somente na sua OS. Entrada passa por schemas estritos nas rotas de escrita. O arquivo OpenAPI descreve formatos e erros.

## PostgreSQL e modelo

O proprietário instala migrations sequenciais. schema_versions grava SHA-256 e horário. Um lock consultivo impede migrações concorrentes. Cada migration é atômica. O bootstrap da API e do worker recusa runtime com SUPERUSER ou BYPASSRLS. Um arquivo aplicado com digest divergente interrompe o processo. O papel da aplicação tem grants explícitos. Tabelas operacionais usam FORCE ROW LEVEL SECURITY por empresa e filial; referências compostas preservam o vínculo entre entidades. A autorização de ações e atribuição é revalidada na API.

Entidades globais de identidade: organizations, branches, accounts, memberships e sessions. A administração usa consultas com escopo explícito. No domínio, customers, contacts, fleets e vehicles modelam clientes e frota; services e service_prices preservam histórico de preço. orders usa contador por unidade e item com snapshot. events, revisions, payments e audit têm escrita append-only para o runtime nas operações usuais. receipts conserva resposta idempotente. attachments armazena JPEG privado. outbox e excel_mock materializam o fluxo do worker. policies define as regras de fechamento. excel_configuration guarda o mapeamento por unidade. Consulte os arquivos SQL numerados para índices, FKs, triggers e grants efetivos.

BRL usa centavos inteiros. Quantidade usa milésimos, representação 1000 para uma unidade. O servidor valida no máximo 100 linhas por OS e limites de grandeza antes de gravar. Fechamento grava revisão integral para PDF. A unidade pode permitir reabertura por gestor com motivo e saldo recebido líquido zero. O PDF antigo continua acessível. A correção passa novamente por execução e revisão, gera versão superior e atualiza a outbox. Ajuste de data de abertura é autorizado e auditado. Placa fora do padrão brasileiro requer justificativa e perfil de gestão. Relatórios consultam a unidade corrente, aplicam filtros no servidor e preservam tipos numéricos e data no XLSX. Texto fornecido pelo operador é gravado como célula textual.

## Operar e observar

- Health check em GET /api/v1/health valida conexão ao banco. HTTP 200 indica disponibilidade pontual. O Compose também executa pg_isready.
- O cabeçalho x-request-id identifica a requisição. Erros internos registram tipo e correlação em JSON, sem incluir payload, senha, token, foto ou string de conexão. Auditoria funcional registra ação, ator, recurso, contexto, horário e diff mínimo.
- A busca aceita número, placa ou cliente. A lista de OS pagina 50 registros por cursor de número. Exportação limita a seleção a 5.000 ordens. Histórico de auditoria e integração exibem os últimos 100 eventos. Catálogos do piloto carregam por unidade. Grandes volumes exigem paginação incremental e teste de carga.
- Métricas do dashboard usam abertura para OS abertas, conclusão para faturamento operacional e data de lançamento para recebido líquido. Em andamento e saldo a receber representam a carteira atual. Relatórios selecionam por data de abertura e distinguem subtotal dos itens, valores concluídos e recebimentos. Datas de calendário usam o fuso IANA da unidade e instantes em timestamptz.
- Em produção, configurar TLS, secret manager e credenciais separadas para banco e processos, storage privado, revisão dos cabeçalhos, limites de tráfego na borda, monitoramento, PITR, retenção e alertas. Rotação de role/senha exige operação explícita; o migrador preserva uma role preexistente.
- Revisar retenção e acesso a fotos, placas, contatos, nomes e dados financeiros conforme as finalidades do cliente. Validar contrato, exportação de dados, atendimento a titulares e dispositivo compartilhado com o responsável. MFA, recuperação de senha com provedor, pentest autorizado e homologação LGPD são pendências comerciais.

## Dependências e ativos

Versões diretas são exatas em package.json. O lockfile fixa a árvore. Próximas atualizações devem repetir instalações limpas e as três suítes. Next/React/Nest, pg, Zod, Sharp, Prisma, PDFKit e leitores/escritores XLSX têm suas licenças distribuídas nos pacotes. Geist é hospedada no projeto através de Fontsource; ícones são Lucide. A foto da tela de login é o ativo Unsplash photo-1486262715619-67b85e0b08d3, obtido de https://images.unsplash.com/photo-1486262715619-67b85e0b08d3. O cliente carrega a cópia local. Sem provedor pago ou assinatura técnica exigida para a demo. Custos de produção dependem de volume, hospedagem, storage, backup e suporte.
