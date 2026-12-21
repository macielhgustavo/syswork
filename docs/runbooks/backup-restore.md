# Backup e recuperação
O banco contém dados operacionais, snapshots, hashes de senha, sessões, recibos idempotentes e fotos. Trate o arquivo como segredo. O procedimento local usa os binários da mesma imagem PostgreSQL 17 do Compose.

## Gerar e validar
Execute `npm run db:backup -- /diretorio-privado/syswork-AAAAMMDD.dump`. O script usa pg_dump em formato custom, máscara 077, publicação sem sobrescrever e validação do catálogo do dump. Em produção, exigir destino criptografado fora da máquina, política de retenção, alarme de falha e ensaios periódicos. Um snapshot no mesmo volume do banco não cobre perda do host.

Para cifrar diretamente na saída do Compose, importe apenas a chave pública de recuperação e valide seu fingerprint por canal independente. Defina `SYSWORK_BACKUP_RECIPIENT` com os 40 caracteres hexadecimais e execute `npm run db:backup -- /volume-protegido/syswork-AAAAMMDD.dump.gpg`. O script exige o fingerprint e a extensão juntos. O volume deve suportar hard links. Não há upload nem agendamento implícito.

No ambiente isolado com a chave privada, use `set -o pipefail` e `gpg --decrypt arquivo.dump.gpg | pg_restore --list` para verificar integridade e catálogo. Repita com `pg_restore --exit-on-error --single-transaction --dbname BASE_ISOLADA` para restaurar, descartando o destino se qualquer etapa falhar. Registrar a data do último evento recuperado e o tempo até a reconciliação. Acionar plantão quando a cópia ou a validação falhar.

## Ensaiar em isolamento
Execute `npm run db:restore-drill` após o seed. O comando tira snapshot da demo, restaura em uma origem exclusiva do ensaio, inclui uma imagem, um conserto de R$ 14 ajustado para R$ 15 por outra pessoa, um conflito de KM e registros sintéticos de retenção e processamento nessa cópia e gera um novo dump. Restaura outra base vazia e compara hashes ordenados de registros e bytes nas 80 tabelas. Confere subtotais das ordens, vidas dos pneus, R$ 1 de compensação em competência posterior, histórico de CPK e soma dos lançamentos por vida contra o saldo efetivo de R$ 15 adicionais.

Valida ainda permissões de identidade, escopo dos pneus e invisibilidade dos bloqueios de retenção sob o papel de negócio. As bases temporárias recebem nomes aleatórios. O script remove somente as bases criadas pela própria execução e seu arquivo temporário privado. A saída informa contagens e duração medida. Compare ambientes e tamanhos antes de estimar tempo de recuperação. Restaurações podem reintroduzir dados já expurgados: reaplicar restrições e revisar retenção após recuperação.

O backup contém dados criptografados ou em claro conforme o ambiente; a janela sugerida de retenção de backups é de 30 dias fora do escopo do motor SQL, sujeita à aprovação de infraestrutura. A restauração exige proprietário com `BYPASSRLS` ou superusuário para que as funções de expurgo atravessem tabelas com RLS forçada; o runtime permanece sem esses atributos.

## Recuperação operacional
1. Identificar horário e alcance do incidente, preservar logs redigidos, bloquear writes e suspender o worker. Guardar snapshot da origem antes de qualquer intervenção.
2. Provisionar um cluster isolado da mesma versão principal, com proprietário apto a executar as funções acima e papéis `syswork_runtime` e `syswork_identity` sem BYPASSRLS. Em cluster novo usar credenciais novas. Restaurar em base **vazia** com `pg_restore --exit-on-error --single-transaction --dbname BASE_ISOLADA arquivo.dump`. Os papéis dos GRANTs devem existir antes da restauração.
3. Comparar schema_versions, contagens, totais, vínculos compostos, abertura de foto, PDF e permissões usando duas contas de teste. Conferir outbox, recibos e projeção externa por ID e versão. Manter o worker desligado durante reconciliação. Tornar sessões e convites anteriores inválidos com autorização operacional.
4. Registrar o ponto restaurado e as alterações posteriores que exigem recuperação. Aprovar troca de endpoint, reabrir tráfego e só então retomar o worker. Registrar responsável, horário, smoke test e conciliação. Preservar a origem para retorno.
5. Em rollback de aplicação, retornar ao binário compatível com o schema atual. Aplicar correções de banco em migration nova. Mudanças destrutivas e rollback de dados exigem backup testado e aprovação específica.

RPO de 24 h e RTO de 4 h são metas propostas pelo PRD. O ensaio local não mede perda máxima em produção. PITR, retenção e agendamento dependem da infraestrutura de hospedagem.

> **Web Enterprise:** com as migrations 033–035, o ensaio cobre 83 tabelas, incluindo MFA, passkeys e desafios. Confere a decifragem de um fator sintético, os códigos restantes e o contador da passkey. A chave do ensaio é descartável; o teste não comprova a recuperação da chave do ambiente. Antes da reabertura, reconciliar fatores, revogações e códigos consumidos após o snapshot e invalidar sessões e desafios antigos.
