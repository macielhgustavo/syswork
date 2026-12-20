# P1 web · consolidação local de 20/12/2026

Base `feat/retencao-lgpd` (`788ef81`, PR 17) e alterações web e de servidor selecionadas de `integration/overdrive` (`ef8be8b`, PR 16). As branches divergiram em `f8fb43b`. Esta composição local não é o SHA dos workflows 148 e 150. Nenhum dos dois resultados substitui CI da composição.

| Frente | Evidência técnica | Condição de aceite restante |
|---|---|---|
| Hodômetro e compensação | Migration 027 e [ADR 012](../adr/012-correcao-web.md) | Aprovar fechamento e reconciliação histórica com financeiro |
| Identidade | 028 restringe material de login do console, emissão e revogação; 029 restringe hashes de contas e emissão/consumo de chaves. Login, convites, recuperação e console exigem a API compatível | O runtime ainda executa funções de identificação pontual e manipula sessões de clientes. Separar conexões e papéis operacionais e validar com revisão independente |
| LGPD | Minuta v1, bloqueios, simulação e evidências. Falha SQL retornada pelo motor causa erro no worker/cron. Prazo de consulta de 20 s; cancelamento externo pode reverter a evidência | Revisão jurídica, responsáveis e política aprovada; provar alarmes, retenção de logs externos e reaplicação de restrições após restore |
| Continuidade | [Backup cifrado e ensaio](../runbooks/backup-restore.md) | Destino externo aprovado, agendamento, PITR, restauração no provedor, plantão, RPO/RTO medidos |
| Homologação web | Testes de navegador com API separada e adaptador local | Prévia HTTPS isolada e protegida, teste de origem, TLS, sessão, cron e restore remoto; aceite do operador e piloto assistido |

## Ordem de implantação em homologação

1. Obter autorização para uma prévia específica deste SHA e um PostgreSQL separado. Seguir [Overdrive](OVERDRIVE.md) substituindo a referência da prévia pela branch consolidada. Nunca reutilizar o banco da RC nem copiar dados de clientes.
2. Fazer backup e interromper processos antigos antes de migrar: versões anteriores consultam diretamente colunas revogadas nas migrations 028 e 029. Restaurar em isolamento para reversão; trocar só o binário não restaura os grants.
3. Usar somente dados sintéticos, verificar `/api/v1/health`, login e isolamento, simulação de retenção, correções, exportações e alertas. Registrar SHA, data, operador, duração e resultado sem dados pessoais ou segredos. Interromper diante de inconsistência.
4. Reunir responsáveis por operação, segurança, privacidade e financeiro. Registrar aceite ou bloqueios por frente. O piloto de 60 dias com até 50 veículos depende desses aceites e autorização expressa. Não publicar, promover nem aprovar retenção automaticamente.

## Roteiro rápido na demo

1. Na Rota Azul, abra **Veículos**, selecione uma placa, confira o km e registre uma leitura manual compatível. Aguarde a confirmação em Sincronização.
2. Com o administrador, abra **Custos → Correções de hodômetro e custos**, escolha a marca, informe o valor final e o motivo, simule e envie.
3. Com o gestor em uma sessão separada, confira a mesma proposta e decida com justificativa. Uma marca intermediária mantém o hodômetro atual; a última altera a rodagem em aberto.
4. Para custos, o gestor propõe uma correção em reais para um lançamento aprovado da vida aberta. O financeiro decide em outra sessão. Na ausência de outro conferente habilitado, o sistema bloqueia o envio. Compare o CPK da prévia com a ficha após a aprovação.
