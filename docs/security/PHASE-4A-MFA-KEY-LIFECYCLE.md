# Fase 4A — ciclo de vida das chaves de MFA

## Escopo e estado

Implementação da integração HTTPS com **HashiCorp Vault Transit**, para MFA
TOTP, sobre a Fase 3. PR em homologação de código; não provisiona Vault,
licença, HSM, rede privada, ambiente ou credenciais. Não é certificação
bancária. O teste de protocolo usa simulador TLS com chaves efêmeras;
homologação de um Vault real, revisão independente e teste de disponibilidade
são obrigatórios antes de ativar. O padrão continua legado por compatibilidade.

| Modo | Novos registros | Leitura |
| --- | --- | --- |
| legacy (padrão) | AES-256-GCM v1, chave dedicada | apenas v1 |
| transit-transition | Vault Transit v2 | v1 com chave antiga, v2 via Vault |
| transit | Vault Transit v2 | somente v2; presença da chave antiga é erro |

Os envelopes v2 carregam a versão da chave retornada pelo Vault (não
corresponde à versão da inscrição do usuário). Usar uma chave Transit
**aes256-gcm96, derived=true, convergent_encryption=false, exportable=false,
allow_plaintext_backup=false, deletion_allowed=false**. O contexto derivado
liga o envelope ao identificador fixo do ambiente, nome da chave, UUID do
ator e UUID de inscrição. O contexto não é segredo; restringir acesso aos
logs do Vault por conter identificadores pseudônimos. TLS 1.2+, validação
da cadeia e do hostname, sem redirecionamento, timeout total de 3 segundos,
resposta limitada e sem logging de payload/credencial. O servidor não
aceita URL, nome de chave ou parâmetros de rede fornecidos por usuário.
Indisponibilidade do Vault recusa operações TOTP afetadas com 503;
não cai para criptografia local, não aceita código não verificado, não
reseta contador e não desabilita MFA. Passkeys e códigos de recuperação
pré-existentes continuam sujeitos aos controles da Fase 2/3, sem depender
da descriptografia TOTP. Startup do modo Transit faz round-trip
criptográfico, verifica recusa de contexto incorreto, e repete o round-trip.

## Provisionamento autorizado, primeiro em homologação

1. Instância gerenciada ou cluster HA de Vault em rede privada, TLS
   verificável, proteção de armazenamento, autenticação de workload (Vault
   Agent/identidade federada), auditoria habilitada com proteção própria.
   Revisar políticas, auto-unseal/KMS ou HSM e backup/restore do Vault com a
   equipe responsável. Não usar token root, token estático no código,
   chave compartilhada entre ambientes ou servidor em modo dev.
2. Habilitar Transit no mount `transit/` e criar chave exclusiva de MFA por
   ambiente com os parâmetros acima. Só a identidade administrativa
   independente pode criar, configurar, rotacionar ou aposentar versões da
   chave. A identidade da aplicação tem somente update em
   `transit/encrypt/NOME` e `transit/decrypt/NOME`, sem permissão de create,
   export, keys, rotate, backup, rewrap, sudo ou gestão de token. A identidade
   de manutenção tem update em rewrap e, somente durante migração v1 ou
   verificação de leitura, encrypt/decrypt conforme necessário. Separar
   tokens e trilhas de auditoria. Nunca colocar tokens na linha de comando.
3. Montar arquivo absoluto privado (0600/0400), legível pela identidade do
   processo e renovado/substituído atomicamente pelo Vault Agent; o cliente
   lê o token a cada operação, sem incorporar segredo em imagem/ZIP. Para
   CA de infraestrutura privada, configurar certificado CA por arquivo
   separado, nunca desativar TLS. Configurar tempo de expiração/renovação e
   alarmes de falha do agente fora da aplicação. Validar revogação real de
   token antigo, indisponibilidade, p95/p99 e limites de conexões. O
   arquivo exige sistema POSIX; não assumir que Vercel oferece esse mount.
4. Antes de migrar, backup separado do banco e restore testado em conjunto
   com o Vault e as chaves antigas. Aplicar 038 por conta de migração; papel
   `syswork_mfa_rotator` nasce NOLOGIN, sem heranças e com grants de coluna
   somente para ator/versão/ciphertext em `account_mfa` e
   `security_recovery_grants`. Não lê senha, código de recuperação, contador,
   sessão etc. É um papel sensível: quem controla o ciphertext e o cofre
   pode tentar substituir um fator. Habilitar somente em janela aprovada,
   com revisão de duas pessoas e monitoramento; revogar ao encerrar.
5. Implantar todos os processos de identidade em `transit-transition`:
   `SYSWORK_MFA_CRYPTO_MODE`, `SYSWORK_MFA_DEPLOYMENT_ID` (fixo e exclusivo),
   `SYSWORK_MFA_VAULT_URL` (somente origem HTTPS), `SYSWORK_MFA_VAULT_KEY`,
   `SYSWORK_MFA_VAULT_TOKEN_FILE`, opcional
   `SYSWORK_MFA_VAULT_CA_FILE` e a chave v1 existente
   `SYSWORK_MFA_KEY` **somente para leitura**. Validar login, cadastro,
   recuperação, step-up, passkey e mobile. Drenar instâncias legadas antes
   de permitir novos registros v2: implantação mista com escritores v1
   ou leitores incapazes de v2 não é segura. Não retroceder ao binário v1.
6. Runner independente, sem URLs administrativas/runtime, recebe a
   própria `SYSWORK_MFA_ROTATION_DB_URL`, `SYSWORK_DB_NAME`,
   `SYSWORK_DB_SCHEMA` e configuração Transit; para migração inicial
   transition com chave v1 protegida; para rewrap normal transit estrito.
   Nome do banco, schema, login real e ausência de poderes administrativos
   são verificados. Conexões externas exigem TLS verificado. Definir
   `SYSWORK_MFA_ROTATION_MIN_VERSION` com a versão real aprovada
   (inicialmente 1), não um valor adivinhado.

   - `npm run security:mfa-rotate -- plan`: inventário de versões, apenas
     leitura, sem abrir segredos. Retorna código não zero se há pendência.
   - `npm run security:mfa-rotate -- apply`: exige também
     `SYSWORK_MFA_ROTATE_CONFIRM` igual ao nome do banco. Migra v1 via
     decrypt/encrypt; versões Transit antigas via endpoint rewrap, sem
     retornar plaintext ao runner. Atualiza apenas ciphertext, com CAS
     por ator + versão de inscrição + ciphertext anterior. Não altera
     estado de inscrição, contador, códigos ou sessões. Não mantém locks
     durante solicitações ao cofre. Parcial/resumível; conflitos ou falhas
     tornam a execução não aprovada. Relatório agregado, sem IDs/segredos.
   - `npm run security:mfa-rotate -- verify`: snapshot de leitura, abre
     cada envelope no contexto correto, confirma versão mínima; saída
     não contém segredo. Exige zero falhas/atrasados e verificações
     independentes. Um apply verde NÃO substitui verify: novas inscrições
     e recuperação podem concorrer durante a varredura.

7. Na janela final, suspender temporariamente cadastros/recuperações e
   qualquer escritor que possa copiar envelope antigo. Repetir apply e
   verify até convergir incluindo os pendentes. Validar restore de
   histórico/backup, sessões, fluxos reais e disponibilidade. Só então
   habilitar `transit` e retirar `SYSWORK_MFA_KEY` das instâncias.
   Manter chave v1 antiga no armazenamento de recuperação autorizado
   conforme retenção de backups; apagar somente com evidência de que os
   backups que ainda precisam dela expiraram, ou remediação aprovada.
   Desabilitar LOGIN da role de manutenção e revogar token/conexões.
8. Para rotação regular no Vault: operador independente rotaciona a chave
   Transit para versão nova; escritores passam a usar a versão corrente.
   Runner rewrap + verify, confirma por evidência externa e restore, e
   aprova alteração de min_decryption_version somente após convergência
   e revisão da retenção. A revogação do acesso às versões e a destruição
   são decisões administrativas distintas. Em comprometimento da chave
   ou segredo TOTP, recriptografar não invalida segredo já exfiltrado:
   exigir reenrollment/novo fator e revogação das sessões por plano de
   resposta a incidentes, sem depender apenas desta ferramenta.
9. Arquivar relatórios agregados, configuração/políticas versionadas e
   resultados de restore e revisão, fora do banco, sob controle separado.
   Nunca guardar material criptográfico, payload ou token em logs.

## Limites e próximos incrementos

- O runner confia no Vault e na seleção independente do ambiente; pode
  abrir TOTP para verify e durante migração v1. Seu privilégio temporário
  deve ser tratado como privilegiado; não é garantia contra operador
  malicioso. O aplicativo também precisa de plaintext TOTP em memória
  durante a validação. A integração não é um HSM real ou prova de FIPS.
- O launcher local reduz credenciais herdadas pelo worker e pelo proxy
  Web; serviços no mesmo usuário/host ainda podem ler arquivos uns dos
  outros. A implantação serverless conjunta continua tendo fronteiras
  físicas insuficientes. Não afirmar segregação completa.
- Foto/CNH continuam com dependência legada de PHOTO_SIGNING_KEY;
  separar assinatura de links, criptografia de CNH e índice estável
  exige migração dedicada de registros/índices. Não trocar essa chave
  indiscriminadamente. Planejado para próximo incremento.
- Checkpoints da Fase 3 continuam assinados via PEM; falta chave em HSM
  independente, publicação WORM, rejeição de rollback/freshness por
  observador externo, SIEM e política de retenção. DR/HA real, testes de
  carga, pentest, homologação mobile e validação de fornecedores pendentes.
- Referências primárias: [Vault Transit API](https://developer.hashicorp.com/vault/api-docs/secret/transit),
  [Vault rewrap](https://developer.hashicorp.com/vault/tutorials/encryption-as-a-service/eaas-transit-rewrap),
  [OWASP Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html),
  [NIST SP 800-57 Part 1](https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final).
