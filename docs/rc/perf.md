# Ensaio de desempenho do bloco 5.4

## Reprodução

Em uma instância descartável de PostgreSQL com o seed recém-criado, sem conexões abertas em `syswork`, execute da raiz `node_modules/.bin/tsx scripts/rc-benchmark.ts`. Requer `APP_MODE=demo`, URL administrativa local em `127.0.0.1/syswork`, permissão de clonar o banco e o conjunto de demonstração com três veículos na filial Campinas da Rota Azul. Não use uma cópia de cliente. O processo cria um clone de nome aleatório, escreve nele e o remove ao terminar. Se o processo for interrompido por sinal fatal, confira o inventário de clones com o administrador.

## Desenho do ensaio

A cada escala permanecem os três veículos do seed e todos os lotes anteriores. Cada veículo adicional tem seis pneus de primeira vida, seis compras aprovadas por outro perfil, seis montagens, 24 aferições, 12 leituras de hodômetro, dez abastecimentos conciliados em uma escala, uma manutenção concluída com custo, uma entrada de estoque e um alerta resolvido. O condutor é uma referência sintética sem documento utilizável. O histórico cobre 23 dias. As tabelas são analisadas antes da medição. O carregamento em SQL mede volume e não cobre o tempo de cadastro pela API.

Cada rodada dispara duas consultas reais de `analyse` para frota por placa e duas transações SQL concorrentes de incremento do hodômetro do mesmo veículo e inserção da leitura. Ambas usam o papel `syswork_runtime` com RLS e escopo transacional de gestor. A escrita exercita a disputa por linha no PostgreSQL, sem passar pelas rotas HTTP. Cada leitura exige o total exato da frota e cada escala reconcilia os incrementos confirmados com o hodômetro e as leituras gravadas. Uma rodada inicial é revertida e descartada. As demais aguardam o término das quatro operações antes de iniciar outra rodada.

Tempos em milissegundos, medidos no cliente Node. Percentis por posto mais próximo, p95 a partir de 20 sucessos e p99 a partir de 100. A vazão inclui somente operações confirmadas, divididas pelo tempo total das rodadas. A duração de `SELECT FOR UPDATE` inclui consulta, RLS, espera e comunicação. O contador considera chamadas ao driver PostgreSQL, inclusive controle de transação, com comandos agrupados em uma chamada. O pico de memória é o maior RSS do cliente ao final de uma operação. Não inclui memória do servidor. Este ensaio não mede o navegador, rede móvel, infraestrutura remota, processamento do worker ou avaliação de alertas.

## Resultados locais

Node v24.24.0 e PostgreSQL 17.12 em Linux compartilhado. As amostras usam um único processo Node e quatro conexões concorrentes de carga. A mediana da leitura aumentou mais de dez vezes de 50 para 500 veículos. O número de chamadas por rodada ficou constante em 34. A consulta de frota processa o histórico, inclusive ciclos de abastecimento, antes de devolver 25 linhas. Para identificar a parcela de tempo de cada operação, o próximo diagnóstico é comparar planos com `EXPLAIN (ANALYZE, BUFFERS)` no mesmo clone sob o papel restrito. Evitar remover políticas de acesso ou reduzir a janela de histórico para atingir uma meta de tempo.

| Veículos | n por operação | Leitura p50 / p95 / p99 | Escrita p50 / p95 / p99 | Trava p50 / máx. | Op/s | Erros | RSS MiB | Chamadas ≥100 ms / total | Maior chamada ms |
|---:|---:|---|---|---|---:|---:|---:|---:|---:|
| 50 | 100 | 42,77 / 65,04 / 77,28 | 3,87 / 8,16 / 10,86 | 1,05 / 8,12 | 81,64 | 0% | 152,10 | 0 / 1.700 | 61,73 |
| 500 | 20 | 546,08 / 774,08 / — | 4,55 / 8,68 / — | 1,31 / 7,83 | 6,95 | 0% | 156,85 | 20 / 340 | 763,82 |
| 5.000 | 6 | 3.559,17 / — / — | 8,06 / — / — | 1,99 / 8,59 | 1,07 | 0% | 121,21 | 10 / 102 | 3.922,31 |

O lote de 50 veículos reconciliou as 100 escritas. As duas escalas seguintes reconciliaram 20 e 6. Com 5.000 veículos, uma leitura chegou a 4.020,73 ms. A amostra pequena não permite estimar a cauda da distribuição nessa escala. Prioridade P2 para expansão. Repetir na homologação com o percurso HTTP autenticado e medir a renderização antes de propor SLA. A ausência de erros neste ensaio é evidência local restrita às operações medidas.

<details>
<summary>Saída do ensaio local em JSON por linha</summary>

```jsonl
{"node":"v24.24.0","postgres":"17.12 (Debian 17.12-0+deb13u1)"}
{"size":50,"readMs":{"n":100,"p50":42.77,"p95":65.04,"p99":77.28,"max":77.33},"writeMs":{"n":100,"p50":3.87,"p95":8.16,"p99":10.86,"max":11.25},"lockQueryMs":{"n":100,"p50":1.05,"p95":3.68,"p99":8.05,"max":8.12},"errors":{},"errorPct":0,"opsSec":81.64,"elapsedMs":2449.87,"peakNodeMiB":152.1,"queries":1700,"slow100ms":0,"longestQueryMs":61.73}
{"size":500,"readMs":{"n":20,"p50":546.08,"p95":774.08,"p99":null,"max":776.46},"writeMs":{"n":20,"p50":4.55,"p95":8.68,"p99":null,"max":10.31},"lockQueryMs":{"n":20,"p50":1.31,"p95":4.74,"p99":null,"max":7.83},"errors":{},"errorPct":0,"opsSec":6.95,"elapsedMs":5756.37,"peakNodeMiB":156.85,"queries":340,"slow100ms":20,"longestQueryMs":763.82}
{"size":5000,"readMs":{"n":6,"p50":3559.17,"p95":null,"p99":null,"max":4020.73},"writeMs":{"n":6,"p50":8.06,"p95":null,"p99":null,"max":11.9},"lockQueryMs":{"n":6,"p50":1.99,"p95":null,"p99":null,"max":8.59},"errors":{},"errorPct":0,"opsSec":1.07,"elapsedMs":11220.37,"peakNodeMiB":121.21,"queries":102,"slow100ms":10,"longestQueryMs":3922.31}
```

</details>
