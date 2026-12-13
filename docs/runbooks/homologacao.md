# Homologação antes do piloto

| Dependência | Ensaio e evidência esperada | Responsável a indicar |
|---|---|---|
| Documento de OS autorizado, catálogo e política | Confirmar placa, km, campos obrigatórios, preços, descontos, arredondamento, revisão, responsável e comprovante com exemplos anonimizados | Gestor da oficina |
| Conta/planilha Excel de homologação | Identificar local ou nuvem. Se nuvem, obter consentimento e escopos mínimos, testar mapeamento e escrita por ID, duplicação, timeout ambíguo, indisponibilidade e recuperação. Preservar células manuais | Dono do workbook e responsável de TI |
| Aparelhos e conectividade | Registrar modelo, OS, navegador e versão. Fazer login online, carregar catálogo, criar OS, fotografar, desligar rede durante envio, fechar e reabrir app, reiniciar dispositivo, reautenticar e conciliar IDs, centavos e quantidade de fotos | Operador e gestor |
| Compartilhamento e perda de aparelho | Verificar exigência de bloqueio de tela, criptografia do dispositivo, janela offline, troca de usuário, revogação, pressão de quota e descarte do armazenamento pelo navegador | Responsável de segurança |
| Acessibilidade | Executar rota com teclado, leitor de tela, ampliação e tema escuro. Medir contraste e alvos de toque nos dispositivos usados | Usuários do piloto |
| Backup em staging | Testar cópia criptografada fora do host, restauração e RPO/RTO sob volume representativo. Confrontar saldos, documentos, filas, fotos e permissões | Operações |
| Aceite e métricas | Definir amostra e baseline, medir tempo de registro e retrabalho, operar em paralelo com processo atual pelo período acordado, reconciliar diariamente e registrar aceite ou rollback | Dono do processo |

O checklist registra o que precisa ser demonstrado antes da expansão. O PRD propõe R2 após o gate do MVP. As entregas de formas/workflows dinâmicos, orçamento/portal, agenda, estoque, SLA, automações, contratos e modelos setoriais permanecem no backlog até as dependências descritas na matriz.

## Piloto F1.1 · transportadora

**Antes do ensaio.** Usar base isolada com dados sintéticos, sete migrations, role restrita e duas empresas. Conferir no [Actions da branch](https://github.com/macielhgustavo/syswork/actions/workflows/ci.yml?query=branch%3Afeat%2Ffase1-consolidacao) a execução verde do SHA avaliado. Registrar revisão, unidade, responsáveis, data, dispositivo e cliente de API. Preparar backup protegido e concluir [restore](backup-restore.md). O teste de falha induzida pertence exclusivamente ao banco efêmero de `npm test`.

| Ensaio | Procedimento e aceite |
|---|---|
| Mapa | Gestor e borracheiro comparam placa, números de fogo, vida, posição, versões e leitura com a ficha independente. Financeiro só consulta. Empresa B não enxerga o par da A |
| Troca | Ensaiar rodagem ↔ rodagem, E1 ↔ E2 e rodagem ↔ E1. Conferir duas posições exclusivas, versões +1, dois históricos, uma correlação comum e no máximo uma leitura nova. Conferir também destino livre |
| Medição | Iniciar a 10.000 km com A em rodagem e B em reserva. Trocar a 15.000 e conferir a 23.000. Com vidas novas, A soma 5.000 km e B soma 8.000 km. Retirar sem deslocamento, comparar custos e CPK por vida e carcaça |
| Conflito | Reenviar com a mesma conta, unidade, identificador e corpo. Conferir o recibo e ausência de duplicação. Com nova intenção e versão antiga, esperar 409. Conferir o mapa e o estado físico antes de lançar novamente |
| Aferição e recapagem | Aferir os três pontos, registrar a pressão e conferir os limites da filial. Retirar, enviar e retornar da recapagem. Confirmar uma nova vida sem herdar a aferição e conferir que o histórico anterior permanece disponível |
| Interrupção | Preservar o identificador e a correlação em perda de resposta. Suspender novos lançamentos do par se mapa físico e digital divergirem. Conciliar recibo, movimentos, auditoria e leitura antes de retomar. Não compensar com nova troca automática |

**Diagnóstico do legado.** Executar [diagnostico-pneus.sql](../../scripts/diagnostico-pneus.sql) com a role restrita em cópia isolada autorizada, em transação de leitura com escopo da empresa e filial definidos por `setScope`. Pegar a conexão já autenticada, executar `BEGIN READ ONLY`, definir o escopo local, executar a consulta e finalizar com `ROLLBACK`. Em psql, com os UUIDs autorizados nas variáveis `tenant` e `branch`, usar o roteiro abaixo na raiz do repositório.

```sql
BEGIN READ ONLY;
SELECT set_config('app.tenant', :'tenant', true), set_config('app.branch', :'branch', true);
\i scripts/diagnostico-pneus.sql
ROLLBACK;
```

Confirmar a empresa com uma consulta de controle antes de interpretar uma lista vazia. O relatório produz indícios por pneu, vida e evento. Uma carcaça pode ter mais de um indício. Priorizar divergências e insuficiências antes de considerar uma recuperação.

| Classe | Providência do gestor |
|---|---|
| `recuperavel` | Conferir marcos únicos, posições e leituras documentadas no mesmo veículo. Preparar uma proposta com cálculo reproduzível e comparar km e CPK antes e depois |
| `divergente` | Separar inconsistências de vínculo, vidas, leitura, custo, aferição ou total. Cruzar com auditoria, movimentos, documentos e responsável pela intervenção. Suspender uso do indicador afetado |
| `insuficiente` | Preservar lacunas, empates de horário e leituras ausentes. Buscar evidência independente. Não atribuir km por média, por UUID ou pela leitura atual |

Arquivar a evidência de forma restrita com SHA da consulta, empresa, filial, UUIDs, valores originais, proposta, motivo e aprovadores. Submeter qualquer correção a autorização própria, ensaio em cópia, trilha auditável e plano de retorno. Este diagnóstico não escreve no banco. O aceite em campo depende da reconciliação e da assinatura do gestor da frota e do responsável operacional. A aprovação automatizada sozinha não libera produção.
