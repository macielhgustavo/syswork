# Inventário de privilégios · PostgreSQL

Base de referência: instalação sintética PostgreSQL 17, migração 030, schema public. Auditoria de catálogo em transação read-only pela role syswork_runtime: **78 tabelas, 56 com RLS forçada, 9 views acessíveis como security invoker, 21 funções SECURITY DEFINER com search_path fixado e sem EXECUTE para PUBLIC**. Sem violações dos invariantes do gate.

## Exceções à RLS forçada

| Grupo | Objetos | Risco / encaminhamento |
|---|---|---|
| Identidade e escopo | accounts, branches, memberships, organizations, sessions, login_limits | A API usa identidade antes de definir o escopo; isolar papéis e emitir/revogar sessões apenas por funções autorizadas. Não assumir que todo acesso direto está protegido por RLS. |
| Console e recuperação | platform_codes, platform_sessions, platform_users, recovery_keys | Grants diretos sensíveis revogados nas migrações 028/029; funções de identificação pontual ainda chamadas pelo runtime. Identidade dedicada na fase 2. |
| Cota e catálogo | fleet_usage, tire_brands, tire_models, tire_sizes, retreaders | Catálogo global apenas legível por runtime; curadoria mediada pelo console. Revisar acesso a agregados de outras organizações. |
| Retenção | retention_class_definitions, retention_holds, retention_policies, retention_policy_items, retention_run_items, retention_runs | RLS habilitada sem FORCE e funções privilegiadas; somente perfil interno para consulta. Separar execução periódica e proprietário restrito, mantendo simulação e legal hold. |
| Metadados | schema_versions | Sem leitura/escrita por runtime; só migrador. |

As cinco funções de web e as cinco de console (incluindo internal_session) mantêm os contratos existentes. A migration 030 endurece o caminho de resolução de todas as funções privilegiadas do schema e remove execução pública. A segurança não depende de ocultar nomes de tabelas ou funções.

O gate verifica que tabelas operacionais com tenant + branch usam RLS forçada, exceto memberships (fronteira de identidade já registrada). Rejeita tabelas novas sem RLS forçada fora da lista revisada. Não comprova semanticamente a correção de cada política: testes API/SQL e pentest continuam necessários. A próxima fase deve remover as exceções de identidade desnecessárias e testar falha fechada em caso de identidade de conexão incorreta.

Atualização `integration/web-enterprise`: o inventário acima é histórico. Com 033–035, são 83 tabelas, 61 com FORCE RLS, 10 views acessíveis e 47 funções privilegiadas. `syswork_identity` opera sessões, MFA e passkeys. `syswork_runtime` não emite sessões nem acessa fatores. Ambos usam `session_context(text,boolean)` com política MFA. Ver [Fase 2B](PHASE-2B-PASSKEYS.md).
