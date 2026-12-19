# Operação e recuperação • minuta para o responsável técnico

## Ambientes

| Ambiente | Dados e credenciais | Procedimento |
|---|---|---|
| Desenvolvimento | Compose descartável, .env local ignorado | README, sem conectar cliente |
| CI | Banco aleatório por execução, senhas e códigos temporários | npm test, test:e2e, test:vercel e db:restore-drill |
| Preview | Schema e usuário exclusivos no banco de testes, autenticação Vercel, dados sintéticos | Validar SHA e variáveis por branch antes de qualquer escrita |
| Produção | Fora da autorização | Nenhuma promoção, migration ou cópia de segredo |

### Verificar o 503

Em 19/12/2026, com acesso protegido à Vercel, a prévia 5.4 retornou 503 em health, ID 3e44422b-ecee-4804-85e5-3b555c72b0dd. As variáveis de preview estavam limitadas às branches 03 e 04. O manipulador retorna 503 antes de iniciar o Nest quando DATABASE_URL ou PHOTO_SIGNING_KEY estão ausentes.

1. A configuração nova limita APP_ORIGIN, APP_MODE, SYSWORK_DB_SCHEMA e os três segredos DATABASE_URL, PHOTO_SIGNING_KEY e CRON_SECRET ao alvo Preview da integration/bloco-05-4. Não configurar DATABASE_ADMIN_URL. Não publicar links de convite nem desabilitar proteção.
2. Neon de testes neon-fuchsia-car, branch syswork-homolog-b03, banco syswork_homolog. O proprietário criou o schema sw_rc54 com acesso restrito. Nas 20 migrações, substituíram-se somente a referência de papel syswork_runtime por syswork_rc54 e on schema public por on schema sw_rc54. Cada arquivo foi executado com search_path local exclusivo em transação própria, registrando o SHA-256 do original em schema_versions. Os 20 registros conferem. Não executar o migrador padrão ou seed neste banco compartilhado.
3. Conexão direta com TLS verify-full, limite de três conexões por instância e statement_timeout de 10 s no papel. A inicialização verifica ambiente e referência Git da prévia, banco e papel, sem CREATE no schema, sem USAGE no schema anterior, sem superusuário, criação de bancos ou papéis e sem BYPASSRLS. Em incidente, parar escritas da prévia e desativar o login exclusivo com autorização, preservando evidência e dados. Não apontar a versão anterior para este papel. Reverter apenas para build compatível testado ou manter acesso bloqueado até correção. Nenhuma reversão automática de DDL.
4. Reimplantar somente a prévia após verificar o destino. Com sessão Vercel autorizada, conferir GET /api/v1/health → 200 e status ok, spec e versão. Sem sessão do produto, testar 401 em recurso protegido, origem estranha 403, cron sem autorização 401. Executar a jornada sintética da RC, conferir isolamento entre filiais, arquivo e suspensão. Health verifica conectividade, a jornada verifica schema e permissões.
5. 302 pede sessão de proteção. Em 503 buscar x-request-id nos logs restritos da função. stage=config indica presença das duas configurações mínimas, runtime exige conferir conexão, role, schema e inicialização, proxy exige verificar o processo Nest local. Não exportar variáveis, corpos, URLs de convite, cookies ou erros brutos. Se não houver ID investigar gateway e build. Evitar reenvio de mutação sem consultar o recibo.

### Operação diária e incidentes

O responsável do turno testa leitura e escrita sintética no ambiente de teste antes da abertura. Na operação acompanhada, registrar disponibilidade, atraso da última avaliação, conflitos, pendências e tentativas por filial sem conteúdo pessoal. Comparar idade da fila com o turno. Pelo menos no início e fim do turno verificar falhas em bi_jobs e outbox, estado das concessões e divergências de custos. Nenhum monitor externo foi provisionado.

- Para fila interrompida, preservar IDs, recibos e dados locais. Verificar vencimento da concessão e a projeção antes de reprocessar pelo fluxo autorizado. Falha repetida ou permanente exige diagnóstico antes de nova tentativa. Nunca apagar o evento para limpar o painel. A projeção excel_mock não envia dados a um Excel remoto.
- Worker contínuo local, processamento curto após determinadas mutações e cron 06 UTC são diferentes. O drain limita a 20 rodadas com janela de início de 20 s, mais varreduras. Em [Hobby](https://vercel.com/docs/cron-jobs/usage-and-pricing) o cron é diário sem garantia do minuto. Não prometer 15 minutos. [Neon Free](https://neon.com/pricing) lista 100 CU-h por projeto/mês. Consultas contínuas podem consumir a franquia. Verificar plano, autorização de uso comercial, custos e execução efetiva. Na prévia usar avaliação sob demanda e conferência humana. Para cadência menor exigir worker monitorado em infraestrutura aprovada.
- P0 de segurança, perda ou inconsistência financeira. Suspender escrita afetada, registrar horário e identificador, preservar evidências e chamar liderança e privacidade. Isolar acesso, verificar alcance por empresa e filial, reconciliar e repetir o teste antes de retomar com duas pessoas. Registrar linha do tempo, lacuna, causa e ação preventiva. P1 operacional exige contingência manual numerada e conferência antes da digitação única posterior.

### Banco, backup e rollback

Meta proposta de RPO 24 h e RTO 4 h, condicionada à aceitação do risco de redigitação. Se o cliente não tolerar um turno perdido, bloquear entrada até haver histórico contínuo recuperável. Planejar backup diário cifrado em destino isolado, controle de restauração por dupla e exercício mensal. O script local não cifra. Nenhum agendamento contratado. Registros ainda no aparelho exigem reconciliação separada.

1. Antes de migration registrar SHA, schema_versions, tamanho, contagens e instante de corte. Em Compose usar npm run db:backup -- /destino/novo.dump em volume protegido. Para ambiente gerenciado exigir backup do provedor e teste independente. Conferir catálogo com pg_restore --list e digest. Preservar papeis e chaves por mecanismo separado.
2. Restaurar em banco novo com extensões e papéis verificados, pg_restore --exit-on-error --single-transaction, sem sobrescrever a origem. Verificar RLS, vínculos, hashes e integridade de vidas, saldos, anexos, contatos, sessões e criação de novas ordens. Revogar sessões e convites inválidos antes de eventual retorno.
3. Em demo usar npm run db:restore-drill, ou SYSWORK_NATIVE_PG=1 com cliente 17 local. A ferramenta cria e remove dois clones, exige banco local syswork e falha em tabela não inventariada. Conferir diferenças após o corte pelos recibos. Autorizar troca de destino somente após validação independente.
4. Esta integração não tem DDL adicional à 5.3. Em falha interromper promoção, preservar fila nativa, manter branch anterior para comparação e preferir correção progressiva. Reverter binário apenas se compatível com schema, filas e regras do período. Não reabrir indiscriminadamente a versão com perda de fila. Nunca desfazer migrations em uso ou apagar decisões.
