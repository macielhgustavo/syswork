# 004 · Central por filial e coleta nativa

Proposta implementada em integration/bloco-01, 16/12/2026. Esta decisão complementa a ADR 002. Para a frota, vale o recorte por filial introduzido na migration 008 depois da ADR 003.

## Leitura operacional

GET /api/v1/frota/summary usa fleet_view, transação de sessão, RLS e o limiar da filial. O SQL de inventário usa a projeção de carcaças sem o limite de 200 da listagem. Uma instrução agrega as contagens, os cinco menores sulcos críticos montados, conflitos e decisões. A classificação considera o mínimo da última aferição da vida atual, em décimos de milímetro. Sem aferição é uma categoria separada. Ativo significa cadastro ativo. Não há inferência de disponibilidade para viagem.

A resposta omite finance sem fleet_cost_view e conflicts sem inspect. Gestor e admin veem os conflitos abertos da filial. O borracheiro vê os próprios. CPK é a razão entre soma de centavos aprovados e soma dos km das mesmas carcaças, multiplicada por 1000 e arredondada uma vez. Excluir km nulo, incompleto ou zero e legado sem evidência. Sem denominador, retornar null. Pneus com custo ainda pendente podem contribuir km com custo aprovado zero. Conferir pendências antes de usar o CPK em decisões. O total financeiro inclui aprovações sem rodagem e não é o numerador desse indicador. Comparativos usam a data de decisão, em duas janelas móveis contíguas de 30 dias.

Não atribuir a compra ao veículo atual. Criar uma projeção por período de montagem com regra de rateio aprovada, histórico de decisões, hodômetro e referência temporal antes de oferecer custo por placa, série de CPK ou ranking. Comparar filiais exige autorização explícita para cada vínculo. Medir o plano da consulta em volume representativo antes de definir uma projeção incremental.

## Escrita móvel

O SecureStore guarda vínculo, sessão quando exposta pelo sistema e perfil reduzido. Só uma falha de transporte em /me permite restaurar o perfil da mesma origem e vínculo dentro de quatro horas e do vencimento do servidor. Relógio anterior à validação bloqueia o perfil. Login e troca exigem rede. Revalidar ao reconectar. Uma revogação sem rede pode levar até o fim da janela para ser conhecida. Consultas já visitadas usam cache por sessão, papel, origem e vínculo. A central precisa de conexão. A troca remonta a navegação.

A fila no AsyncStorage mantém um escritor por vínculo no runtime JS. O próximo lote validado e sua cópia ocupam o slot inativo antes da troca do ponteiro. Uma réplica íntegra permite recuperação de JSON ilegível no slot ativo. Não recorrer automaticamente a versões anteriores, que podem ressuscitar descartes. Sem cópia válida, interromper a escrita. A exclusão manual fica bloqueada durante o envio. Cada confirmação remove o UUID confirmado da versão mais recente. Dados sem versão de aferição permanecem para revisão e nova coleta. O servidor decide replays e conflitos. Evitar um segundo processo de sincronização sem migrar a fila para transações nativas.

Limites da solução incluem falta de criptografia adicional para cache e fila, custo linear por gravação, ausência de verificação criptográfica de integridade, retenção de consultas antigas e dependência do cookie nativo. Validar retenção, limpeza, proteção das chaves, quota, morte do processo e mudança de relógio em aparelho gerenciado. Antes de downgrade, conferir e esvaziar as filas por vínculo. Versões anteriores só entendem o array legado. Nenhuma migration nova foi necessária.
