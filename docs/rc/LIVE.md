# Syswork Live · ensaio privado

Usar exclusivamente integration/live no Preview do projeto syswork. A raiz é a gestão, /site é a apresentação e /plataforma é o console de dados sintéticos. O acesso da Vercel vem antes da sessão Syswork. Jamais colocar credenciais, cookies ou chaves de automação no APK, Git, parâmetros da API ou logs.

O pacote br.com.syswork.live usa o domínio estável da branch e recusa tráfego HTTP. Os apelidos são resolvidos no cliente, com o mesmo contrato de senha, escopo e sessão dos formulários convencionais. O console exige uma senha separada e códigos de uso único, fornecidos por canal privado. Novos códigos exigem o operador autorizado do banco. Não restaurar códigos já consumidos.

## Isolamento e atualização

O banco syswork_live fica na branch Neon syswork-live-isolated. O schema public é exclusivo desse banco. O servidor aceita somente syswork_live_api, sem privilégios de criação, superusuário ou exceção de RLS. APP_MODE=demo, SYSWORK_DB_SCHEMA=public, NEXT_PUBLIC_SYSWORK_LIVE=1, APP_ORIGIN igual à origem HTTPS da branch. DATABASE_URL com sslmode=verify-full, PHOTO_SIGNING_KEY de 32 bytes em hexadecimal e CRON_SECRET são variáveis sensíveis exclusivas da branch. Nenhuma conexão administrativa na Vercel.

Não executar o seed ou o migrador local em deploys. O mantenedor aplica as migrações em ordem, conferindo os hashes dos arquivos originais e substituindo o identificador de papel syswork_runtime por syswork_live_api apenas na execução. Preservar a separação das transações de extensões de enum. A carga sintética inicial exige credenciais previamente protegidas e banco vazio. Não há endpoint de reinicialização.

## Recuperação sob controle do proprietário

1. Antes de restaurar, obter aprovação explícita, conferir origem, banco e período disponível no Neon. Interromper se não existir um ponto recuperável ou se exigir cobrança. Registrar a revisão e a contagem de dados. Preservar o banco atual.
2. Em Neon, Branches, criar uma branch filha de syswork-live-isolated no instante desejado. Para voltar ao estado inicial, escolher o ponto após a carga e a conferência dos documentos sintéticos e antes das operações do proprietário. Usar apenas syswork_live. Nunca selecionar main ou o ambiente da RC.3.
3. Em sessão administrativa privada no clone, invalidar sessões e códigos antigos, convites e chaves de recuperação, emitir novos códigos e conferir as 20 versões, RLS, papéis, documentos e os lançamentos. Preservar a chave das fotos e o hash de cada senha atual. Não recuperar senhas revogadas. Verificar as referências e pendências da fila antes da reabertura.
4. Só depois da aprovação, apontar DATABASE_URL sensível da branch Preview integration/live ao clone usando a conta limitada. Refazer o Preview com o mesmo SHA. Validar health, negação sem sessão, login, gravação e leitura em nova sessão. Em falha, voltar à conexão anterior pelo gestor de segredos e refazer o Preview. Não excluir nenhum banco.
5. Fora da retenção do provedor, reconstruir em um banco novo com carga sintética e aprovação explícita. Essa reconstrução não recupera operações posteriores.

O cron de produção não comprova execução no Preview. Conferir a fila e os alertas no ambiente de ensaio. Não reutilizar o segredo da produção. O teste físico Android inclui desligar a rede após autenticação, gravar uma aferição, reconectar por dados móveis, verificar no histórico web e confirmar no Android uma leitura nova de hodômetro feita na gestão.

## Android e alertas

No APK Live, tocar em Acesso privado da Vercel. O aplicativo abre a página de autenticação da Vercel no WebView do Android. Usar a opção de e-mail da conta autorizada. Após a resposta de saúde, voltar ao aplicativo e entrar com a conta Syswork. A validação da Vercel é independente da sessão de frota. Pode ser renovada em Configurações. Depois de sair do Syswork, Esquecer acesso da Vercel limpa o armazenamento de navegação do APK. Evitar aparelhos compartilhados.

O Live dá oportunidade de execução às regras de alerta após login e consulta do resumo autenticados. O worker reaproveita o bloqueio transacional e o agendamento de 15 minutos por destinatário. Sem tráfego, não há garantia de execução periódica. O cron e a proteção de produção permanecem inalterados.
