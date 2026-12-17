# Evolução de frotas

## Bloco 04 · avaliação da inteligência operacional

Base 54cd9c6 da integração anterior, com verificação aprovada. Novas leituras por filial, relatórios, alertas pessoais, histórico de vidas elegíveis e compensação de lançamentos avulsos. [Critérios e segurança](adr/007-intelligence.md) · [Capturas e medições](images/bloco-04/README.md) · [Aceite](IMPLEMENTATION_STATUS.md). A direção visual da web foi aprovada. Aceite físico e marco de 80% em aberto.

## Bloco 03 · integração parcial

A branch integration/bloco-03 deriva de 306b1c1 na integração do Bloco 02. O mapa foi substituído por uma representação ortográfica paramétrica compartilhada com o app. A central recebeu saldos, compras e consumo de intervalos conciliados. Os fluxos de abastecimento, reservas e recebimento usam a migração 013. O refinamento posterior em 54cd9c6 habilitou a prévia da Vercel com banco de homologação Neon. O aceite Android dos dois blocos continua pendente. Os percentuais identificam etapas do roteiro.

Consulte a [ADR 006](adr/006-mapas-suprimentos.md), as [capturas e validações](images/bloco-03/README.md), a [matriz](IMPLEMENTATION_STATUS.md) e a [homologação local](runbooks/homologacao-bloco-03.md). Os endpoints efetivos estão no OpenAPI. As rotas dos blocos de planejamento abaixo são propostas históricas.

## Bloco 02 · integração em homologação

A [PR 5](https://github.com/macielhgustavo/syswork/pull/5) parte de 2119950 da PR 4 em rascunho. A main foi preservada em c7ae579. A revisão do primeiro bloco confirmou a base, a central de pneus e a fila de coleta. A segunda integração conecta escala, inspeção, ocorrência, execução e custo de manutenção. Consulte a [ADR 005](adr/005-operacoes.md), a [matriz](IMPLEMENTATION_STATUS.md) e o [roteiro local](runbooks/homologacao-bloco-02.md).

Os contratos implementados de motoristas, checklists e manutenção substituem as propostas originais abaixo. A aprovação da inspeção é do gestor. O financeiro consulta lançamentos internos. Não há aprovação financeira de ordens nem emissão dos eventos propostos. O aceite de campo está aberto.

## Bloco 01 · histórico

Em 16/12/2026 a main estava em c7ae579. As branches feat/ui-crystal-blue (4aafeaf) e feat/mobile-nativo (2fdca08) tinham o mesmo ancestral e PRs abertos. Os últimos workflows consultados das duas estavam verdes. A integração preserva os dois históricos. Não combinar separadamente os PRs de origem sem revisar a sobreposição. O PRD original descreve oficina, que mantém sua navegação, ordens, documentos e sincronização. A frota tem veículos, mapa, estoque de pneus, aferições, rodízio, vida, aprovação de custos, conflitos e equipe. A planilha de demonstração não comprova integração comercial.

O painel anterior abria em Veículos. O resumo nativo contava uma página e confundia falha de consulta com zero conflitos. A fila regravava uma cópia anterior ao POST, inclusive após inclusões concorrentes, e interpretava uma falha de leitura como fila vazia. O boot exigia rede. A [ADR 004](adr/004-central-e-coleta.md) registra as decisões e os riscos restantes.

## Propostas registradas no bloco 01

Os nomes de contratos e permissões abaixo são propostas. Nenhuma rota ou permissão desta tabela está publicada. Usar tenant e filial derivados da sessão, RLS, UUID, mutationId, baseVersion, recibo, auditoria e evento transacional para comandos. Quantias em centavos e datas UTC com apresentação no fuso da filial. Eventos versionados e consumidores idempotentes. Exercitar negação cruzada entre filiais em todas as entregas.

| Módulo e dependências | Entidades e contrato proposto | Acesso e risco | Aceite mínimo |
|---|---|---|---|
| Manutenção preventiva e corretiva sobre veículo e hodômetro | Plano, intervalo, ocorrência, ordem interna, parada. POST /maintenance/orders e evento maintenance.closed.v1 | Gestor planeja, técnico atribuído executa, financeiro aprova. Risco de duplicar ordem por km e data | Dois disparos simultâneos geram uma ordem por ciclo. Corretiva registra indisponibilidade e encerramento com histórico |
| Checklist sobre vínculo e ordem interna | Modelo versionado, execução, resposta, evidência, não conformidade. POST /checks e check.failed.v1 | Motorista atribuído preenche, supervisor revisa. Risco de alterar modelo durante coleta | Replay offline preserva versão e cria uma única ocorrência crítica com evidência privada |
| Abastecimento sobre motorista, veículo e medições | Tanque, abastecimento, comprovante, correção. POST /fuel-entries com mililitros e centavos | Motorista registra, financeiro concilia. Risco de consumo falso por abastecimento parcial | Detectar hodômetro regressivo, deduplicar recibo e calcular km/l apenas entre referências válidas |
| Estoque e compras sobre filial, fornecedor e manutenção | Item, depósito, pedido, recebimento, lançamento. POST /stock/movements | Almoxarife movimenta, comprador solicita, aprovador distinto autoriza. Risco de saldo negativo | Duas saídas concorrentes respeitam saldo. Recebimento parcial e estorno conciliam com o livro de movimentos |
| Motoristas sobre identidade, equipe e veículo | Condutor, habilitação, vínculo temporal, escala. POST /driver-assignments | Gestor vincula, condutor vê a própria escala. Risco de exposição de documentos | Bloquear sobreposição incompatível, mascarar documentos e auditar acesso e desvinculação |
| Notificações sobre outbox e preferências | Regra, destinatário, entrega, leitura. GET /notifications por cursor e POST /notifications/{id}/read | Apenas destinatário ativo. Risco de disparo repetido e vazamento em push | Reprocessar evento sem duplicar entrega, respeitar preferência e revogar acesso ao sair da filial |
| Analytics e benchmarking sobre custos, rodagem e consentimento | Período de montagem, fato diário, coorte, consentimento versionado. GET /analytics/cpk com período e cobertura | Gestor e financeiro autorizados. Risco de reidentificação ou atribuição à placa errada | Reconciliar com razão de custos e km, recalcular decisões tardias e suprimir grupos pequenos ou sem consentimento |
| Administração SaaS sobre organizações e auditoria | Plano, assinatura, limite, uso, recibo de webhook. POST /billing/events com assinatura verificada | Administrador comercial segregado da operação. Risco de cobrança duplicada ou bloqueio indevido | Eventos repetidos e fora de ordem convergem, suporte temporário auditado e exportação preservada na suspensão |

Prioridade histórica do primeiro bloco — associar motoristas aos veículos, definir ordem interna e ligar um checklist versionado à manutenção corretiva. Reaproveitar o livro de custos após validar rateio e fechar o contrato de períodos. Evitar expansão simultânea para os oito módulos.
