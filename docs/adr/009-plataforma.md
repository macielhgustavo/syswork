# ADR 009 · Administração e ativação de transportadoras

Base 122df66. Migração 018_platform.sql após a 017. Esta etapa não contrata serviços, gera transações de pagamento ou integra um provedor externo.

## Fronteiras de confiança

**Atualização da migration 030:** a descrição de papel único abaixo é histórica. A API agora usa dois pools no mesmo processo, `syswork_runtime` e `syswork_identity`. A administração de migrations é separada. Ver [operação web](../runbooks/operacao-web.md) e [revisão independente pendente](../rc/ACEITES-P1-WEB.md).

A página /plataforma usa o cookie HttpOnly sw_control, restrito a /api/v1/platform por 30 minutos, com SameSite Strict e Secure em HTTPS. As tabelas de identidades internas são independentes de accounts, memberships e sessions. O login requer senha e código aleatório de uso único de 128 bits, consumido atomicamente. Os códigos só ficam no banco como SHA-256. Senhas usam o mesmo procedimento do produto com bcrypt de custo 12 após SHA-256. Não repassar o cookie do cliente para autenticar o console. As mutações exigem o cabeçalho do cliente, origem permitida e uma chave UUID. Não registrar corpos de login, chaves ou links em telemetria.

Em ambiente autorizado e terminal privado, o mantenedor fornece DATABASE_ADMIN_URL com search_path correto, SYSWORK_OPERATOR e SYSWORK_OPERATOR_PASSWORD por um cofre de segredos e executa `node --import tsx scripts/provision-platform.ts`. Não copiar a URL administrativa para a aplicação. Cada operador recebe 12 códigos para guardar separados da senha. Para substituir um operador, desativar a identidade e revogar suas sessões pelo procedimento de administração de banco antes de provisionar outra. Não existe conta interna padrão na instalação. O ensaio de navegador cria uma identidade descartável exclusivamente no banco de teste.

A chave adicional é uma credencial de posse e pode ser copiada. Para adoção comercial, prever WebAuthn com desafio aleatório de uso único, RP ID e origem verificados, contador, verificação do usuário, credenciais por dispositivo e recuperação com dupla aprovação. Não existe implantação de passkeys nesta versão. O inventário de sessões informa o navegador declarado, não comprova a identidade física do equipamento. A chave de recuperação pessoal precisa ser emitida antes da perda da senha, expira em 90 dias, invalida a anterior e encerra as sessões ao ser usada. Sem chave não há recuperação automática por e-mail.

A API atual usa um único papel PostgreSQL restrito e separa os contextos HTTP no servidor. As tabelas de decisões, contratos, suporte e sugestões usam RLS. Não oferecer acesso SQL direto ao cliente. Antes de produção, revisar o privilégio de leitura das tabelas de autenticação e separar também os papéis de conexão administrativa e operacional. O contador de veículos usa uma função privilegiada de escopo fixo. A migração `025_catalogo_privilegios.sql` revoga o `INSERT` direto do runtime nas tabelas globais de catálogo (`tire_brands`, `tire_models`, `tire_sizes` e `retreaders`), mantendo apenas leitura, e expõe a publicação interna por `publish_catalog_entry`, função `SECURITY DEFINER` com `search_path` fixado no schema da migração e exigência de sessão interna. Manter o search_path da instalação sob controle do proprietário e impedir criação de objetos pelo runtime. A migração inicializa contadores em transação, com bloqueio da tabela de veículos e restauração de FORCE ROW LEVEL SECURITY antes do commit. Planejar uma janela de manutenção para bases grandes.

## Contrato e idempotência

1. Em Planos, inserir faixa, limite de veículos ativos, dias de teste e opção de Intelligence e relatórios. A mensalidade em centavos é opcional. Campo vazio significa preço a definir. Repetir o nome cria versão imutável e não migra contratos automaticamente.
2. Em Transportadoras, cadastrar empresa, primeira filial e responsável. A criação é atômica. A avaliação começa na criação e expira pelo relógio do banco. Sem prazo, a assinatura simulada começa ativa. Empresas anteriores permanecem legadas até associação explícita.
3. A capacidade soma veículos próprios ativos em todas as filiais, incluindo os de unidades suspensas. Um gatilho serializa por organização alterações de saldo, inclusive importações. Exceder o teto desfaz o lote. Alteração de plano exige revisão atual e capacidade suficiente. Suspender encerra as sessões da organização. Reativar exige novo login. Encerramento é terminal. Suspensão da filial encerra apenas suas sessões. Dados já baixados por um cliente offline não podem ser revogados remotamente sem reconexão.
4. O log administrativo armazena operador, instante, razão, resultado sem segredo e impressão do pedido. Repetir o UUID com o mesmo conteúdo devolve o recibo sem emitir outro convite. Reutilizar a chave com outro conteúdo retorna conflito. Se o primeiro link se perder, reemitir ao mesmo endereço. A reemissão expira o anterior. Consultas de diagnóstico sempre exigem novo evento.
5. A futura integração deverá usar identificador externo único por provedor, eventos verificados por assinatura com expiração, deduplicação por ID, atualização por revisão, caixa de saída transacional e reconciliação. Nenhum webhook, pagamento ou cobrança está habilitado.

## Ativação pelo cliente

Entregar o link de 24 horas por canal privado. O responsável aceita no login do cliente, entra com seu e-mail e abre Primeiros passos. Convites da equipe ficam em Equipe. A criação central de nova filial exige administrador ativo da própria empresa. O suporte interno não pode criar uma associação operacional para si em uma organização cadastrada. Novos registros de catálogo solicitados pelo cliente aguardam decisão da Syswork antes de aparecerem no catálogo compartilhado. A fila não altera os registros históricos.

Importar no máximo 100 linhas CSV simples UTF-8, sem cabeçalho, aspas ou separadores nos campos. A prévia valida sintaxe e identificadores no arquivo. O banco verifica conflitos com cadastros existentes e limites ao confirmar. A importação é transacional. Correções de CSV devem ser feitas antes de confirmar um novo lote.

| Lote | Campos em ordem |
|---|---|
| Veículos | Placa, configuração listada na tela, km ou vazio, marca, modelo |
| Pneus novos em estoque | Fogo, marca, modelo, medida do catálogo e custo em reais |

O cliente ajusta o limite de atenção de sulco da filial em milímetros. Em suporte, o administrador pode autorizar de 5 a 120 minutos, com justificativa, e revogar a qualquer momento. O console só obtém contagem de conflitos da filial e indicadores de falha da automação do autorizador. Há registro de cada consulta em ambas as trilhas. Não há personificação, acesso às fichas, comprovantes ou ações em nome do cliente.

## Operação, recuperação e pendências

- O benchmarking externo permanece desativado. Não existe agendamento contínuo garantido na prévia gratuita. Ver [ADR 008](008-fechamento-operacional.md).
- Ações administrativas usam simulação. Sem envio de e-mails, cobrança, cartão, gateway ou cadastro público. Não usar dados reais na homologação.
- O ensaio de restauração inclui operador desativado, plano, contrato e evento administrativo em um clone. Comparar fingerprints e contadores antes de liberar tráfego. Em rollback, bloquear escritas, preservar o dump e restaurar em banco isolado. Não voltar a uma API anterior que ignore contratos ativos ou suspensões.
- Limites atuais incluem a lista de empresas filtrada no navegador, paginação de auditoria em grupos de 25, importação apenas de veículos e pneus novos, controle de elegibilidade de Intelligence e relatórios em conjunto e MFA corporativo ainda sujeito à validação de segurança. A atividade de equipamentos desconectados e a acessibilidade com tecnologia assistiva requerem aceite humano.
- Ver [evidências do navegador](../images/bloco-05-1/README.md).
