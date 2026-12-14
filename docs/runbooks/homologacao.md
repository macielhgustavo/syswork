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

## Piloto F1.2 · transportadora no navegador

Usar base isolada, dez migrações, duas empresas sintéticas e pelo menos duas filiais na primeira. Proteger o backup e concluir o [ensaio de restauração](backup-restore.md). Registrar revisão local, versão do navegador, aparelho, perfis, unidade, horários, falhas e responsáveis pelo aceite. Para uma futura publicação, conferir o [Actions da branch](https://github.com/macielhgustavo/syswork/actions/workflows/ci.yml?query=branch%3Afeat%2Ff1-2-piloto) do mesmo SHA após autorização. O CI da base anterior não cobre a entrega local.

1. **Acessos.** O administrador cria uma filial em **Equipe**, alterna pelo perfil e convida participantes na unidade correta. Verificar que a filial nova começa vazia. Com gestor e borracheiro, confirmar que só aparecem unidades autorizadas e que pneus, veículos, custos e pendências não atravessam a troca. Conferir isolamento da segunda empresa e revogação online. O motorista não acessa o mapa.
2. **Mapa.** Seguir o [guia](../GUIA_OPERADOR.md#transportadoras). Cadastrar veículo a 10.000 km e dois pneus novos de R$ 1.000. Aprovar as compras. Com o borracheiro, montar A em rodagem e B em E1. Trocar a 15.000 km, registrar 23.000 km, mover B para uma posição de rodagem livre e retirar. Conferir A com 5.000 km e B com 8.000 km, sem duplicidade de posições ou movimentos.
3. **Custos.** Registrar conserto de R$ 200 no pneu B. Conferir operação imediata e CPK de R$ 0,1250/km até a decisão. Com gestor e financeiro em sessões separadas, tentar aprovar o mesmo valor. Conferir uma única decisão, autor, justificativa e CPK de R$ 0,1500/km. Rejeitar outro lançamento e conferir estabilidade. Administrador consulta, sem decidir. Borracheiro não vê valores históricos.
4. **Conectividade.** Carregar mapa e detalhe online. Sem rede, registrar KM e aferição. Tentar movimentar, recarregar, fechar e reabrir no aparelho. Em outro dispositivo, alterar posição ou vida do pneu e avançar o hodômetro. Reconectar o primeiro, sincronizar duas vezes e verificar a fila. O gestor confere divergências, justifica a correção de KM ou o descarte, e pede nova aferição quando a versão mudou. Verificar um registro por intenção.
5. **Aceite.** Conferir evidência de custo, leitura física, perfis, autorização de filiais, tolerância de perda de conexão e guarda do aparelho. Registrar resultado por cenário e as assinaturas do gestor de frota, do financeiro e do responsável pela operação. Em divergência, preservar o aparelho e os dados, suspender os lançamentos afetados e conciliar antes de retomar.

### Regressão da F1.1

O roteiro abaixo detalha as conferências físicas e os testes técnicos complementares. A falha induzida pertence exclusivamente ao banco efêmero de `npm test`.

| Ensaio | Procedimento e aceite |
|---|---|
| Mapa | Gestor e borracheiro comparam placa, números de fogo, vida, posição, versões e leitura com a ficha independente. Financeiro consulta o mapa sem movimentar pneus. Empresa B não enxerga o par da A |
| Troca | Ensaiar rodagem ↔ rodagem, E1 ↔ E2 e rodagem ↔ E1. Conferir duas posições exclusivas, versões +1, dois históricos, uma correlação comum e no máximo uma leitura nova. Conferir também destino livre |
| Medição | Iniciar a 10.000 km com A em rodagem e B em reserva. Trocar a 15.000 e conferir a 23.000. Com vidas novas, A soma 5.000 km e B soma 8.000 km. Retirar sem deslocamento, comparar custos e CPK por vida e carcaça |
| Conflito | Reenviar com a mesma conta, unidade, identificador e corpo. Conferir o recibo e ausência de duplicação. Com nova intenção e versão antiga, esperar 409. Conferir o mapa e o estado físico antes de lançar novamente |
| Aferição e recapagem | Aferir os três pontos, registrar a pressão e conferir os limites da filial. Retirar, enviar e retornar da recapagem. Confirmar uma nova vida sem herdar a aferição e conferir que o histórico anterior permanece disponível |
| Interrupção | Preservar o identificador e a correlação em perda de resposta. Suspender novos lançamentos do par se mapa físico e digital divergirem. Conciliar recibo, movimentos, auditoria e leitura antes de retomar. Não compensar com nova troca automática |

### Diagnóstico do legado

Para saldos sem evidência, preservar valor, vida e movimento de origem. Confrontar documentos e auditoria com o financeiro. Não atribuir situação de aprovação ou rejeição pelo valor, cargo ou data. Manter o CPK afetado suspenso até reconciliação autorizada.

Executar [diagnostico-pneus.sql](../../scripts/diagnostico-pneus.sql) com a role restrita em cópia isolada autorizada, em transação de leitura com escopo da empresa, filial e pessoa com vínculo ativo de gestão. Pegar a conexão já autenticada, executar `BEGIN READ ONLY`, definir o escopo local, executar a consulta e finalizar com `ROLLBACK`. Em psql, com os UUIDs autorizados nas variáveis `tenant`, `branch` e `actor` (UUID da conta, diferente do UUID do vínculo), usar o roteiro abaixo na raiz do repositório.

```sql
BEGIN READ ONLY;
SELECT set_config('app.tenant', :'tenant', true), set_config('app.branch', :'branch', true),
       set_config('app.actor', :'actor', true);
SELECT fleet_branch(:'tenant'::uuid, :'branch'::uuid) AS escopo_autorizado;
\i scripts/diagnostico-pneus.sql
ROLLBACK;
```

Confirmar que `escopo_autorizado` retornou verdadeiro e conferir um pneu de controle antes de interpretar uma lista vazia. O relatório produz indícios por pneu, vida e evento. Uma carcaça pode ter mais de um indício. Priorizar divergências e insuficiências antes de considerar uma recuperação.

| Classe | Providência do gestor |
|---|---|
| `recuperavel` | Conferir marcos únicos, posições e leituras documentadas no mesmo veículo. Preparar uma proposta com cálculo reproduzível e comparar km e CPK antes e depois |
| `divergente` | Separar inconsistências de vínculo, vidas, leitura, custo, aferição ou total. Cruzar com auditoria, movimentos, documentos e responsável pela intervenção. Suspender uso do indicador afetado |
| `insuficiente` | Preservar lacunas, empates de horário e leituras ausentes. Buscar evidência independente. Não atribuir km por média, por UUID ou pela leitura atual |

Arquivar a evidência de forma restrita com SHA da consulta, empresa, filial, UUIDs, valores originais, proposta, motivo e aprovadores. Submeter qualquer correção a autorização própria, ensaio em cópia, trilha auditável e plano de retorno. Este diagnóstico não escreve no banco. O aceite em campo depende da reconciliação e da assinatura do gestor da frota e do responsável operacional. A aprovação automatizada sozinha não libera produção.
