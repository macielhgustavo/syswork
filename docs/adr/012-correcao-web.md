# ADR 012 · Conferência de correções na web

Decisão experimental para `APP_MODE=demo`. Validação financeira e calendário de fechamento ainda pendentes. A API bloqueia novas propostas e decisões fora da demonstração. Uma base de demonstração não pode ser promovida com seus lançamentos.

Em **Custos → Correções de hodômetro e custos**, administrativo, gestor ou financeiro seleciona um registro, informa o valor final e o motivo e simula a alteração. A prévia compara distância e CPK por vida, sem somar rodagem de estepe. A proposta preserva a origem e o impacto apresentado. A conferência exige outra pessoa e justificativa. Gestor decide km; financeiro decide valores. Os eventos são separados, com RLS por empresa e filial, recibo por mutação, auditoria e uma aprovação por alvo. Não enfileirar decisões offline.

- **Km:** leituras manuais de veículo próprio ativo com ordem de observação compatível com a de gravação. Uma marca intermediária deve caber entre as vizinhas e respeitar as movimentações e abastecimentos. Ela altera `effective_readings`, sem deslocar os extremos dos segmentos nem o km atual. Corrigir a última leitura altera também o hodômetro do veículo e recalcula a rodagem em aberto. A leitura original permanece intacta. Movimentações e aferições vinculadas a segmentos históricos não são corrigidas por esse fluxo.
- **Custo:** somente movimento aprovado e documentado de vida aberta. O valor informado substitui o valor efetivo para a decisão vigente, sem alterar os centavos originais do movimento. Estornar a decisão retira o ajuste da projeção. Nova aprovação do movimento não herda o ajuste anterior. A projeção usa a data da decisão original; a conferência tem data própria.
- **Fechamento:** só o mês atual no fuso da filial é elegível na demonstração. Meses anteriores e vidas encerradas ficam bloqueados. O mês civil não constitui regra contábil aprovada. Reabertura, múltiplas compensações na mesma decisão, correção de segmentos encerrados e reprocessamento de relatórios já emitidos exigem definição financeira.
- **Concorrência:** simular, propor e aprovar recalculam os efeitos no servidor. Mudança de valor, alvo ou impacto invalida a prévia. Recusar a proposta desatualizada antes de reenviar. Repetir o mesmo UUID e corpo devolve o recibo.

## Ensaio de aceite da transportadora

Usar duas sessões de navegador com perfis distintos, dados sintéticos e a mesma filial. Registrar placa, número de fogo, versão, km e CPK de referência. Simular, recusar, reenviar e aprovar. Conferir a ficha, Central, custos e auditoria. Tentar o replay, outra filial, uma leitura superveniente e uma vida encerrada. Conciliar a planilha com o valor efetivo e registrar as diferenças antes de aprovar o calendário e o piloto.
