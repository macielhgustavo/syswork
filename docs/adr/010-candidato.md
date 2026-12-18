# ADR 010 • Evidência operacional por nível de completude

Decisão adotada na integração 5.4. As vidas têm numeração inicial zero e chave por carcaça e vida. Um cadastro iniciado em vida avançada pode ter distância local perfeitamente documentada, sem demonstrar o passado da carcaça.

1. Verificar contagem e maior vida contra a vida atual. Marcar a carcaça parcial enquanto faltar um período. Não somar ao denominador operacional completo. Preservar distância conhecida, histórico original e índice da vida documentada quando houver marco válido. Separar a incerteza do período corrente. Não inserir vidas artificiais nem recalcular lançamentos históricos.
2. Manter a fórmula operacional da ADR 004 e a elegibilidade estrita da ADR 007. Na ficha e mapa, identificar ausência de custo aprovado. Na central a rodagem válida com custo ainda pendente pode reduzir o índice. Usar a coorte reconciliada em decisões de compra, nunca a central isoladamente.
3. No cliente móvel, fragmentos sem ponteiro de publicação não comprovam a última gravação. Preservar dados e exigir recuperação explícita em vez de iniciar uma fila vazia. Exigir recibo válido. A alternativa de escolher a cópia maior pode ressuscitar operações anteriores, inclusive de outra versão.
4. No limite Next/Nest, erros pré-inicialização retornam 503, sem cache e com ID compartilhado pelo log. Manter causas em campos fechados no servidor. Não divulgar nomes ou conteúdo das variáveis no HTTP.

Sem mudança de schema. Para reversão, preservar filas e recibos e suspender escritas do cliente afetado. Não reinstalar o app. As regressões estão em frota-api.test.ts, mobile.test.ts, supplies.spec.ts e test-env.mjs. A decisão não institui ajuste retroativo de hodômetro nem compensação de custos de pneus.
