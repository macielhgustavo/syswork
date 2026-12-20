# Fase 2B — Passkeys e política MFA por risco

Entrega incremental sobre a Fase 2A. Não é certificação bancária, nem autorização de implantação. Migration 032 aditiva, sem alteração em produção.

## Controles

- WebAuthn com SimpleWebAuthn, RP ID igual ao hostname e origem HTTPS exata explicitamente configurada. HTTP localhost é aceito somente pelo ambiente demonstrativo isolado de teste; nenhum domínio vem de cabeçalhos da requisição. Sem cadastro ou login WebAuthn nativo/bearer nesta fase.
- A passkey substitui o código TOTP **como segundo fator após a senha**. Exige verificação e presença do usuário. Chave privada fica no autenticador; servidor guarda chave pública, metadados e contador. Nenhuma biometria é coletada pelo Syswork.
- Cadastro e revogação exigem sessão, senha e novo TOTP ou código de recuperação. Desafios de três minutos vinculados a propósito, ator, versão da senha, RP e origem; cadastro vinculado também à sessão. Desafio de sucesso consumido atomicamente; compare-and-set do contador e geração do desafio impedem replay concorrente. Revogação encerra todas as sessões. Limite de oito passkeys por conta.
- Tables account_passkeys/passkey_challenges com FORCE RLS e sem grants diretos ao runtime, funções SECURITY DEFINER de escopo restrito e search_path fixo. A API continua sendo fronteira de confiança para verificação criptográfica; separar roles de identidade e operação é trabalho posterior.
- A flag SYSWORK_REQUIRE_PRIVILEGED_MFA=1 bloqueia autenticação e acesso sem MFA para qualquer conta com vínculo ativo crítico (admin, gestor, gestor_frota, financeiro, comprador), inclusive sessões antigas. Nova aceitação de convite crítico sem MFA é bloqueada. A política é por conta, não pelo vínculo selecionado.
- TOTP e recuperação permanecem alternativas. A alternativa TOTP não é resistente a phishing; uma passkey sincronizável por si só tampouco estabelece nível AAL3. Não declarar resistência universal a phishing nem certificação com esta entrega.

## Configuração e rollout seguro

1. Testar migration 032 em cópia sintética com todas as proteções da fase 2A. Configurar SYSWORK_WEBAUTHN_ORIGIN igual à origem HTTPS de APP_ORIGIN, sem barra final, e SYSWORK_WEBAUTHN_RP_ID igual ao hostname. Não utilizar domínio de produção em previews. Cada ambiente usa RP e banco próprios.
2. Preservar a chave MFA da fase 2A em gerenciador de segredos; não publicar no navegador. Testar cadastro, login e revogação com chaves físicas, plataformas e passkeys sincronizadas, incluindo perda de credenciais.
3. **Manter SYSWORK_REQUIRE_PRIVILEGED_MFA=0** até validar todos os atores críticos. O comando npm run security:mfa-readiness consulta somente agregados, em transação read-only e banco em loopback; usar homologação isolada. Zero contas sem MFA é condição necessária, mas não suficiente para rollout.
4. Não habilitar a flag antecipadamente: usuários críticos não cadastrados perderão acesso e não poderão realizar cadastro pela sessão comum. O convite de novo administrador/financeiro sem MFA também não poderá ser aceito. Implementar e homologar o bootstrap de novos clientes e recuperação assistida com prova de identidade, dupla aprovação e notificações antes de ativar obrigatoriedade na operação real.
5. Somente após aprovação e evidência de homologação, realizar rollout controlado da política e monitorar recusas. Não permitir fallback para binário anterior à fase 2A/2B após uso de novos fatores; o procedimento de rollback deve preservar todos os controles aplicáveis.

## Recuperação e testes

O restore drill inclui passkeys, desafio expirado e os estados de MFA. Em uma recuperação real, bloquear tráfego, invalidar todas as sessões e desafios restaurados, reconciliar revogações, credenciais novas, contadores e consumos TOTP/recuperação posteriores ao snapshot antes de liberar acessos. Não ressuscitar credenciais revogadas. Nenhuma chave privada de passkey consta no banco.

Cobertura: assinatura ES256 real de autenticador sintético; presença/verificação; origem; vínculo à sessão; replay/revogação; senha alterada; contador regressivo; MFA obrigatório; convites; acesso direto a tabelas; navegador Chromium com autenticador virtual no CI. Autenticadores físicos, Android nativo, HTTPS real e teste independente permanecem pendentes.

Próximos controles: onboarding crítico e recuperação assistida; step-up para ações sensíveis; segregação de roles PostgreSQL; aprovação em duas etapas, trilha de auditoria independente, alertas e exercício de recuperação. Não ativar política global antes dessas dependências operacionais.

Referências: [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html), [W3C Web Authentication](https://www.w3.org/TR/webauthn-3/), [SimpleWebAuthn](https://simplewebauthn.dev/docs/).
