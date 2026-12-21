# Fase 4B — CNH, anexos e continuidade de auditoria

Implementação sobre 4A. A aprovação exige homologação externa; **não há
provisionamento de cofre, HSM, bucket, identidade, alertas ou ambiente real
nesta PR**. Nenhuma migração em base do piloto/produção. A integração usa
PostgreSQL descartável, credenciais sintéticas e simulação das respostas do
AWS CLI; não comprova configuração, disponibilidade ou retenção reais na AWS.

## 1. Chaves separadas e menor privilégio

Antes, PHOTO_SIGNING_KEY era uma raiz compartilhada para a assinatura de
fotos, cifragem de CNH e seu índice. Agora cada finalidade tem um keyring
distinto; rejeita-se reutilização de material entre finalidades/versões.
O modo v2 utiliza:
- AES-256-GCM com IV aleatório 96 bits, tag 128 bits e AAD canônico contendo
  ambiente, tenant, filial, motorista e versão de chave.
- HMAC-SHA256 independente, índice cego ligado a ambiente, tenant, filial
  e versão (sem ID do motorista para permitir unicidade dentro da filial).
  Continua revelando igualdade no mesmo escopo/chave, e o sufixo de quatro
  dígitos permanece por requisito operacional; não é anonimização.
- HMAC-SHA256 independente para link de anexo, ligado ao ambiente, tenant,
  filial, sessão, ordem, foto, prazo e versão. A autorização de recurso e a
  sessão viva continuam obrigatórias. Links expiram em até 60 s.
- Chaves distintas por ambiente e finalidade. Não distribuir por .env,
  chat, imagem do container ou logs. Arquivos privados absolutos 0400/0600
  em mounts POSIX de um secret manager, com atualização atômica. Formato
  JSON com campos active (ID) e keys (mapa ID → 64 hex minúsculos gerados
  aleatoriamente, 32 bytes). Máximo 8 versões por finalidade; nunca
  reutilizar ID com material diferente. Sem mount, formato inválido ou
  material repetido o serviço recusa a operação; não faz fallback.

| Modo | Escrita | Leitura/validação |
| --- | --- | --- |
| legacy (padrão de compatibilidade) | v1 | v1 |
| transition | v2 | v1/v2 e índices de todas as versões fornecidas |
| strict | v2 | somente v2; recusa a chave compartilhada |

A migração 039 revoga SELECT do ciphertext de CNH das identidades
runtime, operation e worker, concede somente colunas necessárias e cria
syswork_cnh_rotator NOLOGIN, NOINHERIT, NOBYPASSRLS, sem poder
administrativo, sem acesso a nomes, sessões, senhas ou auditoria; pode
alterar apenas ciphertext e fingerprint com formato v2, e não pode
reescrever CNH anonimizada. A API recebe chaves locais em memória para
cifrar; isso **não equivale a KMS não exportável**: comprometer o processo
e obter a base por outro caminho ainda ameaça os dados. Separação física
do cifrador, envelope por HSM/KMS e identidade de workload são próximos
passos; o modo não deve ser habilitado em um host que não ofereça mounts
privados (não pressupor suporte na Vercel).

O índice único PostgreSQL continua cobrindo cada fingerprint. Para
unicidade entre versões, a API e o rotator serializam por tenant/filial
com o mesmo advisory lock transacional, verificam todos os índices
conhecidos, recusam índice desconhecido e detectam duplicatas antes da
escrita. A criação de perfil e a rotação usam a mesma ordem de locks.
Atualizações sem CNH não leem nem reescrevem sua cifra. A verificação
cobre os escritores implementados; acesso direto privilegiado ao banco
não é um escritor autorizado. Não criar novos escritores sem o protocolo.
A procura completa por filial deve ser testada com o volume real e
concorrência p95/p99; otimização para alta cardinalidade ainda necessária.

## 2. Cutover seguro e rotação

1. Em homologação isolada, gerar backup testado do banco, cópia protegida
   das versões de chave e runbook de recuperação. Provisionar secret store
   independente, identificar dados legados e validar os leitores. Aprovar
   janela de manutenção com duas pessoas. A migração 039 é incompatível
   com a versão antiga da API (que fazia SELECT *); parar/drenar escritores
   legados antes de aplicar 039 e atualizar API. Não reverter o binário
   antigo. Não habilitar nenhum escritor v1 após a primeira gravação v2.
2. Montar os três rings e o identificador fixo e exclusivo de deployment
   em todos os processos API, modo transition, mantendo PHOTO_SIGNING_KEY
   exclusivamente para validação/migração do legado. Testar emissão de
   link novo, acesso autorizado, expiração, isolamento, dupla criação e
   operações sem alteração documental. Manter relógios sincronizados. A
   transição só deve começar quando TODOS os escritores estiverem prontos.
3. Runner temporário distinto, sem credencial de runtime/admin, habilitar
   o login syswork_cnh_rotator com autenticação e trilha independentes.
   Configurar SYSWORK_CNH_ROTATION_DB_URL, SYSWORK_DB_NAME,
   SYSWORK_DB_SCHEMA, SYSWORK_DOCUMENT_CRYPTO_MODE=transition,
   SYSWORK_DOCUMENT_DEPLOYMENT_ID, os dois mounts CNH e a chave antiga;
   não montar o ring de foto nem passar a credencial do rotator à API.
   Conexão externa com TLS verificado. Executar:

   ```sh
   npm run security:cnh-rotate -- plan
   # Somente após revisão da janela; confirmar o nome exato do banco
   npm run security:cnh-rotate -- apply
   npm run security:cnh-rotate -- verify
   ```

   Para apply, fornecer SYSWORK_CNH_ROTATE_CONFIRM igual ao nome aprovado.
   Plan é inventário de formato e versões, retorna status 1 enquanto houver
   necessidade de trabalho; verify autentica cifras, sufixo, índice e
   contexto e detecta duplicatas; somente ready=true/status 0 é sucesso.
   Apply usa compare-and-swap por registro, cifra e índice, preserva versão
   de negócio e sufixo. Conflitos, chaves ausentes, formatos inválidos ou
   linhas inconsistentes exigem reconciliação; não fabricar documentos ou
   limpar registros para passar a validação. Não há saída de CNH, UUID ou
   ciphertext no relatório do runner. Acesso rotator é sensível e pode
   danificar registros se combinado com chave; registrar e revisar janela.
4. Depois de verify em snapshot consistente, drenar links v1 (>=65 s),
   confirmar que não existem escritores v1, passar API/runners para strict
   e remover PHOTO_SIGNING_KEY de todos os runtimes. Verificar novamente
   com strict, revogar login de manutenção e encerrar janela. Guardar chave
   antiga fora do runtime conforme retenção do backup; não apagar antes
   de comprovar restauração/retenção. Evitar downgrade se houver v2.
5. Em rotação posterior, distribuir a nova chave como conhecida a todos os
   nós ANTES de torná-la ativa em qualquer nó. Confirmar configuração
   uniforme, ativar a nova versão, migrar e verificar, aguardar expiração
   de links antigos e só então remover versões anteriores dos runtimes.
   Preservar a capacidade de restauração autorizada e testar falhas de
   rotação, indisponibilidade e perda de chave. Nunca sobrescrever um ID.

## 3. Cadeia externa de evidência e arquivo WORM

Preserva o verificador Ed25519 v1 e adiciona envelope v2: deployment,
sequence monotônico, hash SHA-256 do envelope anterior, keyId, snapshot
canônico e assinatura Ed25519. O coletor valida a cadeia local de selos
no PostgreSQL em transação REPEATABLE READ READ ONLY e confirma a posição
e hash exatos de cada escopo do checkpoint anterior. O monitor verifica
assinaturas, sequência, monotonicidade do tempo e dos escopos, hash
anterior, idade e uma âncora previamente confiável. A chave de assinatura
fica somente no coletor; o monitor usa pins públicos independentes.
Assinatura isolada não detecta truncamento: persistir o último par
sequence/digest verificado e aprovado fora do PostgreSQL, bucket e
identidade do coletor. Nunca reconstruir a âncora a partir de dados que
se pretende verificar. Genesis (seq=0, hash zero de 64 hex) exige aceite
formal inicial; se houver v1 em produção, verificar o último checkpoint
histórico preservado e comparar com a base antes de criar genesis v2.

O adaptador AWS CLI v2 publica um objeto de nome imutável por sequência,
via PUT condicional If-None-Match: *, checksum SHA256 e Object Lock
COMPLIANCE. Confirma version ID, retention e conteúdo por GET específico;
inventário rejeita versões extras/marcadores de deleção/lacunas/objetos
fora do formato. Antes de confiar, deve-se configurar bucket de conta
independente, versionamento, Object Lock e retenção aprovados, políticas
IAM/bucket impondo escrita condicional e retenção COMPLIANCE mínima,
proibição de DELETE e criação de marcadores, acesso público bloqueado,
TLS, criptografia KMS gerenciada separadamente, logs e alertas em conta
distinta. Não conceder PutObject ao monitor. Não permitir identidade da
API no bucket. Política deve proteger também contra sobreposição por
outra identidade; negar bypass/remoção do controle e mudanças de
lifecycle/retention por publicadores. Verificar manualmente e testar
política real com credenciais não administrativas antes do go-live.

Configurar somente no runner independente (credenciais AWS temporárias
fornecidas pela identidade de workload; AWS CLI v2 atualizado):
- SYSWORK_AUDIT_DEPLOYMENT_ID: ID estável, exclusivo (minúsculo).
- SYSWORK_AUDIT_BUCKET, REGION, BUCKET_OWNER, PREFIX (todos com prefixo
  SYSWORK_AUDIT_), RETENTION_DAYS (política aprovada) e MAX_AGE_SECONDS
  (SLA aprovado, maior que o intervalo de coleta).
- SYSWORK_AUDIT_PUBLIC_RING_FILE: JSON objeto ID → PEM público Ed25519,
  pins de versões aprovadas. SYSWORK_AUDIT_ANCHOR_FILE: JSON objeto com
  sequence (inteiro) e digest (64 hex); mount confiável independente.
- Somente no coletor: SYSWORK_AUDIT_READER_URL (login próprio, membro
  apenas do syswork_audit_reader), SYSWORK_AUDIT_DB_NAME, SYSWORK_AUDIT_DB_SCHEMA,
  SYSWORK_AUDIT_SIGNING_KEY_ID, SYSWORK_AUDIT_SIGNING_KEY_FILE (PEM privado
  em mount POSIX privado). Não enviar chave via stdout; mover para
  assinatura não exportável em etapa posterior. O runner verify recusa
  a presença de chave privada e credencial do banco.

```sh
npm run security:audit-archive -- publish
npm run security:audit-archive -- verify
```

Saída de sucesso contém metadados/âncora, não o snapshot completo. Monitor
deve enviar status não zero, atraso, falha de publicação, troca de chave,
desvio de relógio e regressão ao SIEM/on-call independente. Depois de
verificar e preservar a âncora, avançá-la por procedimento controlado;
não manter genesis como âncora operacional. Colisão/timeout de PUT é
falha (não sobrescrever); investigar o arquivo já criado e confirmar
readback/continuidade antes de retomar. Guardar chaves públicas antigas
durante retenção; adicionar pin antes de rodar nova chave privada. Se a
retenção vencer, a verificação da versão afetada recusa continuidade.
A política de arquivamento e avanço de âncora precisa ser planejada para
o volume: inventário de toda a cadeia, resposta limitada, no máximo
1000 novos registros por verificação; sem paginação parcial aceita. Testar
em ambiente real, incluindo renovação de retenção, ciclo de expiração,
falha de região, restauração, alertas e tempo de execução. Sem agendamento
ou SIEM configurados, a rotina não executa sozinha.

Referências técnicas (consultar na homologação): OWASP Key Management
Cheat Sheet; AWS S3 Conditional Writes e Object Lock.

## 4. Atualização de dependência detectada pelo gate

Durante o CI desta fase, npm audit bloqueou a árvore mobile por
GHSA-rwwr-mcmf-whxp (CVE-2026-124078), plist anterior a 5.0.1. A tentativa
de atualizar diretamente para 5.0.1 revelou incompatibilidade real de
interop ESM/CommonJS com simple-plist na instalação limpa. O override
específico redireciona a dependência XML de simple-plist para
@expo/plist 0.10.2 (fork já utilizado pelo próprio SDK Expo), removendo
o pacote plist vulnerável do lockfile sem downgrade do SDK e sem bypass
do scanner. O parser binário de simple-plist permanece seu existente
bplist-parser, não a implementação afetada. O retorno XML com dicionários
sem protótipo é preservado. Teste confirma a identidade/versão do pacote
efetivamente resolvido pelo consumidor, round-trip XML, leitura de
.xccurrentversion e carregamento Xcode. Validar instalação limpa,
npm audit e Expo config; teste nativo Android/iOS em dispositivo e
cadeia completa de build seguem exigidos para lançamento. Remover
override após atualização upstream compatível e verificada.

Uma auditoria após instalação limpa também detectou GHSA-f763-mv98-7rv9
na dependência transitiva mysql2 do Prisma. Syswork usa PostgreSQL, não
MySQL, mas a ferramenta de desenvolvimento permanece na árvore. O
override mysql2 3.27.0 evita a versão afetada e preserva Prisma 7.10.1;
o teste verifica a versão realmente resolvida e o carregamento do driver.
Não há teste de conexão MySQL, pois esse banco não integra a aplicação.
