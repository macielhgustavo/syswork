# Syswork na Vercel · piloto sintético

[Aplicação](https://syswork.vercel.app) · [API](https://syswork.vercel.app/api/v1/openapi.json) · [Saúde](https://syswork.vercel.app/api/v1/health) · [Fluxo de homologação](homologacao.md)

O domínio público atende as demonstrações de oficina e transportadora. A sessão determina o painel e a unidade. Consulte o [guia da frota](../GUIA_OPERADOR.md#transportadoras). O ambiente de publicação da Vercel é Production e a aplicação opera em modo de demonstração. Use apenas dados sintéticos, inclusive nas fotos e nos anexos.

## Primeiro administrador

1. Abra o SQL Editor do projeto Supabase `syswork-piloto` como `postgres`. Confira que o projeto pertence à organização correta. Execute a consulta abaixo uma vez.
2. Para testar o painel, abra o link da linha **Oficina Piloto** em janela privada. Defina o nome sintético e uma senha exclusiva com 12 a 64 caracteres. Entre com o e-mail da coluna `login` e a senha escolhida. O primeiro cliente, veículo e dois serviços já estão cadastrados.
3. Para abrir **Veículos** e **Pneus**, resgate o convite de **Transportadora Piloto** em outra sessão e defina a senha de 12 a 64 caracteres. A senha curta da base descartável local é bloqueada na Vercel. As empresas têm logins distintos. Para incluir outras pessoas, gere convites individuais em **Equipe**.

```sql
select * from syswork.primeiro_acesso();
```

Cada link é confidencial, de uso único e válido por 24 h. A consulta substitui os convites iniciais ainda pendentes. O banco persiste o hash e registra a emissão e o aceite em auditoria. A consulta deixa de emitir para a empresa após existir administrador ou conta com o login reservado. Se as duas contas já foram criadas, retorna zero linhas. Uma nova consulta não redefine senhas.

A [preparação do piloto](../../scripts/piloto-supabase.sql) foi aplicada uma vez no banco novo. O script exige instalação vazia. A função usa os direitos de quem a chama, com execução vedada à aplicação e às roles públicas. O host do link é fixo. Rever a função antes de mudar o domínio.

## Configuração reproduzível

- Usar projeto Supabase dedicado. Criar o schema privado `syswork` fora da Data API, sem permissões de schema para PUBLIC, anon, authenticated e service_role. Criar `syswork_runtime` com LOGIN, NOSUPERUSER e NOBYPASSRLS, sem propriedade das tabelas, senha aleatória, USAGE no schema, `search_path=syswork` e `statement_timeout=10s`.
- Administrar as migrações com conexão separada. Usar `search_path=syswork`, aplicar 001 até 010 em ordem transacional. Ao atualizar uma instalação da F1.1, conferir os sete hashes existentes e aplicar somente 008, 009 e 010. Não repetir o bootstrap. Manter o nome e SHA-256 dos arquivos originais em `syswork.schema_versions`, conforme [migrate.ts](../../packages/db/migrate.ts). Fixar o search_path de `syswork.record_service_price()` em `pg_catalog, syswork, pg_temp`. Conferir as 28 tabelas com RLS forçada, o escopo da filial e do ator, a view `fleet_life_totals` com `security_invoker` e o relatório de segurança.
- Usar Next.js, Node 24.x, raiz `apps/web`, acesso aos arquivos do monorepo fora da raiz e [vercel.json](../../apps/web/vercel.json). O build instala os workspaces com `npm ci`, gera o Prisma, verifica tipos e compila Next. Não executar migrações nem seed no build.
- Publicar o SHA revisado de `main` no projeto `syswork`. Conferir o SHA do deployment de Production e o domínio associado. Os previews ficam sem os segredos do piloto. Para testes locais usar `npm run test:vercel` após o build, com as bases descartáveis do Compose.

| Variável em Production | Valor ou origem |
|---|---|
| DATABASE_URL | Sensível. URL PostgreSQL do Supavisor em modo transação, porta 6543, usuário syswork_runtime com sufixo do projeto. Confirmar o host regional na tela Connect do banco |
| PHOTO_SIGNING_KEY | Sensível. 32 bytes aleatórios em hexadecimal para assinaturas de fotos |
| CRON_SECRET | Sensível. Segredo aleatório independente usado no Bearer do cron |
| SYSWORK_DB_SCHEMA | syswork |
| APP_MODE | demo |

Manter credenciais administrativas fora da Vercel. Não usar prefixo NEXT_PUBLIC para segredos. Em rotação, atualizar a variável sensível e publicar novamente. A API aceita a origem oficial gerada pela Vercel ou APP_ORIGIN explícita. O cookie de sessão é Secure, HttpOnly e SameSite Strict. As conexões ao pooler validam o nome e a cadeia TLS pela raiz oficial em [connection.ts](../../packages/db/connection.ts). Revisar a raiz antes de 26/04/2031 ou ao receber aviso de rotação.

## Operação e contingência

- O handler Node de `/api/v1/*` reutiliza a instância Nest e o pool de até três conexões por instância. Cada transação fixa o escopo local. Antes de atender, a API verifica a role e o schema. Em 503, consultar os logs restritos da função e do pooler. Conferir o host em caso de tenant desconhecido e a CA em caso de falha TLS. Preservar a verificação de certificado.
- Transições e reenvios bem-sucedidos iniciam processamento curto da outbox. O cron autenticado `GET /api/cron/outbox` agenda nova tentativa diária às 06h UTC. Cada execução inicia até 20 varreduras dentro de 20 segundos, com limite de 60 segundos na função. A integração usa o adaptador Excel simulado. Monitorar filas e falhas no painel. A rotina diária pode deixar pendências até o ciclo seguinte.
- No piloto, a interface aceita até 3 MiB por foto para acomodar o base64 e o JSON no limite de 4,5 MB da função. Conferir o tamanho de importações e exportações maiores. A instalação local continua aceitando fotos de até 4 MiB.
- Conferir HTTP 200 em saúde e OpenAPI com as 61 operações da F1.2, 401 em sessão e cron sem credenciais, login em janela privada, painel, isolamento e saída. Para regressão de aplicação, restaurar o último deployment saudável compatível com o schema e repetir esses testes. Uma reversão da aplicação preserva o banco. Para incidentes de dados, suspender escritas, preservar evidências e seguir o [runbook de restauração](backup-restore.md) em ambiente isolado.
- Antes de autorizar dados reais, verificar disponibilidade, cotas e retenção do plano, cópia externa, restauração do ambiente remoto, carga, localização efetiva das funções e aceite em campo. O drill local mede a base sintética.
