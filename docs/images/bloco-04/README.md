# Syswork Intelligence • Bloco 4

Capturas reais em Chromium, aplicação compilada, API local e PostgreSQL 17 com os dados sintéticos da seed. Viewports de 1440 e 390 px. As imagens mostram os filtros e o conteúdo disponíveis durante o teste, sem dados injetados no frontend.

| Fluxo | Desktop | Celular emulado |
|---|---|---|
| Executivo | ![Intelligence](intelligence-1440.png) | ![Intelligence móvel](intelligence-390.png) |
| Posições | ![Sulcos](sulcos-1440.png) | ![Sulcos móvel](sulcos-390.png) |
| Avisos | ![Alertas](alertas-1440.png) | ![Alertas móvel](alertas-390.png) |
| Preferências | ![Regras](regras-1440.png) | ![Regras móvel](regras-390.png) |
| Exportação | ![Relatórios](relatorios-1440.png) | ![Relatórios móvel](relatorios-390.png) |

## Desempenho local

Medianas em ms de seis chamadas sequenciais, incluindo a primeira, por agrupamento do executivo. [Amostras brutas](tempos.jsonl). Ambiente Linux x64, AMD EPYC 9V45 virtualizado com 9 CPUs visíveis ao Node 24.24.0 e PostgreSQL 17.12 local. Em banco local descartável com schema migrado e seed demo, executar `node --env-file=.env --import tsx scripts/benchmark-intelligence.ts`. O script usa a filial Rota Azul e role restrita para leitura, atualiza estatísticas e reverte a carga ao final.

| Veículos | Leituras | Placa | Modelo |
|---:|---:|---:|---:|
| 50 | 597 | 14,35 | 13,95 |
| 500 | 5.997 | 104,55 | 104,85 |
| 5.000 | 59.997 | 997,10 | 980,00 |

Uma execução anterior sem ANALYZE após a carga e sem materialização explícita das agregações de distância, custo e falhas levou de 24,4 a 25,2 s por placa na maior base. As duas mudanças foram medidas em conjunto. Monitorar estatísticas após grandes importações. O custo de RLS por linha, a agregação anterior à paginação e a lista completa de placas ainda precisam de avaliação sob concorrência.

Este ensaio mede o método analyse até montar o resultado da primeira página. Exclui rede, autenticação HTTP, navegador e exportação. Amplia veículos e leituras de hodômetro, não todos os históricos de pneus e combustível. Não constitui garantia de latência em produção.
