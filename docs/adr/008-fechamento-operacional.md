# ADR 008 · Fechamento operacional do Bloco 4

Base f99a696. Requer 016_operations.sql e 017_reservations.sql, nessa ordem. O caminho de volta é reimplantar a aplicação anterior **somente antes** do primeiro uso dos novos papéis ou estornos. Depois disso, priorizar correção incremental. Para recuperar um backup, restaurar em banco separado e reconciliar os eventos posteriores antes de trocar a conexão. Nunca apagar o livro de compensações para reverter um deploy.

## Alertas e limites gratuitos

O worker contínuo verifica a fila a cada minuto. O lote autenticado em GET /api/cron/outbox também executa uma varredura com orçamento de 10 segundos para iniciar avaliações, mais até 6 segundos por instrução de avaliação. Os tempos são alvos, sujeitos à disponibilidade do banco e do agendador. A seleção de vínculos ativos independe de sessões. Para cada funcionário e filial, o mesmo bloqueio transacional serializa a avaliação sob demanda e automática. A segunda execução concorrente pula o vínculo ocupado. Um índice único mantém somente um episódio aberto por pessoa, categoria e recurso.

Sucesso agenda o próximo processamento para 15 minutos. Erros de avaliação revertem o trabalho parcial por savepoint e registram intelligence.failed, número da tentativa e intervalo de 1, 2, 4, 8, 16, 32 e depois 60 minutos. A central exibe falhas consecutivas, última execução automática e prazo para nova tentativa quando há registro de worker. Falhas de conexão exigem monitorar o log do processo. Não há garantias de entrega em tempo real ou alerta externo. O processamento observa o estado corrente e pode não captar condições transitórias entre varreduras.

A administração escolhe por categoria toda a gestão da filial, administradores, gestores ou um funcionário ativo desses perfis. A regra pessoal pode silenciar a entrega. O novo destino vale na próxima avaliação de cada destinatário. O histórico individual permanece preservado. Os demais perfis continuam bloqueados para evitar divulgar custos, CNH ou ocorrências a pessoas sem acesso ao módulo de origem.

O [cron Hobby](https://vercel.com/docs/cron-jobs/usage-and-pricing) permite frequência diária e a [Vercel direciona o cron para produção](https://vercel.com/docs/cron-jobs). A [cota gratuita do Neon](https://neon.com/pricing) inclui 100 CU-h por projeto por mês. Um processo consultando a cada minuto impediria a suspensão por inatividade. Não ativar esse processo permanentemente no projeto gratuito. A prévia usa avaliação sob demanda, sem promessa de execução contínua. O cron existente não foi alterado.

## Autorização e livro financeiro

- Comprador cadastra fornecedor, consulta materiais e solicita compra. Almoxarife recebe somente pedidos aprovados e reserva ou libera materiais de ordens abertas. A API omite preços do almoxarife. Os dois perfis ficam sem aprovação, estornos, abastecimentos, acesso a comprovantes e relatórios financeiros. O usuário PostgreSQL de runtime é interno ao servidor. O mascaramento de colunas é feito na API.
- Gestor, administrador ou financeiro aprovam compra de outro autor. Somente gestor ou administrador podem compensar. Cada estorno exige motivo de 5 a 300 caracteres, identificação do lançamento e chave de idempotência. A operação é integral por lançamento, inclusive para uma entrega parcial.
- Recebimento gera saída e reabre saldo do pedido. O bloqueio do pedido precede o do material. Saldo reservado não pode ser comprometido. A baixa de peça gera entrada física disponível e linha negativa na ordem, com referência ao original e versão incrementada. Uma reserva consumida não é recriada. A ordem concluída mantém o estado e o histórico. A reserva e o encerramento compartilham bloqueio por ordem.
- Combustível conciliado recebe contrapartida negativa de centavos e mililitros, sem substituir valores ou comprovante. O estado estornado interrompe a cadeia de consumo. O BI recalcula o período operacional original com valores líquidos. A contrapartida não entra novamente como despesa no mês do estorno. Não há fechamento contábil imutável de períodos.
- GET /api/v1/frota/supplies/entries exige item, depot e page (início em zero). A tela consulta 25 movimentos por vez ao abrir um saldo. A resposta principal traz apenas os 25 mais recentes. Abastecimentos e compras ainda carregam listas completas. Páginas por deslocamento podem mudar sob novas entradas simultâneas.

## Evidência de carga

Executar node --env-file=.env --import tsx scripts/benchmark-concurrent.ts em demonstração local isolada e sem conexões à origem. O script cria e remove apenas seu clone descartável. PostgreSQL 17 local x86-64, Node 24, quatro clientes simultâneos com papel restrito, uma rodada de aquecimento e cinco medidas de cada cliente. Tempo em ms da transação, incluindo escopo, consulta de Intelligence por placa e rollback. Primeira página de 25 grupos, sem HTTP ou navegador.

| Veículos | Leituras | p50 | p95 | Máximo |
|---:|---:|---:|---:|---:|
| 50 | 597 | 17 | 26 | 27 |
| 500 | 5.997 | 121 | 154 | 155 |
| 5.000 | 59.997 | 1.123 | 1.262 | 1.293 |

A listagem de placas e as agregações percorrem a frota filtrada antes do limite. Próximo ensaio deve incluir busca remota de placas e carga mista de escrita. A amostra não dimensiona a Vercel ou o Neon.

## Homologação e limites de aceite

scripts/demo-intelligence.sql exige syswork_homolog, organização Rota Azul de demonstração, Campinas e o condutor sintético Série 04 criado pela API com documento protegido. Em transação com search_path syswork e fuso America/Sao_Paulo, a placa DMO4A04 impede repetição. A série cobre leituras, três vidas encerradas, aferições, abastecimentos, ordens, checklist, compra e recebimento parcial. Valores são exclusivamente de demonstração. O benchmarking entre empresas permanece desativado. A busca no código não identificou gerador ou leitor de QR operacional na web. Não há QR a homologar nesta versão.

## Proposta de retenção sujeita à aprovação

| Classe | Prazo inicial proposto | Revisão ao vencer |
|---|---|---|
| Logs técnicos sem conteúdo de negócio | 30 dias | Agregar estatísticas e avaliar descarte |
| Alertas resolvidos e execuções sem incidente | 12 meses | Revisar necessidade de histórico pessoal |
| Evidências fotográficas | 24 meses após encerramento | Conferir contratos, sinistros e disputas |
| CNH e identificação | Vínculo ativo e revisão em 90 dias após saída | Minimizar campos pessoais salvo obrigação de guarda |
| Livros, decisões, auditoria financeira e comprovantes | 5 anos após encerramento do exercício, para revisão | Validar com jurídico e contabilidade antes de qualquer descarte |
| Cópias de recuperação | Janela alvo de 30 dias | Confirmar capacidade e custo antes de contratar |

Prazos propostos não constituem exigência legal. Suspender qualquer descarte sob disputa, investigação ou obrigação de preservação. Exigir aprovação do proprietário, inventário por empresa e filial, evidência de restauração e registro de decisão. Nenhum expurgo ou mudança de backup foi habilitado.
