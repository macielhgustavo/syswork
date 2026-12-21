# Web Enterprise · homologação isolada

`integration/web-enterprise` parte de `9075293`. Incorpora seletivamente segurança das PRs 19–21 até `bb90369` e recursos web de Live da PR 22 até `fdc06e1`. O CI dessas PRs não valida a nova composição.

## Banco

Usar instalação nova ou a sequência local até `032_fechamento_filial.sql`. As migrations 030–032 da linha de segurança não são intercambiáveis com as locais. Não alterar checksums nem aplicar sobre o Live anterior. Na integração, 033 restringe funções e o monitor, 034 instala MFA e 035 adiciona passkeys e contexto de sessão. Aplicar a sequência completa antes de atender tráfego.

## Preview privado

- Antes de provisionar, confirmar o domínio de branch reservado em `packages/db/connection.ts`. A origem esperada ainda não foi confirmada na Vercel. Manter a proteção privada do Preview.
- Apenas `integration/web-enterprise`, `VERCEL_ENV=preview`, `APP_MODE=demo`, `SYSWORK_DB_SCHEMA=public`. Banco exclusivo `syswork_web_enterprise`, dados sintéticos e papéis `syswork_runtime` e `syswork_identity` com senhas distintas, mesmo host e `?sslmode=verify-full`. Sem credenciais administrativas no projeto.
- Configurar `APP_ORIGIN` HTTPS, `PHOTO_SIGNING_KEY`, `CRON_SECRET` e `SYSWORK_MFA_KEY` exclusivos. Guardar a chave MFA separadamente do backup. Para passkeys, configurar [origem e RP](../security/PHASE-2B-PASSKEYS.md). `NEXT_PUBLIC_SYSWORK_LIVE=1` habilita os apelidos de demonstração sem substituir senha nem segundo fator.
- `build:vercel` valida API, papéis, sessão obrigatória e visibilidade por filial antes do build. O processamento de alertas após login ou resumo não comprova o funcionamento do cron.
- Na demo local, `node --env-file=.env --import tsx scripts/live-preflight.mjs --local` verifica a API com o Compose. `node scripts/security-mfa-readiness.mjs` retorna falha se houver perfis críticos sem MFA. Manter a obrigatoriedade desligada até concluir cadastro, recuperação e aprovação.

Permanecem os [aceites do P1](ACEITES-P1-WEB.md), a revisão independente, a homologação autenticada remota e a política LGPD em rascunho.
