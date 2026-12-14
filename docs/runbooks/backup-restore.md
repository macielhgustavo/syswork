# Backup e recuperação
O banco contém dados operacionais, snapshots, hashes de senha, sessões, recibos idempotentes e fotos. Trate o arquivo como segredo. O procedimento local usa os binários da mesma imagem PostgreSQL 17 do Compose.

## Gerar e validar
Execute `npm run db:backup -- /diretorio-privado/syswork-AAAAMMDD.dump`. O script usa pg_dump em formato custom, máscara 077, publicação sem sobrescrever e validação do catálogo do dump. Em produção, exigir destino criptografado fora da máquina, política de retenção, alarme de falha e ensaios periódicos. Um snapshot no mesmo volume do banco não cobre perda do host.

## Ensaiar em isolamento
Execute `npm run db:restore-drill` após o seed. O comando tira snapshot da demo, restaura em uma origem exclusiva do ensaio, inclui uma imagem, um conserto aprovado e um conflito de KM sintéticos nessa cópia e gera um novo dump. Restaura outra base vazia, compara hashes ordenados de registros e bytes nas 39 tabelas, confere subtotais das ordens e vidas dos pneus e verifica que a projeção financeira da vida inclui exatamente os R$ 15 do ensaio. As bases temporárias recebem nomes aleatórios. O script remove somente as bases criadas pela própria execução e seu arquivo temporário privado. A saída informa contagens e duração medida. Compare ambientes e tamanhos antes de estimar tempo de recuperação.

## Recuperação operacional
1. Identificar horário e alcance do incidente, preservar logs redigidos, bloquear writes e suspender o worker. Guardar snapshot da origem antes de qualquer intervenção.
2. Provisionar um cluster isolado da mesma versão principal, com proprietário e papel syswork_runtime sem BYPASSRLS. Em cluster novo usar credenciais novas. Restaurar em base **vazia** com `pg_restore --exit-on-error --single-transaction --dbname BASE_ISOLADA arquivo.dump`. A role referenciada pelos GRANTs deve existir.
3. Comparar schema_versions, contagens, totais, vínculos compostos, abertura de foto, PDF e permissões usando duas contas de teste. Conferir outbox, recibos e projeção externa por ID e versão. Manter o worker desligado durante reconciliação. Tornar sessões e convites anteriores inválidos com autorização operacional.
4. Registrar o ponto restaurado e as alterações posteriores que exigem recuperação. Aprovar troca de endpoint, reabrir tráfego e só então retomar o worker. Registrar responsável, horário, smoke test e conciliação. Preservar a origem para retorno.
5. Em rollback de aplicação, retornar ao binário compatível com o schema atual. Aplicar correções de banco em migration nova. Mudanças destrutivas e rollback de dados exigem backup testado e aprovação específica.

RPO de 24 h e RTO de 4 h são metas propostas pelo PRD. O ensaio local não mede perda máxima em produção. PITR, retenção e agendamento dependem da infraestrutura de hospedagem.
