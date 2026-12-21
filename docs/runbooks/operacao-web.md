# Operação web · migrations 030 e 031

## Conexões

A API usa dois pools. `DATABASE_URL` é a conexão de negócio (`syswork_runtime`). Ela consulta o contexto de uma sessão pontual, sem acesso direto à tabela de sessões. `IDENTITY_DATABASE_URL` usa `syswork_identity` para autenticação, convites, recuperação, rotação e encerramento. Os pools compartilham processo, banco e schema, mas não senha. A desativação de vínculo, unidade ou empresa encerra as sessões na mesma transação. A aplicação web com proxy e o worker lançados por `scripts/start.mjs` não recebem a URL de identidade. Na execução integrada, a função da API precisa das duas URLs.

Antes de migrar, faça backup e pare os processos antigos. Fora do Compose local, provisione `syswork_identity` previamente com LOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE e NOREPLICATION. Não conceda participação em outros papéis, propriedade de objetos ou CREATE no schema. Configure o mesmo `search_path` privado nas duas conexões, sem schemas graváveis por terceiros, e `statement_timeout` de 10 s. No pooler, use o mesmo sufixo de projeto. Restrinja a conexão administrativa às migrations e ao ensaio de recuperação. Reinicie com binários compatíveis e confira saúde, login, troca de filial, revogação, recuperação e console. Se a separação falhar, a API interrompe a inicialização. Não reutilize a URL administrativa como alternativa.

## Console → Operação

Use uma conta de operador interno autorizada. **Atualizar indicadores** consulta o servidor e mostra a hora local do navegador. Os totais são globais, sem dados por cliente. A tela não envia notificações externas.

| Sinal | Ação |
|---|---|
| Sem ciclo ou atraso | Conferir processo, conexão e registros `operation.failed` ou `worker.indisponivel`. O worker registra o ciclo periódico a cada minuto; limite de 5 min. O cron diário tem limite de 26 h. Uma indisponibilidade do banco pode impedir o próprio registro da falha. |
| Integrações atrasadas ou em falha | Verificar `available_at` e a confirmação do destino por ID e versão. Respeitar o lease e reconciliar antes de reenviar. |
| Alertas atrasados ou em falha | Conferir execução da fila de indicadores e a próxima tentativa. Um ciclo pode terminar com itens em falha. |
| Retenção em falha ou atraso | Conferir evidências em Retenção, bloqueios e última execução da versão vigente. Atraso após 26 h da aprovação ou da última execução. Não aprovar a minuta para limpar o aviso. |

Após a correção, atualizar a consulta e verificar avanço do último sucesso, falhas consecutivas zeradas e filas recuperadas. Registrar horário, SHA e resultado sem identificadores pessoais. O relógio do último ciclo restaurado pode ser anterior ao incidente: verificar um ciclo novo antes de declarar recuperação.
