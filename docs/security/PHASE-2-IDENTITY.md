# Fase 2A · MFA e integridade de sessão

Candidata sobre Fase 1, commit 36f13331. Não é certificação bancária e não autoriza produção.

## Controles implementados

- TOTP conforme RFC 6238 com OTPAuth 9.6.0, interoperável com autenticadores usuais (6 dígitos, 30 s, janela de um passo em cada direção). A API verifica a senha **antes** de informar que o segundo fator é necessário; nenhuma sessão é emitida sem ambos para a conta cadastrada.
- Segredo aleatório de 160 bits, cifrado com AES-256-GCM, nonce aleatório e AAD vinculando ator e versão do cadastro. O runtime não tem grants diretos na tabela account_mfa. FORCE RLS com política exclusiva do migrador e funções restritas. Cada fator vale para a conta inteira, independentemente de organização/filial.
- Cadastro exige sessão válida e senha novamente. Pendente por dez minutos, vinculado ao token de sessão; outro dispositivo não pode confirmar. Códigos de recuperação: oito valores aleatórios de 128 bits, armazenados somente como digests SHA-256; são mostrados antes da confirmação, para serem guardados mesmo se a resposta final se perder.
- Confirmação e autenticação concorrente serializadas no banco; um passo TOTP e cada código de recuperação são consumidos no máximo uma vez. Limites de tentativas por IP, conta e sessão. Ativação revoga todas as sessões anteriores; a consulta de autorização também rejeita sessão antiga sem fator, mesmo se ela tiver sobrevivido.
- Rotação web/nativa mantém o instante de autenticação MFA da sessão; uma recuperação de senha não desativa o fator. Auditoria registra ativação e método de login, sem segredos ou códigos.
- UI web em Minha segurança, login web e Android reconhecem desafio; não se envia código em URL nem se persiste segredo em armazenamento navegador. A API desabilita cache.

## Homologação e rollout

1. Aplicar migrations 001–031 em banco isolado. A migration 031 é aditiva; versões antigas não reconhecem o fator e **nunca devem atender tráfego** depois da primeira ativação. Rollback exige versão compatível com MFA; não remover a tabela para recuperar disponibilidade.
2. Gerar uma chave criptograficamente aleatória de 32 bytes e guardar em gerenciador de segredos, formato 64 hex, variável server-only SYSWORK_MFA_KEY. Separar homologação e produção. Não colocar em NEXT_PUBLIC, EXPO_PUBLIC, código, APK, chat, log ou backup de banco. A chave deve ser recuperável por procedimento controlado e independente; perdê-la impede validação TOTP. Não trocar a chave in-place: recriptografia versionada e teste de recuperação são requisitos para rotação.
3. O restore drill cobre a tabela de MFA, o envelope cifrado e o estado de códigos consumidos do snapshot sintético; a chave está fora do dump. Em recuperação de produção, manter tráfego fechado, invalidar todas as sessões restauradas e conciliar fatores, revogações, passos e códigos consumidos após o snapshot antes de reabrir. Um backup antigo não autoriza ressuscitar credenciais revogadas.
4. Sem chave, cadastro fica indisponível e TOTP cadastrado não autentica. Código de recuperação válido continua sendo fator alternativo. Não há fallback para senha apenas.
5. Habilitar em contas sintéticas web/Android e testar relógio, códigos incorretos/duplicados, revogação e perda de conexão. Verificar que o sistema antigo não está servindo outro domínio. APK físico e homologação HTTPS continuam exigidos.
6. O cadastro **é voluntário nesta entrega**: habilitar compulsoriamente administradores/financeiro exige bootstrap autenticado e um processo de recuperação com prova de identidade, sem trancar a operação. Não desativar MFA via suporte nem alterar fator por senha apenas. Se todos os códigos e o dispositivo forem perdidos, recuperação assistida aprovada ainda precisa ser implementada; retirar fator manualmente não é fluxo suportado.

## Continuação obrigatória da Fase 2

- Passkeys WebAuthn com verificação de usuário e domínio RP aprovado (resistência a phishing), console interno e recuperação assistida com dupla aprovação, registro e notificações. TOTP não é resistente a phishing.
- Segregar roles de identidade, runtime operacional, console, worker e retenção. O runtime ainda é confiável para validar o fator e utiliza grants legados de sessão; a função privilegiada que consome o passo recebe a prova verificada pela API, não faz a verificação criptográfica por conta própria.
- Reautenticação recente e MFA obrigatório para ações críticas; controle adicional de cadastros, perfis, estornos, alterações financeiras, corridas entre escopos e integridade externa de audit; validação completa por ameaça/controle.
- IdP empresarial/SSO, telemetria de tentativa/fraude, chaves KMS e rotação, teste independente. Nenhum requisito de banco internacional é declarado atendido sem evidência externa.

Referências: NIST SP 800-63B-4 (resistência a replay/autenticação e sessão), OWASP Session Management Cheat Sheet e RFC 6238. Esta entrega não estabelece AAL certificado.
