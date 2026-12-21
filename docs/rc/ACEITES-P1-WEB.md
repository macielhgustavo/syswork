# Aceites P1 web · pendentes

Referência técnica: `feat/p1-web-operacao`, migrations 001–032. [Evidências locais](../VERIFICACAO.md). O parecer deve identificar a versão efetivamente examinada. Guardar assinaturas e documentos em repositório restrito; registrar aqui apenas referências sem dados pessoais.

| Decisão | Responsável pela decisão | Resultado | Data / versão / referência |
|---|---|---|---|
| F — fechamento e correções | Financeiro e contabilidade da transportadora | Regra escolhida para demonstração; aceite operacional pendente | [ADR 012](../adr/012-correcao-web.md) |
| J — retenção e privacidade | Jurídico e responsável pelo tratamento | Pendente | — |
| S — controles de segurança | Revisor independente da implementação | Pendente | — |

## F · Qual regra deve valer fora da demonstração?

1. Homologar a virada automática do mês no fuso da filial e definir tratamento de leituras offline recebidas após o fechamento.
2. Confirmar a preservação da origem e conferência por pessoa distinta: gestor para km, financeiro para valores. Definir substituto quando não houver conferente e se haverá mais de uma compensação por decisão. Hoje o envio sem conferente é bloqueado.
3. Para erro financeiro de mês fechado, validar o bloqueio do estorno e a compensação no mês aberto, sem reabrir o período nem recalcular segmentos encerrados.
4. Conciliar o valor original no mês da aprovação e a diferença no mês da conferência. Confirmar com o jurídico o marco de guarda de documentos, correções e histórico de CPK.

**Ensaio sintético:** conferir conserto de R$ 200 para R$ 240, diferença de R$ 40 e CPK de R$ 0,1500 para R$ 0,1550/km no cenário do navegador. Estornar a decisão: o custo volta à pendência e a compensação deixa de valer. Nova aprovação deve usar o valor original. Em km, conferir que marca intermediária não altera o hodômetro atual e que o mês anterior é recusado. Anexar conciliação e divergências.

## J · Que dados guardar, por qual motivo e até quando?

1. Identificar controlador, operador e eventuais suboperadores por finalidade, incluindo contatos comerciais e gestão da frota. Registrar bases legais, contratos, canais de atendimento aos titulares e responsáveis por incidentes.
2. Revisar as [15 classes da minuta v1](../adr/011-retencao-lgpd.md). Por classe registrar finalidade, fundamento, evento inicial, prazo em dias, exceções, dados residuais e ação autorizada. Avaliar se identificadores preservados permitem reidentificação.
3. Decidir sobre as evidências de correções, justificativas e aprovações. A revisão financeira atual conta cinco grupos por data do evento, não pelo encerramento do exercício. Não abrange as tabelas de correção. Fotos de abastecimento têm regra própria de limpeza: decidir quando preservar comprovantes antes de permitir essa ação.
4. Cobrir também cópias de segurança, logs externos, exportações e cópias offline. Definir bloqueios de guarda e como reaplicá-los após recuperação.

**Ensaio:** somente simular em base sintética. Comparar contagens por classe e bloqueios com a matriz revisada. Registrar versão e evidências. O parecer não ativa a política; a ativação no console exige autorização explícita separada.

## S · Que evidências o revisor independente deve entregar?

Designar profissional que não tenha implementado as mudanças. Fornecer o SHA, ambiente isolado, [arquitetura de identidade](../runbooks/operacao-web.md), [procedimento de recuperação](../runbooks/backup-restore.md) e resultados dos testes. Não compartilhar segredos ou dados reais no relatório.

- Confirmar por revisão de configuração e evidências os privilégios dos dois papéis, separação da administração, RLS por empresa e filial e revogação ao desativar vínculos.
- Avaliar os controles de sessão do portal e do console, gestão de segredos, proteção de anexos, auditoria, filas offline, backup e restauração. Registrar separadamente os controles que exigem ambiente HTTPS externo.
- Entregar parecer com escopo, limitações, evidência por controle, pendências, severidade, responsável e data de revalidação. Os testes locais da equipe não constituem parecer independente.

## Registro de cada decisão

Indicar F, J ou S; versão; responsável e função; data; decisão (aprovada, devolvida para ajuste ou bloqueada); escopo; condicionantes; evidência; prazo e responsável por correções. Uma condição em aberto não equivale a liberação. Reavaliar as decisões afetadas por mudanças de código, política ou ambiente.
