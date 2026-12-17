# ADR 005 · Viagem, inspeção e ordem interna

Decisão implementada na integração do bloco 02. O aceite em aparelho continua pendente. Complementa a [ADR 004](004-central-e-coleta.md).

## Fronteira e contratos

As ordens de oficina trabalham com cliente, preços comerciais, pagamentos, PDF e exportação. Reutilizamos autenticação, escopo transacional, recibos, auditoria e execução periódica. A manutenção da frota tem ciclo, parada e custos internos próprios. Criar uma OS de cliente para cada falha contaminaria faturamento e numeração. A ocorrência é a própria ordem com referência única à inspeção. Todas as falhas da mesma execução ficam na mesma ordem.

As migrações 011 e 012 separam a adição do papel PostgreSQL da criação das sete tabelas com RLS forçada e referências compostas. O servidor deriva empresa, filial, conta e papel do vínculo ativo. O [contrato compartilhado](../../packages/contracts/operations.ts) discrimina os comandos de POST /api/v1/frota/operations. Cada envio tem mutationId. O recibo é transacional e a reutilização com outro conteúdo resulta em conflito. GET no mesmo caminho retorna a visão permitida. GET /api/v1/frota/operations/photo/{id} exige sessão, aplica RLS e audita a leitura. A API reduz campos sensíveis além da restrição de linhas no banco.

| Perfil | Escopo |
|---|---|
| Admin e gestor de frota | Condutores, escalas, modelos, inspeções, parecer único, serviços, planos, ordens, custos e conclusão da filial |
| Motorista | Próprias viagens e ocorrências vinculadas, modelos da unidade, envio e consulta de inspeções próprias |
| Técnico de frota | Web, ordens atribuídas e etapas até revisão, sem custos nem fotos de inspeção |
| Financeiro | Leitura de ordens e lançamentos, sem cadastro de motorista nem fotos |
| Borracheiro e oficina | Sem acesso a esses contratos. As rotas anteriores permanecem separadas |

## Invariantes

- A CNH usa AES-256-GCM com IV aleatório e chaves derivadas de PHOTO_SIGNING_KEY por finalidade e filial. Um HMAC identifica duplicatas. Apenas o sufixo é retornado. Conservar a chave separada do dump. Planejar rotação com recifragem antes de trocar esse segredo. A validação é de formato e vigência. Não há consulta oficial de habilitação.
- O vínculo começa na atribuição e termina por ação explícita. Índices parciais impedem duas viagens abertas para o mesmo cadastro ou veículo na filial. O encerramento preserva motorista, conta e placa da viagem. Não há reserva futura nem cadastro global de pessoa entre filiais.
- Cada série de modelo tem fase fixa e versões imutáveis. A pré-viagem aparece durante o vínculo ativo. Para o retorno vale a última versão publicada até o encerramento. A coleta usa a versão identificada no aparelho. Uma resposta por série e vínculo. A lista de pendências mede as obrigações desses vínculos, sem inferir viagens fora do sistema. Uma rejeição é um parecer final e não elimina a ocorrência.
- As respostas são validadas contra o modelo no servidor. A maior severidade entre falhas e problema relatado determina a ordem. A API reprocessa uma foto por inspeção, limitada na interface a 1 MiB e no processamento a 16 MP. O banco armazena os bytes privados. Não há URL pública.
- Uma crítica impede nova atribuição desde a abertura. As demais bloqueiam a partir da entrada. A verificação usa o mesmo bloqueio por veículo que a abertura crítica por inspeção e a entrada em manutenção. Uma escala já iniciada permanece no histórico até encerramento do gestor. Finalizar uma ordem não anula os outros bloqueios.
- A ordem requer responsável, entrada, execução, relato na revisão e conclusão pela gestão. Versão concorrente é rejeitada. Cada linha de peça ou serviço soma quantidade inteira vezes preço em centavos. O valor representa lançamentos da ordem, inclusive aberta. Não há baixa de estoque, pagamento nem aprovação contábil.
- Worker, cron e avaliação manual usam a mesma consulta. Um plano vence pelo primeiro limite atingido. Proximidade significa até 500 km ou sete dias. O índice único por empresa, filial, plano e ciclo arbitra disparos. A conclusão recalcula ambos os limites a partir da data local e do hodômetro atual. O processo automático requer ao menos um gestor ou admin ativo na unidade.

## Offline e limites

O aplicativo mantém o protocolo de dois slots da ADR 004. Novas gravações de fila usam AES-GCM em fragmentos no AsyncStorage com chave no SecureStore. Na web, o IndexedDB guarda as respostas e a foto cifradas com chave não exportável vinculando a autenticação do conteúdo ao vínculo e UUID. O mesmo navegador ainda pode usar a chave. Isso não protege contra código hostil executado na origem. A cópia de consulta reduzida não é cifrada pela aplicação. O registro é persistido ao confirmar, sem salvamento automático do formulário incompleto. A sessão offline expira no máximo em quatro horas e depende de consulta prévia.

Antes de um piloto com dados pessoais, validar retenção, recuperação de chaves, armazenamento cheio, revogação offline, permissões de câmera e reinício real do aplicativo. Medir o volume da consulta agregada, hoje sem paginação de ordens e com os últimos 500 eventos de auditoria na visão administrativa. O log persistido não é truncado por essa consulta.

## CPK e atribuição de custos

A placa da ordem identifica diretamente o custo de manutenção. O CPK de pneus continua separado. Não é seguro atribuir toda a vida de uma carcaça ao veículo atual. Uma série histórica confiável requer reconstrução de períodos de montagem, leituras consistentes nas bordas, política de apropriação por vida e tratamento de custos aprovados tardiamente. Antes de publicar, reconciliar cada período com o razão aprovado e explicitar quilômetros sem cobertura. Nenhum rateio foi aplicado.
