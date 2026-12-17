# ADR 007 • Intelligence e reconciliação da frota

Em avaliação web na integração do Bloco 4, baseada em 54cd9c6. Aplicar as migrações 014 e 015 em ordem. A 015 substitui a primeira definição de bi_fuel para exigir conciliação e km estritamente crescente, alinhando a consulta aos ciclos da central. O papel de execução continua sujeito a RLS. As views usam security_invoker.

## Contrato e limites de leitura

GET /api/v1/frota/intelligence recebe report, from e to (datas ISO inclusivas no fuso da unidade), group, unit, vehicle, category e page a partir de zero. Intervalo máximo entre datas de 366 dias. Mesmos critérios em /pdf e /xlsx, recalculados na exportação, com auditoria. O PDF admite 1.500 linhas, a planilha 10 mil e ambos até 4 MB. Célula vazia ou traço indica falta de base. O gráfico usa os 25 registros visíveis e não representa totais globais.

O servidor deriva organização e ator da sessão. Só gestor, administrador e financeiro de transportadora podem consultar. A análise de inspeções exige perfil de gestão na filial. A comparação de filiais usa até 20 vínculos ativos autorizados da mesma empresa. Cada leitura muda o escopo transacional e restaura a filial original antes da auditoria. A consulta por unidade não troca a sessão. Filiais sem frota ativa não entram no agrupamento. A tela não persiste relatórios financeiros no cache offline.

## Catálogo dos indicadores

| Visão | Fonte e período | Cálculo e cobertura |
|---|---|---|
| Executivo | vehicles, maintenance_orders, odometer_readings, fuel_logs | Disponibilidade atual corresponde a ativos sem OS crítica aberta nem OS em intervenção dividido pelos ativos. Agrupa por placa, marca/modelo do veículo, configuração ou filial. Distância positiva entre leituras oficiais do período. Contagens de ativos, veículos medidos, veículos com custo e ciclos completos acompanham o resultado. |
| Custo direto por km | OS concluídas e combustível conciliado entre as marcas inicial e final de hodômetro | Soma das despesas diretas dividida pelos km dos veículos com despesa e distância. Ranking crescente. Não extrapola despesas ausentes. Não representa custo total de propriedade. Corretivas abertas entre leituras por 10 mil km usam toda a distância medida. |
| Financeiro | Mês local da conclusão da OS e da observação do abastecimento conciliado | Soma em reais de despesas diretas. Peças entram uma vez pela OS. Sem recebimentos de estoque, pneus, depreciação ou folha. Um mês vazio não equivale a custo zero. |
| Abastecimento | bi_fuel, por data dos dois cheios | Do cheio anterior exclusivo ao cheio final inclusivo, somam-se parciais e fechamento. Diferença do hodômetro / litros e reais / km. Pendente, rejeitado, apenas aprovado, empate temporal ou regressão quebram a cadeia. Km/l agregado ponderado pelos litros. Desvio contra até cinco ciclos anteriores da placa, mínimo três, inclusive anteriores ao filtro. Não controla rota, carga ou condutor. |
| Fornecedores | fuel_logs conciliados por nome normalizado | Valor total / litros. Comparação de preço declarado, sem nota de qualidade ou correspondência por CNPJ. |
| Manutenção | maintenance_orders abertas dentro da janela | Com plano é preventiva, demais são corretivas. Total, concluídas, atrasadas hoje, custo de concluídas e média em horas entre entrada e conclusão com marcas válidas. Não confundir com o financeiro por conclusão. |
| Não conformidades | fleet_checks enviados por data observada e veículo da escala | Inspeções com severidade diferente de ok / enviadas, críticas e sem revisão. Inspeções ausentes geram alertas separados. |
| Estoque e compras | stock_entries, purchases, materiais e depósitos | Saldo disponível atual = soma de qty menos held. Mínimo por depósito. Pedidos aprovados emitidos na janela, quantidade já recebida e valor contratado. Compras não se somam ao custo de manutenção. |
| Pneus e CPK | bi_lives por encerramento | Encerradas, elegíveis, km e custo de vidas elegíveis, médias por vida e reais / km agregados. Dimensões de marca, modelo, medida, número de vida, nova ou recapada, carcaça, recapadora identificada e mês de encerramento. Ordem crescente de CPK, grupos sem base ao fim. Não estima vida futura nem classifica recapadoras sem evidência. |
| Posições | tire_inspections por tempo observado, com data de registro como alternativa | Sulco mínimo e amplitude transversal em mm. Diferença do mínimo anterior e perda líquida em psi por dia em leituras da mesma vida, posição e placa sem movimento registrado entre elas. Pressão exige pelo menos 24 h. Valores negativos podem refletir calibração. Sem inferir vazamento. |
| Rateio | bi_segments e bi_allocation por encerramento da vida | Ver reconciliação abaixo. Não somar km de pneus como km do veículo. |

## Reconciliação

Uma vida precisa estar fechada, com compra ou retorno de recapagem de valor positivo aprovado, custos positivos documentados e decididos, saldo legado zero e distância positiva verificada. Uma decisão tardia recalcula a coorte original. O resultado é histórico revisado, não um fechamento contábil congelado na data. A série não mistura vidas abertas com encerradas. O CPK operacional existente continua sendo uma leitura parcial dos custos aprovados. O mapa destaca o histórico reconciliado separadamente.

Montagens, retiradas e passagens de ou para estepe delimitam segmentos. Rodízio entre posições em solo pode não ter marca de distância. Validar veículo, ordem, hodômetros, km_run e soma por vida. Não usar a placa atual. O quociente inteiro de centavos vezes km do segmento dividido pelos km totais é complementado pelos maiores restos com desempate por UUID. O teste BI-CENT distribui R$ 100,01 entre duas placas de 1.000 km cada, sem diferença de centavos. O período do rateio pertence à coorte de encerramento. Não misturar essa apropriação com desembolsos mensais.

POST /frota/supplies/reversals recebe mutationId, entry e reason. Gestão pode compensar uma entrada ou saída avulsa integral, com trava do material, saldo livre suficiente, vínculo único, recibo e auditoria. A movimentação de compensação conserva o custo unitário. Estornos de recebimentos, itens vinculados à OS, abastecimento conciliado e decisões imutáveis de pneus continuam bloqueados. Exigem protocolo próprio para devolver quantidade ao pedido, reabrir ordens ou reemitir decisões com aprovação e trilha financeira. Não simular estorno removendo a linha original.

## Regras pessoais

GET e POST /frota/signals. A abertura online da central de operações ou de alertas e o comando Reavaliar executam as regras do gestor ou administrador atual. Sem tarefas externas, push ou ações financeiras automáticas. A preferência vale por destinatário e filial. Limites iniciais de 1,6 mm para sulco, diferença transversal de 2 mm, antecedência de sete dias e queda de 20% de km/l. Pressão mínima desligada até configuração explícita. São critérios de triagem. A pressão única só é adequada para frota com referência comum.

A avaliação confere também ordens e planos, escalas sem inspeção da série aplicável, CNH, mínimo disponível, custos enviados sem decisão, conflitos de leitura e compras aguardando outro aprovador. Prioridade 1 urgente, 2 atenção, 3 revisão. Execuções e regras vão para auditoria. Uma trava transacional serializa o vínculo. Índice único parcial mantém um episódio aberto por recurso e categoria. Reexecução sem mudança preserva leitura. Alteração de título, prioridade ou rota pede nova leitura. Condição ausente ou silenciada arquiva o episódio. A próxima recorrência gera nova linha. O histórico não é um registro de cada mudança intermediária entre avaliações. Links abrem o detalhe quando suportado ou a área responsável.

## Benchmarking externo proposto

Manter desligado. Antes de ativar, exigir adesão explícita versionada por empresa e finalidade, revogação, expiração e registro de processamento. Gerar apenas coortes pré-definidas por segmento, classe e janela fechada, sem placas, condutores, números de fogo ou fornecedor individual. Proposta inicial de pelo menos 10 empresas e 50 veículos por célula, contribuição máxima por empresa de 20%, supressão complementar de totais, bloqueio de diferenças entre janelas sobrepostas e revisão de risco de reidentificação. Validar em conjunto com os controladores antes de publicar qualquer percentil. Nenhum dado entre empresas foi compartilhado.

## Operação e reversão

Na homologação usar somente dados sintéticos. As prévias compartilham o banco de testes e possuem chaves próprias de assinatura. Não cadastrar a mesma CNH nas duas versões. Para retornar à interface anterior usar a prévia do Bloco 3 e manter as tabelas aditivas. A interface anterior não identifica pares de estorno embora o saldo contabilize as duas linhas. Preservar histórico e recibos. Restaurar backup em banco isolado antes de qualquer remoção. A rotina de restauração compara também bi_inbox, bi_rules e stock_reversals. Não foi implementada expiração automática de auditoria nem foi aprovado prazo para dados de motoristas.
