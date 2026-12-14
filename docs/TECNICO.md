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

Na [Vercel](runbooks/vercel.md), uma função Node do Next carrega a mesma aplicação Nest sem abrir porta adicional. A execução curta do worker é acionada pelas mutações pertinentes e pelo cron. A API informa à interface o limite de foto do ambiente pelo campo `photoLimitMiB` em `GET /api/v1/me`.

Na instalação local, o processo Next encaminha /api/v1 para a API em loopback, propagando somente os cabeçalhos necessários. Estáticos são públicos. Dados operacionais exigem sessão. Nest concentra o fluxo de negócio e o worker roda continuamente. A escala horizontal requer limites globais, balanceador de borda, métricas e capacidade dimensionados. O contador de login no banco e os locks da fila funcionam entre instâncias.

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

## F1.1 · Integridade do domínio de pneus

A [ADR 003](adr/003-rodizio-atomico.md) descreve o protocolo transacional. Aplicar a migration 007 com o migrador usual antes de habilitar a API atualizada. O índice parcial de ocupação, as políticas FORCE RLS e as permissões de runtime continuam ativos. A FK da vida atual é diferida até o commit para permitir cadastrar o pneu e a primeira vida na mesma transação. As FKs de eventos referenciam empresa, pneu e vida. As constraints novas usam `NOT VALID` para proteger escritas sem impor uma correção em massa. Medir tempo de lock e validar o legado em ambiente autorizado antes de `VALIDATE CONSTRAINT`.

### Integração HTTP

Usar a sessão da transportadora e `X-Syswork-Request: 1`. Confirmar a membership com `X-Syswork-Member`. Partir de `GET /api/v1/frota/vehicles/{id}`. Em `POST /api/v1/frota/vehicles/{id}/tire-swaps`, trocar os UUIDs sintéticos pelos retornados no mapa e gerar um mutationId por intenção.

```json
{
  "mutationId": "d460cebb-86e7-4716-bf70-6845409597bc",
  "first":  { "id": "256fb815-0f11-486b-bbcc-43238cf6738d", "baseVersion": 2, "position": "1E" },
  "second": { "id": "ccd05a93-f24b-4094-8117-23bdaa2535a8", "baseVersion": 4, "position": "E1" },
  "odometerKm": 125000,
  "reason": "Rodízio programado"
}
```

HTTP 201 traz `first` em E1 na versão 3, `second` em 1E na versão 5 e `correlationId` da operação original. O cabeçalho de correlação do retry identifica a nova chamada. O recibo conserva a resposta original. Um identificador fora da empresa fica invisível sob RLS. Os erros previstos incluem 403 por perfil ou segmento, 404 por pneu ausente, 409 por versão/posição divergente ou mutationId reutilizado e 422 por dados ou estado inválidos. O contrato completo está em [OpenAPI](openapi.json).

`POST /api/v1/frota/tires/{id}/movements` preserva o rodízio para destino livre. Custo positivo de movimento cabe a conserto ou retorno de recapagem. A vida 9 é a última e impede novo envio. Em `POST /api/v1/frota/tires/{id}/inspections`, enviar `baseVersion` sempre que a coleta vier de um mapa previamente carregado. Clientes antigos podem omiti-la. A leitura corrente filtra pela vida atual e usa o limite da filial, com padrão de 50 décimos de mm.

### Quilometragem e verificações

Cada vida guarda custos em centavos e km encerrados. As consultas adicionam a distância aberta uma vez à vida atual e ao total da carcaça. O limite de 10 milhões de km vale por vida e para a leitura do hodômetro. Uma carcaça pode somar as vidas de 0 a 9. O CPK em milésimos de centavo por km usa arredondamento half-up sobre custo total × 1000 dividido pelos km. Sem distância, retorna nulo.

A consulta confere o último marco de montagem ou mudança de condição. Em caso de ausência, empate de marcos, leitura incoerente ou transição histórica incompleta, `km_incomplete` indica que a projeção do período foi suspensa. A lista, o mapa e o detalhe omitem o CPK nessa situação. O histórico fechado permanece registrado. O [runbook](runbooks/homologacao.md) descreve o diagnóstico e as evidências para reconciliação. O limite de listagem de 200 pneus e os históricos de 100 movimentos e 20 aferições no detalhe não limitam a consulta SQL de diagnóstico.
