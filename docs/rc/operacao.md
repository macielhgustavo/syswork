# Operação e recuperação • minuta para o responsável técnico

## Ambientes

| Ambiente | Dados e credenciais | Procedimento |
|---|---|---|
| Desenvolvimento | Compose descartável, .env local ignorado | README, sem conectar cliente |
| CI | Banco aleatório por execução, senhas e códigos temporários | npm test, test:e2e, test:vercel e db:restore-drill |
| Preview | Projeto e banco exclusivos, autenticação Vercel, dados sintéticos | Validar SHA e variáveis por branch antes de qualquer escrita |
| Produção | Fora da autorização | Nenhuma promoção, migration ou cópia de segredo |

### Verificar o 503

Nas duas branches 5.3 e 5.4, GET de /api/v1/health sem sessão retornou 302 de proteção. O escopo Vercel conectado não lista syswork e devolveu 403 ao consultar o deployment no time gustavos-projects-99423559. Nenhuma conexão Neon identificada. Não inferir que o banco usado é o Supabase do guia histórico, nem aplicar aquele bootstrap.

1. Proprietário conecta ao projeto syswork uma conta autorizada no time correto e identifica o banco gratuito e isolado. Em Settings → Environment Variables usar exclusivamente Preview e a branch integration/bloco-05-4. Conferir Node 24, raiz apps/web, arquivos externos do monorepo e comando do vercel.json. Não disponibilizar DATABASE_ADMIN_URL ao runtime.
2. Em estação administrativa, antes da troca, confirmar host, banco, schema e backup. Usar conexão direta do proprietário no schema autorizado com APP_DB_PASSWORD privado para a criação inicial. Executar npm run db:migrate e comparar schema_versions com 001–020. A criação do papel é por cluster. Não modificar papel compartilhado. Usar seed apenas em instância demonstrativa vazia e descartável. Provisionar console por scripts/provision-platform.ts em terminal privado conforme ADR 009.
3. DATABASE_URL deve conectar via TLS verificado ao banco de homologação como syswork_runtime sem superusuário ou BYPASSRLS, com search_path do schema privado. SYSWORK_DB_SCHEMA deve coincidir com current_schema(). Usar pooler compatível, verificar restrições de sessão e timeout na role. Pool Vercel de três conexões por instância. PHOTO_SIGNING_KEY contém 32 bytes aleatórios em hexadecimal próprios do ambiente. Manter estável nas reimplantações. Definir APP_ORIGIN com origem HTTPS exata da prévia e CRON_SECRET exclusivo. Não definir SYSWORK_INDEX=1. Não copiar senha demo para o build.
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
