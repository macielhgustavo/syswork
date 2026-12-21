# Análise de completude do projeto · 19/12/2026

Diagnóstico do repositório `macielhgustavo/syswork` no GitHub, combinando `main`, PRs em rascunho, branches de integração e a branch `feat/estorno-rateio-posicao`.

As porcentagens são estimativas de acompanhamento, não medição formal de contrato ou aceite.

## Resumo

Para o piloto da transportadora (F1.2 e Bloco 5):

| Referência | Estimativa |
|---|---|
| Escopo funcional implementado e com evidência local/CI | 80–85% |
| Prontidão para uso real e produção | 50–55% |
| Roadmap completo do PRD, incluindo módulos futuros | 60–65% |

O código do piloto está avançado e validado localmente/CI; a liberação para cliente real ainda depende de integração das branches, homologação externa, aparelho físico, segurança/LGPD, operação e piloto assistido.

## Estado no GitHub

- `main` em `dab0014`, sem o estado final das branches 5.2, 5.3 e 5.4 nem o estorno/rateio.
- Sete PRs abertos, todos em rascunho (`#5` a `#11`), empilhados:
  - `#10`: Bloco 5.3, site, mapa interativo e captação comercial.
  - `#11`: Bloco 5.4, consolidação do candidato `0.1.0-rc.1`.
  - Checks recentes de CI e Android das branches 5.3/5.4 aprovados.
- O contador do GitHub indica sete itens abertos, correspondentes aos sete PRs em rascunho.
- `integration/bloco-05-4` é o candidato mais completo: documenta 102/102 testes de integração, 21/21 Playwright, 36 unitários, ensaio de restauração e medições com 50, 500 e 5.000 veículos.
- A branch `feat/estorno-rateio-posicao` está cinco commits à frente de `main`, com CI aprovado na execução `50520719263`:
  - estorno append-only de decisões de custo;
  - rateio por posição por hodômetro ou tempo;
  - serialização de decisões diretas concorrentes e índice por movimento;
  - testes, OpenAPI e documentação.

### Integração executada em 19/12/2026

A branch `release/0.1.0-rc.2` integra `feat/estorno-rateio-posicao` ao candidato `integration/bloco-05-4` no merge `469b5a2`, sem alterar `main`. As migrations foram renumeradas: `020_demonstracoes.sql` da linha 5.4, seguida de `021_estorno_decisao.sql`, `022_rateio_posicao.sql`, `023_estorno_concorrencia.sql` e `024_decisao_movimento_indice.sql`. Conflitos em API, tela de custos, proxy, testes e documentos foram resolvidos; lint, build, `api:spec:check`, testes de integração, E2E, `test:vercel` e ensaio de restauração foram repetidos e registrados em `VERIFICACAO.md`. A promoção para `main` depende de CI verde no SHA da branch e autorização explícita.

## O que falta

### 1. Integração e release

- Fechar a PR de release e promover `release/0.1.0-rc.2` para `main` com autorização explícita, após CI do mesmo SHA; encerrar ou substituir os rascunhos `#5` a `#11` pelo consolidado.
- Aplicar o processo de release documentado em `docs/runbooks/release.md`: tag somente após o aceite, promoção gradual e aprovação nominal dos responsáveis de produto, engenharia e homologação.
- Definir os responsáveis nominais de aprovação comercial, LGPD e operação antes de qualquer dado real.

### 2. Lacunas funcionais conhecidas

- Retificação de leituras manuais e compensação de custo aprovado em demonstração na [consolidação P1 web](rc/P1-WEB.md). Ainda faltam aceite financeiro, calendário de fechamento e tratamento das movimentações que alteram segmentos encerrados.
- Rateio e CPK para vidas sem segmentos comprovados.
- Custo total de propriedade, ajuste por rota e carga, comparações externas e benchmarking.
- Backlog do PRD: formulários e workflows dinâmicos, orçamentos e portal, financeiro e estoque avançados, contratos/SLA, DSL de automações e webhooks, segundo segmento setorial.
- E2 parcial: importação em lote de pessoas, contatos e frotas, mesclagem assistida e editor de máscara por tenant.
- Integração fiscal e bancária e custeio contábil não validados.
- Excel/Microsoft Graph real ainda não homologado; AC-15 bloqueado, com apenas mock local.

### 3. Homologação de campo e ambiente

- Aparelho Android físico: instalação do APK da RC, câmera e QR sob luz externa, SecureStore, encerramento forçado, baixa memória, corte de energia durante gravação, atualização sobre fila antiga, bateria, TalkBack e uso com luvas.
- Prévia/Vercel autenticada: a prévia atual retorna proteção ou 503 sem variáveis e banco configurados. Falta conectar banco isolado, aplicar migrations, validar health, origem, TLS, cron e restauração remota.
- Piloto assistido de 60 dias com uma transportadora e até 50 veículos: inventário em dupla, treinamento, conciliação de dados reais, medição de CPK e sulcos e aceite formal.
- Se a oficina histórica continuar no escopo, homologação da oficina e do workbook real seguem bloqueadas.

### 4. Segurança, LGPD e operação

- Revisão independente de segurança: XSS, CORS, autorização por objeto, uploads, segredos e retenção de logs.
- CSP com nonce, separação de papéis e grants, MFA/WebAuthn, recuperação assistida e dupla aprovação.
- Catálogo global: a branch `fix/privilegios-catalogo` removeu `INSERT` direto do runtime em `tire_brands`, `tire_models`, `tire_sizes` e `retreaders` e passou a publicação interna por função `SECURITY DEFINER` com sessão interna (migração 025). A revisão ampla de papéis, grants de identidade e separação de conexões permanece pendente.
- LGPD: aviso de privacidade e contratos definitivos, papéis de controlador e operador, direitos do titular, resposta a incidentes, retenção e expurgo automático certificado. A branch `feat/retencao-lgpd` traz o motor versionado (migration 026) com matriz em rascunho, aprovação interna explícita, bloqueios e evidências, sem expurgo até aprovação e com revisão financeira manual; as definições jurídicas e contratuais permanecem pendentes antes de dados reais.
- Backup externo cifrado, restauração periódica ensaiada, monitoramento e alertas, RPO/RTO e plantão aprovados.
- Cobrança real: planos e assinaturas atuais são simulados; preço, contrato e cobrança ficam fora do ensaio.

### 5. Qualidade e evolução

- Performance acima de 5.000 veículos ainda supera 3 s (P2; não bloqueia o piloto de 50 veículos).
- Acessibilidade manual completa e agendador permanente de alertas fora do preview.
- Validação iOS e testes de campo do aplicativo nativo.

## Próxima sequência sugerida

1. Integrar a branch de estorno/rateio à linha 5.4, harmonizar migrations e repetir CI, E2E e restauração.
2. Executar homologação em prévia autenticada e no aparelho Android físico com o APK do SHA final.
3. Fechar os bloqueios de segurança, LGPD, retenção, backup e operação.
4. Realizar o piloto assistido de 60 dias e registrar aceite antes de autorizar dados reais ou lançamento comercial.
