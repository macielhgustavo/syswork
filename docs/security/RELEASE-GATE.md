# Gate de segurança de release · Fase 1

Registro histórico da PR 19. Para a sequência de migrations e os critérios da candidata integrada, ver [Web Enterprise](../rc/WEB-ENTERPRISE.md).

## Base e consolidação

- Produção observada em 20/12/2026: Vercel main dab0014 READY. O projeto usa firewall padrão (sem regras customizadas) e proteção Vercel nos previews, com exceção de domínios customizados. A inspeção não leu valores de variáveis ou dados de clientes.
- A referência da PR 18 (65d025c) contém as migrações 001–029, a consolidação web/financeira e as correções de identidade e retenção. As branches anteriores de estorno e retenção são ancestrais; não reaplicar seus DDLs.
- A linha Overdrive (ef8be8b) diverge após f8fb43b. Foram incorporadas a ronda de inspeção versionada, a regressão de duplicidade e proteções de origem/resposta, sem substituir a API consolidada por sua versão antiga. A configuração RC.3 fixa de outro ambiente e a apresentação financeira mobile não foram transplantadas: dependem de homologação e contrato próprios. Não fechar PRs anteriores automaticamente.
- Migration 030 é incremental e preserva hashes originais. Ajusta apenas ACL de EXECUTE público e search_path das funções com privilégio elevado pertencentes ao schema da aplicação, sem tocar dados de clientes. Com 001–030, validar API completa e catálogo em banco novo antes de considerar migração de ambiente existente.

## Gates de CI

| Check | Critério |
|---|---|
| verify | OpenAPI, lint, build, testes unitários/API/E2E, modo Vercel, restore drill; catálogo de privilégios sem regressões |
| Secret scanning | Gitleaks 8.30.1 com SHA-256 fixado, histórico alcançável e saída redigida |
| Dependency audit | npm audit, zero vulnerabilidades altas/críticas sem tratamento; SBOM CycloneDX arquivada |
| Static security analysis | Semgrep 1.190.0, cinco regras locais com falha diante de achados; revisão independente e regras adicionais continuam pendentes |

As actions de CI existentes foram fixadas pelo SHA. O checkout não persiste credenciais para processos de instalação. Dependabot acompanha dependências do npm e das Actions semanalmente. Não ignorar falha de scanner, rede ou configuração; tratar antes de promover.

O scanner de privilégios, `npm run security:db`, aceita exclusivamente PostgreSQL local descartável. Executa consultas de catálogo em transação read-only com syswork_runtime; não consulta dados dos clientes. Detecta role privilegiada, propriedade de objetos, RLS, grants de histórico/identidade, views, função SECURITY DEFINER e permissões PUBLIC. Revisar o inventário de exceções quando houver DDL; jamais ampliar a lista apenas para fazer o CI passar.

## Ativação de proteção de branches (administração GitHub)

O arquivo versionado `.github/security/release-ruleset.json` define regras da main e release/**: PR obrigatório, um revisor independente, invalidação de aprovação antiga, resolução de conversas, quatro checks obrigatórios e proibição de deleção/force push, sem bypass.

**Não confundir configuração versionada com configuração aplicada.** O conector GitHub não concedeu acesso administrativo de escrita para regras e a área administrativa web exigiu login. A ativação depende de um mantenedor autenticado:

1. Confirmar que os quatro checks aparecem com esses nomes exatos na PR candidata. Garantir existência de segundo mantenedor/revisor independente.
2. Settings → Rules → Rulesets → New branch ruleset; importar o JSON, revisar alvos/ausência de bypass e configurar GitHub Actions como fonte dos checks quando disponível. Alternativamente, CLI autenticada com administração:
   ```bash
   gh api repos/macielhgustavo/syswork/rulesets --jq '.[] | {id,name,enforcement}'
   # Somente se não existir regra equivalente; nunca sobrescrever regras desconhecidas:
   gh api --method POST repos/macielhgustavo/syswork/rulesets --input .github/security/release-ruleset.json
   gh api repos/macielhgustavo/syswork/rules/branches/main
   ```
3. Inspecionar regra ativa tanto para main quanto para uma release de teste. Confirmar que uma proposta sem checks ou sem revisão permanece bloqueada. Não realizar push direto na main para testar.
4. Só depois consolidar a candidata mediante PR, CI verde, revisão independente e aceite de homologação HTTPS isolada. Merge na main pode disparar deploy Vercel. Não mesclar/deployar a partir de comprovação exclusivamente local.

## Pendências que continuam a bloquear dados reais

- Separar papéis reais PostgreSQL de autenticação, console, retenção, operação e worker; nenhuma identidade normal deve ter alcance global desnecessário.
- MFA e recuperação, CSP reforçada, antifraude, retenção aprovada, revisão de autorizações de todos os objetos, assinatura de APK e teste Android físico.
- WAF customizado, PITR, restore remoto, monitoramento, plantão, teste de carga e pentest independente.
- Sem teste de rollback no banco de produção. Versões anteriores a 028/029 não são compatíveis com os novos grants; plano de reversão deve restaurar em isolamento e conciliar antes de troca.
- Limites de segurança: scanner de código não substitui análise dinâmica/pentest; zero achados não é zero vulnerabilidades.

Apenas dados fictícios. Qualquer promoção com dados reais exige responsável técnico, financeiro e privacidade, e registro explícito de aprovação.
