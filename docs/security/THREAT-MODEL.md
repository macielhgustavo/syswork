# Syswork Enterprise · Modelo de ameaças v1

**Escopo:** web Next.js/PWA, API Nest, PostgreSQL, console interno, worker/cron, Android Expo, importações, fotos e exportações. Base: feat/p1-web-consolidado 65d025c, consolidação seletiva mobile, migration 030. Piloto sintético; este documento não autoriza tratar dados reais.

## Ativos e fronteiras

```mermaid
flowchart LR
  U[Usuário e app de campo] -->|HTTPS| G[Edge / Vercel]
  G --> A[Web e API]
  O[Operador interno] -->|sessão separada| A
  A -->|sessão e RLS| DB[(PostgreSQL)]
  W[Worker e cron autenticado] --> DB
  U -->|fila cifrada no Android| L[(Armazenamento local)]
  DB -->|backup restrito| B[(Recuperação)]
  A --> E[Logs e auditoria]
```

Proteção prioritária: isolamento cliente/filial; sessão, credenciais derivadas e recuperação; histórico financeiro de custos, aprovações e CPK; evidências de campo e dados pessoais; disponibilidade da operação; integridade de artefatos e backups. Não confiar no cliente, parâmetros de escopo, rede, código de terceiros, headers de proxy ou dispositivo.

## Registro STRIDE (risco residual, não é exploração verificada)

| ID | Ameaça / impacto | Controles atuais | Risco e critério de fechamento |
|---|---|---|---|
| S-01 | Roubo/uso indevido de sessão | Hash de token, cookie restrito, revogação, código interno descartável | Alto · MFA resistente a phishing, reautenticação e recuperação segura; ensaio web/mobile e revogação |
| S-02 | Acesso entre organizações, filiais e perfis | RLS, escopo transacional, RBAC, vínculos e testes API/SQL | Crítico · matriz completa por recurso, testes negativos de leitura/escrita/exportação e revisão independente |
| S-03 | Comprometimento de identidade de runtime | Role sem superuser/BYPASSRLS, grants específicos, migration 030 e gate de catálogo | Alto · separar identidade, operação, console e retention worker; reduzir grants; testar conexão errada e funções privilegiadas |
| S-04 | Conteúdo ativo ou entrada maliciosa | Zod, validação de imagem, CSP básica, limite de corpo | Alto · CSP sem scripts inline, testes XSS/CSRF/BOLA e fuzzing de importação, limites de processamento |
| S-05 | Fraude ou alteração financeira interna | Transações, recibos, eventos, correções experimentais | Crítico · duas pessoas, conciliação, fechamento de período e auditoria independente; nenhuma autorização própria crítica |
| S-06 | Reenvio, concorrência ou perda de registros offline | Chaves idempotentes, versionamento, réplicas, SQLite cifrado | Alto · dispositivo físico, perda de rede/energia, restauração, migração e comprovação de não duplicação |
| S-07 | Exfiltração via dispositivo/caches/exportação | SecureStore, fila cifrada, arquivos autenticados | Alto · reduzir cache, política de dispositivo, proteção de dados sensíveis e controle de exportações |
| S-08 | Alteração de build, dependência ou segredo | CI funcional, scanner Gitleaks, SCA e SBOM, pins SHA, SAST local | Alto · regras de branch realmente ativas, revisão independente, origem confiável dos checks e assinatura de release |
| S-09 | Indisponibilidade ou recuperação incompleta | Log de eventos, restore drill sintético, backups cifráveis | Crítico · PITR e backup externo, teste remoto, RPO/RTO medidos e contenção/plantão |
| S-10 | Incidentes sem detecção ou evidência | Auditoria operacional, IDs de correlação, logs redigidos | Alto · alertas, sink externo imutável, responsável e playbooks exercitados |
| S-11 | Expurgo indevido ou retenção insuficiente | Política LGPD em rascunho, simulação, holds e evidências | Alto · identidade de retenção isolada, dupla aprovação, base legal contratual e reaplicação após restore |

### Controles transversais

- Deny by default: autenticação/autorização no servidor e banco; não confiar em UI.
- Registros de custo e operação não devem ser reescritos para apagar histórico. Corrigir por evento autorizado.
- Identidade operacional não executa DDL ou funções administrativas não necessárias. Nenhuma conexão de rotina usa a credencial proprietária.
- Proteção de segredo: nunca incluir credenciais/PII em logs, PRs, relatórios, fixtures, backups de desenvolvimento ou APK.
- Resposta P0: interromper o fluxo afetado, preservar evidência de modo restrito, identificar alcance, revogar acesso e comunicar os responsáveis; restabelecer após testes e aprovação por duas pessoas. Não apagar filas pendentes.
- Nenhuma ameaça é marcada como resolvida sem teste e evidência correspondente.

## Escopo das referências

OWASP ASVS 5.0 (web/API), MASVS (mobile), NIST CSF 2.0 (governança e resposta) e NIST SSDF (ciclo de desenvolvimento). Meta interna ASVS nível 2 e critérios de nível 3 para módulos críticos, sem equivalência formal à segurança de um banco. A equipe revisa este modelo antes de releases, ao alterar privilégios e após incidentes.
