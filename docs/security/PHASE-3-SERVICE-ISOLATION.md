# Fase 3 — menor privilégio por serviço e evidência independente

Incremento sobre a Fase 2C. Não é certificação bancária nem autorização de deploy. A migração 037 é preparada para corte coordenado; o modo legado continua disponível, deliberadamente. Nenhuma configuração de produção é alterada pela PR.

## Fronteiras

| Papel | Capacidade necessária | Proibido |
| --- | --- | --- |
| syswork_operation | operações de negócio, consumo de aprovação, diretórios da filial autenticada | emissão de sessão, login do console, retenção, leitura direta de senhas/MFA/sessões |
| syswork_identity | login, MFA, passkeys, recuperação, convite, vínculos, snapshot de aprovação | escrita de O.S., pneus, estoque, pagamentos; retenção; autenticação do console |
| syswork_console | console, contratos, suporte, gestão de retenção | emissão de sessão de usuário, operação normal de negócio |
| syswork_worker | outbox, projeções, sinais, preventiva e retenção autorizada | escrita genérica de negócios, credenciais, sessão, login do console |
| syswork_lead | captura pública de solicitação comercial e limite de frequência | leitura de solicitações e demais dados de negócio/identidade |

A role operacional precisa apresentar digest de sessão existente, não expirada e válida pelo MFA cadastrado. O banco resolve o ator do digest e valida empresa, filial, vínculo ativo e estado comercial; GUCs sozinhas não dão acesso. A política restritiva é adicional às políticas existentes e protege os diretórios de cadastro (contas, vínculos, unidades, organizações, uso e assinaturas). Relatórios entre filiais permanecem limitados a vínculos do próprio ator na mesma empresa. Catálogos globais compartilhados continuam legíveis. Funções de sessão bloqueiam os vínculos necessários durante a transação; leituras de histórico preservam vínculos revogados. Nunca registrar o digest em logs. O par autenticado é avaliado por subconsulta sem depender do valor de GUC em cada linha; resolução dos papéis de frota/operacional usa lookup fixo no proprietário, com verificação da sessão para o login operacional. Políticas legadas de leitura de frota comparam o par autorizado uma vez por consulta para evitar repetição em agregações; WITH CHECK explícito de mutação permanece intacto. O startup exige session_user e current_user iguais ao papel dedicado, evitando uma conexão administrativa apenas mascarada por SET ROLE.

**Limites:** identidade ainda é confiável para provas criptográficas, tem acesso amplo a vínculos e aos registros necessários aos snapshots. Console e worker mantêm privilégios específicos de vários tenants; worker pode executar retenção já autorizada. Verificação de política de MFA obrigatória, RBAC de rotas e autoria de aprovações continuam parcialmente na API. A proteção de diretórios usa RLS sem FORCE nas antigas tabelas de controle para preservar as rotinas do proprietário; o dono do schema continua confiável. Uma sessão conhecida e válida pode ser usada sob a credencial operacional. Comprometimento do processo Nest/Next completo pode acessar outros segredos instalados no mesmo processo: **separação de credenciais não equivale à separação física de serviços**. Próximo incremento: identidade/console/worker em serviços isolados, autorização entre serviços e políticas de rede; reduzir privilégios do plano de controle.

## Provisionamento e corte (somente homologação inicialmente)

1. Fazer backup verificável, testar restore em destino isolado e comparar com última evidência confiável. Aplicar 037 com conta de migração, nunca com papel da aplicação. Os cinco papéis são criados como NOLOGIN, NOINHERIT, sem privilégios administrativos e sem heranças.
2. Provisionador autorizado atribui LOGIN e senhas independentes, aleatórias, armazenadas via gerenciador de segredos; sem segredos no repositório, chat, artefatos ou histórico de shell. Usar TLS com verificação de cadeia e hostname, acesso de rede restrito e DB/schema esperados. Conferir grants e políticas usando gate em réplica descartável; testar login, escopo, revogação e cron.
3. Configuração web/API: SYSWORK_DB_ISOLATION=1, SYSWORK_DB_NAME, SYSWORK_DB_SCHEMA, SYSWORK_OPERATION_DB_URL, SYSWORK_IDENTITY_DB_URL, SYSWORK_CONSOLE_DB_URL e SYSWORK_LEAD_DB_URL. Worker usa SYSWORK_WORKER_DB_URL, DB/schema e parâmetros próprios. Se ainda no mesmo Vercel, cron também precisa da URL do worker; processamento inline pós-request desabilitado no modo isolado. Não incluir DATABASE_URL nem DATABASE_ADMIN_URL em processos isolados. Startup recusa identidade SQL incorreta e ausência de URL, sem fallback. Previews não podem usar essas credenciais; RC antigo permanece separado.
4. Validar smoke, integração, e2e, cron, p95/p99, locks, capacidade de conexões, limites de pool e continuidade da sincronização antes de abrir tráfego. Verificar decisões, convite/revogação, recuperação e retenção em homologação. Pool menor por serviço, mas total e pooler precisam ser medidos.
5. Corte de produção depende de revisão independente e janela aprovada. Remover/desabilitar acesso legado depois de confirmar todos os componentes migrados. Rotacionar e revogar a credencial antiga, drenar conexões e comprovar que ela não conecta. Não apenas deixar de usar a URL. Não retroceder silenciosamente ao modo legado; rollback é decisão explícita, com tráfego restrito e credenciais de emergência controladas.
6. Para rotação regular: nova senha por cofre, coordenar atualização e drenagem, validar identidade/permissões e revogar anterior; considerar credenciais temporárias/serviços gerenciados na arquitetura final. A migração não cria senhas, cofre, rede privada ou IAM.

## Checkpoints assinados fora da aplicação

A ferramenta independente security:audit-check continua verificando a cadeia sob role de auditoria de leitura. O modo assinado exige todos os parâmetros:
- SYSWORK_AUDIT_READER_URL — somente no runner de auditoria;
- SYSWORK_AUDIT_DEPLOYMENT_ID — identificador estável e exclusivo do ambiente;
- SYSWORK_AUDIT_PUBLIC_KEY_FILE — PEM Ed25519 fixado independentemente;
- SYSWORK_AUDIT_SIGNING_KEY_FILE — PEM privado Ed25519, somente no runner autorizado.

Com os três parâmetros de assinatura, checkpoint anterior sem assinatura é recusado. A assinatura vincula formato, deployment, schema, instante e pares escopo/seq/hash; lista ordenada de modo canônico, escopos repetidos recusados. Executar npm run security:audit-check -- checkpoint-anterior.json para validar assinatura e prefixos contra o banco e produzir novo envelope. Executar npm run security:checkpoint-verify -- checkpoint.json para verificar offline com chave pública fixada, sem banco ou chave privada. Saída contém metadados e não inclui credenciais ou chaves. Modo legado sem assinatura destina-se à transição/testes, não é evidência de produção.

Provisionar armazenamento externo append-only/WORM, publicação por identidade separada, controle de acesso, chave protegida em KMS/HSM, rotação com histórico de chaves confiáveis, retenção, monitoramento de ausência de checkpoints e alertas de falha. Assinatura sozinha não impede apagar ou reapresentar checkpoint antigo: comparar com o último checkpoint confiável obtido do repositório externo, manter registro de frequência e horário. Modo PEM é um mecanismo de verificação testável, **não** integração real com HSM ou WORM. Não armazenar a chave privada na Vercel, banco ou aplicação.

## Gate e operação

O gate testa funções SECURITY DEFINER permitidas, grants sensíveis incluindo grants por coluna, ausência de heranças, controle de tabelas e políticas restritivas. A suíte injeta regressões deliberadas somente em DB descartável, restabelece permissões e verifica o estado final. Serviços de teste conectam com credenciais temporárias reais; o harness não sobrescreve papéis já habilitados e restaura NOLOGIN após execução. Testes diretos verificam credenciais distintas e que alterações de contexto sem sessão não atravessam tenants. Testes de integração, navegador/cron e restore continuam obrigatórios.

Pendências antes de alegar segurança comparável à de instituição financeira: serviços fisicamente separados, KMS/HSM e rotação integrada, WORM independente, SOC/SIEM, resiliência multizona e DR verificado (RPO/RTO medidos), carga, pentest independente, revisão LGPD/segurança de fornecedores, WebAuthn para step-up crítico e homologação mobile real. As políticas e privilégios reduzem a superfície, mas não substituem essas evidências.
