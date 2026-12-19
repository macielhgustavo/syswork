# Release e promoção do candidato

Candidato atual: `0.1.0-rc.2`, na branch `release/0.1.0-rc.2`, que integra `feat/estorno-rateio-posicao` à linha `integration/bloco-05-4` (migrations `020_demonstracoes.sql` a `024_decisao_movimento_indice.sql`).

A versão do monorepo continua `0.1.0` até a decisão de lançamento. `0.1.0-rc.2` é o identificador documental do candidato. Não criar tag, publicar em produção, alterar `main` nem iniciar dados reais sem autorização explícita do proprietário do repositório.

## Responsáveis mínimos

| Papel | Responsabilidade |
|---|---|
| Proprietário do repositório | Autorizar merge em `main`, tag, publicação e uso comercial |
| Responsável técnico da entrega | Garantir CI do mesmo SHA, revisão de código, migrations, backup e reversão |
| Homologação da transportadora e da oficina | Aceite dos roteiros de campo, aparelho físico, conciliação e piloto assistido |
| Aprovação comercial, LGPD e operação | Preço, contrato, privacidade, retenção, incidentes, suporte e RPO/RTO |

Os nomes das pessoas que ocuparão os papéis externos devem constar em ata antes do piloto. Até lá, a decisão permanece em validação.

## Portões obrigatórios por SHA

1. Execução verde no workflow `Verificação do piloto` (`.github/workflows/ci.yml`) para o SHA exato da promoção: lint, tipos, build, `api:spec:check`, `npm test`, `test:e2e`, `test:vercel` e `db:restore-drill`.
2. Execução verde do workflow Android (`.github/workflows/android-apk.yml`) no SHA quando houver mudança em `apps/mobile`, contratos, domínio ou dependências; para o release atual, anexar o APK da linha 5.4 à evidência e repetir a instalação física no candidato.
3. Conferir que `docs/openapi.json` está sincronizado (`npm run api:spec:check`) e que as migrations seguem sem prefixo duplicado e em ordem `001` a `024`.
4. Registrar em `docs/VERIFICACAO.md` os resultados locais e o SHA do CI. Falhas residuais de ferramenta ausente (`pdftotext` no Windows) não substituem o CI Linux.
5. Confirmar os bloqueios externos: homologação em prévia isolada, aparelho físico, piloto assistido, decisões de LGPD/segurança, backup externo e aceite comercial.

## Promoção passo a passo

1. Abrir PR de `release/0.1.0-rc.2` para `main` e marcar como impedida até a autorização do proprietário. Encerrar ou substituir os rascunhos `#5` a `#11` pelo consolidado.
2. Aguardar o CI do mesmo SHA e revisão humana dos conflitos de integração, mudanças de contrato e migrations.
3. Com autorização expressa, fazer merge sem force push em `main` e criar a tag apenas se a decisão for usada como marco de homologação.
4. Aplicar as migrations em ambiente isolado com backup prévio e verificar `health`, `openapi.json` (88 operações), isolamento RLS, cron e restauração conforme o [runbook de backup e restauração](backup-restore.md) e o [runbook da Vercel](vercel.md).
5. Promover a aplicação por SHA. Uma reversão de aplicação preserva o banco; incidente de dados exige restauração em ambiente isolado. Não executar seed fora de `APP_MODE=demo`.
6. Registrar a autorização e o SHA promovido. Dados reais e cobrança somente depois do piloto assistido e do aceite formal.
