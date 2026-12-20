# Da solicitação ao encerramento de uma vida de pneu

**Escopo do ensaio.** Uma transportadora sintética, uma filial, três contas, um cavalo 6×2 e dois pneus durante a execução da suíte. A avaliação contratual é de 60 dias com teto de 50 veículos e preço indefinido. O teste não simula sessenta dias de utilização. A demonstração visual, o formulário e o console são percursos Playwright independentes. A integração por HTTP usa o contato lido pelo console como entrada para criar a organização. A associação é feita pelo operador, sem conversão automática de leads.

## Reprodução

Em um clone isolado, siga o [README](../../README.md) até gerar o cliente e preparar PostgreSQL. Instale `pdftotext` e execute `npm test`. [test-env.mjs](../../scripts/test-env.mjs) cria banco descartável e identidade interna temporária. O teste [Plataforma](../../tests/frota-api.test.ts) obtém o cookie de console com código de uso único. O subteste [RC](../../tests/jornada.ts) aproveita essa sessão. Todas as alterações da nova transportadora passam pela API. SQL administrativo serve para confrontar efeitos persistidos. Em outros cenários da suíte, alterações de relógio de expiração são induzidas diretamente nas tabelas de teste.

| Etapas | Caminho | Critério de aprovação |
| --- | --- | --- |
| 1–3 | [Site](../../tests/browser/site.spec.ts) | Seis geometrias, seleção por teclado, consentimento obrigatório. Uma falha 503 induzida no navegador preserva o e-mail. O reenvio usa a API. |
| 3–4 | Plataforma e [console](../../tests/browser/platform.spec.ts) | Cinco envios concorrentes resultam em um contato. Leitura interna auditada, acesso operacional recusado. |
| 5–10 | Controle e convites | Criação de plano, organização e filial. Ativação do responsável, do financeiro e do motorista por convites. Login independente dos três. |
| 11–13 | Primeiros passos | Um veículo ativo. Reenvio do mesmo lote de dois pneus deixa dois registros. Limite de atenção de 6 mm aplicado a uma leitura de 5,5 mm. |
| 14–17 | Montagem e rodízio | Entre 10.000 e 11.000 km, a posição muda de 1E para 1D. Duas chamadas de aferição com a mesma chave deixam uma leitura. |
| 18–19 | Custo da aquisição | Operação física liberada com custo pendente. Admin recebe 403 e não há decisão no banco. Financeiro aprova R$ 123,45. Repetição mantém uma decisão. |
| 20–21 | Operação e alertas | Motorista escalado informa 100 L por R$ 500. Após aprovação e conciliação, a leitura de 1,4 mm e a abertura de uma corretiva crítica geram avisos de sulco e manutenção, avaliados sob demanda. |
| 22–23 | Fim de vida e CPK | Após retirada e descarte, apenas uma vida encerrada. R$ 123,45 ÷ 1.000 km = R$ 0,12345/km. Texto do PDF contém o número de fogo e valor. Dados e escopo do XLSX conferem com a API. Motorista recebe 403 para ambos. |
| 24 | Suspensão e reativação | Três sessões recusadas, nenhuma restante no banco. Escrita recusada sem nova aferição. Após reativação, sessão anterior continua inválida. Novo login recupera o mesmo relatório. |

## Limites

Os resultados desta execução constam no relatório da RC. O ensaio de alertas usa avaliação explícita. Agendamento permanente, comportamento em aparelho físico, infraestrutura externa, contato comercial real e aceite pelo gestor permanecem fora deste cenário. A simulação de falha no formulário não diagnostica a configuração de uma prévia Vercel.
