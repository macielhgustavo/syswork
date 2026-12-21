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

A [ADR 003](adr/003-rodizio-atomico.md) descreve o protocolo transacional. A migration 007 introduziu a integridade da F1.1. O código da F1.2 requer também 008 a 010. O índice parcial de ocupação, as políticas FORCE RLS e as permissões de runtime continuam ativos. A FK da vida atual é diferida até o commit para permitir cadastrar o pneu e a primeira vida na mesma transação. As FKs de eventos referenciam empresa, pneu e vida. As constraints novas usam `NOT VALID` para proteger escritas sem impor uma correção em massa. Medir tempo de lock e validar o legado em ambiente autorizado antes de `VALIDATE CONSTRAINT`.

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

`GET /api/v1/frota/tires` aplica `q`, `status` e `risk` (`critico`, `atencao`, `ok`, `none`) antes de ordenar por `sort` (`fire_number`, `status`, `km`, `min_groove`) e `direction` (`asc` ou `desc`). `page` começa em 1, com 200 pneus por página. Para comparar com os indicadores da Central, use também `status=montado`.

`GET /api/v1/frota/tires/{id}` traz até 100 movimentos e 20 aferições recentes. Para consultar os anteriores, use `GET /api/v1/frota/tires/{id}/history` com `kind=movements` e `before=nextMovement` ou `kind=inspections` e `before=nextInspection`, passando o UUID retornado pela ficha. Continue com o valor de `next` até `null`. O cursor é exclusivo e vinculado ao pneu e ao tipo de evento. A consulta adicional requer conexão.

`POST /api/v1/frota/tires/{id}/movements` preserva o rodízio para destino livre. Custo positivo de movimento cabe a conserto ou retorno de recapagem. A vida 9 é a última e impede novo envio. Em `POST /api/v1/frota/tires/{id}/inspections`, enviar `baseVersion` sempre que a coleta vier de um mapa previamente carregado. Clientes antigos podem omiti-la. A leitura corrente filtra pela vida atual e usa o limite da filial, com padrão de 50 décimos de mm.

### Quilometragem e verificações

Cada vida guarda km encerrados. Na F1.2 a soma financeira em centavos considera apenas os movimentos aprovados da vida. As consultas adicionam a distância aberta uma vez à vida atual e ao total da carcaça. O limite de 10 milhões de km vale por vida e para a leitura do hodômetro. Uma carcaça pode somar as vidas de 0 a 9. O CPK em milésimos de centavo por km usa arredondamento half-up sobre custo total × 1000 dividido pelos km. Sem distância, retorna nulo.

A consulta confere o último marco de montagem ou mudança de condição. Em caso de ausência, empate de marcos, leitura incoerente ou transição histórica incompleta, `km_incomplete` indica que a projeção do período foi suspensa. A lista, o mapa e o detalhe omitem o CPK nessa situação. O histórico fechado permanece registrado. O [runbook](runbooks/homologacao.md) descreve o diagnóstico e as evidências para reconciliação. O limite de listagem de 200 pneus e os históricos de 100 movimentos e 20 aferições no detalhe não limitam a consulta SQL de diagnóstico.

## F1.2 · Transportadora

### Sessão e isolamento

A seleção de filial usa o UUID do vínculo. O servidor obtém empresa, filial, ator, papel e segmento pela sessão. Verifica a organização, filial, conta e vínculo ativos e bloqueia o vínculo com `FOR SHARE`. A troca exige o mesmo ator, rotaciona o cookie e rejeita o vínculo anterior. O cliente envia `X-Syswork-Member` para evitar gravar em outra unidade quando duas abas compartilham o cookie.

A 008 aplica `fleet_branch` com direitos do chamador. As políticas restritivas de leitura e escrita exigem `app.tenant`, `app.branch` e `app.actor` locais à transação, além do vínculo ativo com função de frota. A API estabelece o ator autenticado depois de `setScope`. Veículos próprios, pneus, vidas, movimentos, aferições e hodômetros respeitam a filial. Novas FKs compostas impedem vincular pneu ou evento a veículo de outra filial. As FKs `NOT VALID` protegem novas escritas e preservam os dados anteriores para conciliação. A role de runtime é exclusiva do servidor. Não fornecer conexão SQL aos usuários.

A autorização financeira em lista, mapa, detalhe e histórico é feita na API. O catálogo genérico preexistente da 006 continua compartilhado entre empresas. Inserir apenas especificações públicas de marca, modelo, medida e recapadora. O vínculo com os pneus, valores e histórico são operacionais e privados. A matrícula do motorista não habilita consultas de frota.

### Decisões financeiras

A 009 adiciona `submitted_at` sem preencher movimentos existentes. Um novo valor positivo de cadastro, conserto ou retorno de recapagem fica pendente até decisão, inclusive quando lançado pela gestão. `GET /api/v1/frota/costs` exige administrador, gestor de frota ou financeiro. Apenas os dois últimos usam `POST /api/v1/frota/costs/{id}/decision` com identificador de mutação, decisão e justificativa.

A transação reserva o recibo de idempotência e bloqueia a vida de destino. Em nova consulta verifica decisão anterior e limite por vida. `tire_cost_decisions` tem RLS forçada, escrita única por movimento e nenhum grant de atualização ou remoção para a aplicação. A decisão, autor, justificativa, auditoria e recibo são confirmados juntos. Repetir o mesmo comando devolve o recibo. Uma decisão concorrente com outro identificador recebe 409. A consulta de detalhe financeiro bloqueia primeiro o pneu e depois as vidas em ordem, com `FOR SHARE`, para manter carcaça, vidas e histórico coerentes.

A view `fleet_life_totals` usa `security_invoker` e soma apenas valores aprovados. O saldo anterior em `tire_lives.cost_cents` permanece intacto. Um saldo legado diferente de zero ou um movimento positivo sem data de submissão ativa `unverified`. A vida afetada e a carcaça ficam com CPK nulo. O saldo original continua visível como `legacy` para os perfis autorizados. Movimentos anteriores sem prova recebem `sem_evidencia` e não aceitam decisão pelo fluxo normal. Seguir o [diagnóstico do legado](runbooks/homologacao.md).

### Estorno e rateio por posição

A 021 acrescenta `tire_cost_reversals` append-only e a view `tire_cost_current`. A decisão original nunca é alterada ou removida: o estorno registra motivo, autor e horário, tem decisão única e RLS equivalente à regra de decisão própria da 019. O trigger `tire_cost_decision_single_active` impede duas decisões ativas no mesmo movimento; a 023 acrescenta um lock consultivo transacional por movimento na função do trigger para serializar inserções diretas concorrentes; a 024 restaura o índice `tire_cost_decisions(tenant,branch,movement)`, removido junto com a restrição única na 021, para manter indexadas as leituras de `tire_cost_current` e da trilha de custos. `POST /api/v1/frota/costs/{id}/reversal` exige `fleet_decide`, bloqueia a vida, recusa autoestorno quando há outro aprovador ativo (`403 AUTOAPROVACAO`), grava auditoria `custo.estorno` e devolve recibo idempotente. Estornar decisão aprovada ou rejeitada devolve o custo à pendência; totais, `bi_lives`, CPK, `bi_allocation` e o alerta pendente de `frota/signals` leem `tire_cost_current`. `GET /frota/costs` e o detalhe do pneu incluem a trilha em `reversals`, oculta para quem não consulta valores.

A 022 cria `bi_position_allocations`, base do relatório `attribution` (Rateio por posição). Para cada segmento confirmado de vida elegível, distribui o km e os centavos da alocação do veículo entre as posições ocupadas. Usa diferenças de hodômetro quando todas as marcas do rodízio em solo são válidas e não decrescentes; caso contrário, usa o tempo de permanência por posição, ou pesos iguais se todas as durações forem zero (ramo defensivo, inalcançável em segmento comprovado porque `first_at < at`). Maiores restos distribuem km e centavos com desempate pela ordem da posição, conservando os totais do segmento e da vida; a coluna Fonte indica `Hodômetro` ou `Tempo`. O período do relatório usa o encerramento da vida, como os demais rateios. A exportação e a tela seguem o contrato de Intelligence.

### Leituras e revisão

A 010 separa horário de coleta e gravação. O navegador envia `POST /api/v1/frota/readings` com `mutationId`, `target`, `observedAt`, tipo e valores. Aferição exige `baseVersion`. A transação verifica o destino na filial e usa um savepoint antes de aplicar a leitura. Conflitos de negócio desfazem a tentativa e gravam os dados originais, motivo, auditoria e recibo com estado `conflito`. Um destino fora do escopo retorna 404. A sincronização idempotente não duplica medições ou conflitos.

Em `GET /api/v1/frota/conflicts` o borracheiro consulta os próprios envios. Administrador e gestor veem a filial. Apenas o gestor resolve em `POST /api/v1/frota/conflicts/{id}/resolve`. A linha bloqueada só admite uma resolução, com autor, motivo e hora. Uma correção de KM repete as validações originais. Mudança de versão ou relógio mais de cinco minutos à frente do recebimento exige descarte justificado e nova coleta. A sequência operacional consta no [runbook de sincronização](runbooks/sync.md).

### Demonstração descartável

O seed versionado usa `DEMO_PASSWORD` gerada localmente. Criação de conta e convites continuam exigindo 12 caracteres. Uma identidade com hash de teste curto só autentica se a senha corresponder e todas as condições de `apps/api/src/local-demo.ts` forem satisfeitas. Exige modo demo, origem HTTP exata em 127.0.0.1 com porta, banco em 127.0.0.1 sem opções na URL e nome `sw_local_` com 32 dígitos hexadecimais idêntico a `SYSWORK_DISPOSABLE_DB`. Indicadores da Vercel bloqueiam a exceção. O supervisor restringe o servidor web a loopback nesse modo.

A configuração privada e o usuário de teste dessa base são locais e descartáveis. Não os copie para preview, backup de produção, túnel ou implantação remota. O fluxo de instalação do README permanece independente dessa demonstração.
