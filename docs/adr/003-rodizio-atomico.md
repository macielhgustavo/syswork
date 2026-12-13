# 003 · Rodízio atômico no mesmo veículo

Decisão aceita na F1.1 em 13/12/2026. Aplica-se à frota própria de transportadoras.

## Contrato

Uma troca identifica o veículo e os dois ocupantes observados. Cada um tem UUID, posição de origem e versão próprios. A API recebe um único comando em `POST /api/v1/frota/vehicles/{id}/tire-swaps`. Responde com os dois ocupantes nas posições finais, versões e correlação original. A permissão é `tire_move`. A empresa vem da sessão sob RLS. Pneus e frota própria têm escopo de empresa, enquanto recibos, política de sulco e auditoria usam a filial da sessão.

Preservamos o contrato de `POST /frota/tires/{id}/movements` para vaga livre, inclusive o conflito `OCUPADA`. Incluir o segundo pneu opcional nessa rota tornaria a intenção ambígua em mapas desatualizados e mudaria o formato da resposta. Ambos os comandos chamam a mesma função de rodízio e a mesma regra de períodos.

## Serialização e consistência

1. `scoped` abre a transação, revalida a sessão e fixa o escopo. `once` adquire o lock consultivo por membership e mutationId. Compara o digest da operação, veículo e corpo validado. Replay idêntico devolve o recibo até depois de novas movimentações. Reuso divergente gera 409.
2. A API bloqueia os pneus por UUID crescente com `ORDER BY id FOR UPDATE`, inclusive se a entrada vier invertida. Sob READ COMMITTED confere presença, versões, vidas e marcos de montagem. Uma nova consulta após a espera enxerga o retorno de recapagem confirmado. O pneu é o primeiro registro bloqueado em montagem, retirada, conserto, recapagem, descarte e aferição.
3. Para a troca, ambos devem estar montados no veículo pedido. Bloquear o veículo próprio ativo com `FOR UPDATE`, confirmar os códigos no mapa e confrontar as posições. A leitura manual começa no veículo e não adquire locks de pneus. A montagem verifica ocupação sob lock do veículo. Aferição montada segue a ordem pneu → veículo. A escrita da vida ocorre com o pneu já bloqueado. Os detalhes usam `FOR SHARE` no pneu e o mapa usa `FOR SHARE` no veículo para manter coerentes suas consultas sucessivas.
4. Calcular os dois períodos antes de alterar as vagas. Gravar no máximo uma leitura para o par. O índice parcial imediato `tires_slot` continua ativo. A segunda linha passa internamente a estoque, com vínculo, posição e marco nulos. Atualizar a primeira para o destino e recolocar a segunda na origem da primeira. Cada linha recebe exatamente um incremento de versão na posição final. A etapa interna não gera retirada, versão adicional nem encerramento de vida.
5. Registrar um movimento `rodizio` e uma auditoria por pneu. As duas auditorias compartilham correlação, mutationId e veículo. Cada uma identifica movimento, pneu parceiro, vida, origem, destino e versão final. Gravar o recibo na mesma transação. MVCC oculta as escritas até o commit. Uma exceção em qualquer etapa, inclusive no recibo ou na verificação de FK diferida, desfaz toda a transação.

A aferição é um evento da vida e mantém a versão de movimentação. O campo opcional `baseVersion` permite recusar uma coleta feita com mapa antigo. Sem ele, a referência é o estado encontrado sob bloqueio. O horário dos eventos de pneus usa o instante de escrita, pois a abertura da transação pode anteceder uma espera.

## Períodos e custos

Rodagem entre eixos e estepe entre vagas de reserva mantêm a referência, com `km_run` nulo. Ao cruzar a fronteira, usar a leitura explícita ou a última registrada no veículo bloqueado. Sem ambas, recusar. Fechar a rodagem pela diferença, fechar a reserva com zero e reiniciar os dois marcos na mesma leitura. Retirada exige leitura explícita. A soma de vidas usa somente custos e km conhecidos. Um período aberto sem referência confiável suprime a projeção e o CPK. A consulta de diagnóstico separa os indícios para revisão.

## Alternativas e limites

- Duas requisições independentes exporiam um resultado parcial. Um único UPDATE com CASE ainda colide com o índice único imediato. Um código de posição fictício violaria o mapa. Substituir o índice por uma constraint diferível mudaria a garantia de ocupação nas outras operações.
- A etapa interna é compatível com o schema atual. Um futuro trigger ou consumidor de mudanças por linha precisará distinguir essa etapa dos movimentos de negócio. Veículos muito disputados serializam escritas de hodômetro e ocupação. Medir latência com carga representativa antes de ampliar o piloto.
- O último hodômetro pode estar defasado em relação ao veículo físico. A seleção de uma leitura anterior não é uma medição nova. A homologação deve conferir placa, posição, vida e leitura no momento da intervenção. Movimentação entre veículos continua exigindo retirada e montagem.
- A migration 007 acrescenta verificações para novas escritas. Os registros anteriores exigem revisão separada antes de validar as constraints em toda a base. Não há reconciliação automática nem alteração das migrations aplicadas.
