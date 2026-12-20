# Syswork Campo · aceite do Bloco 5.4

**Estado local** — lógica da fila validada em Node. O aparelho físico continua pendente. Conferir no relatório da RC os resultados externos do [workflow Android](../../.github/workflows/android-apk.yml). A execução local não tinha adb nem emulador.

## Diagnóstico do emulador da RC.2

No checkout de integração c0cfac7, o APK passou na verificação de assinatura e endpoint. Em duas tentativas do job Android 50551150857, o Pixel Launcher tomou o foco durante o login. Os dois campos ficaram incompletos. O teste agora encerra o processo do launcher somente diante do diálogo identificado em emulador, verifica e-mail e comprimento da entrada mascarada antes de enviar e limita as tentativas. ANR do Syswork e diálogos desconhecidos continuam sendo falhas. Nenhuma mudança de binário para este ajuste.

## Evidências e limites

Na base 5183918, `git diff b815fb1..5183918 -- apps/mobile packages/contracts packages/domain` mostrou mudança apenas em contracts/platform.ts. O APK histórico do [5.2](../MOBILE-5-2.md) antecede as correções de armazenamento abaixo. Não usar esse APK para homologar a RC. O contrato de POST de leituras no controlador frota retorna o UUID do alvo em caso de sucesso ou o UUID do conflito gravado. Inspeção e abastecimento devolvem o UUID do novo registro. A API aplica a chave de mutação no servidor. A validação local do formato do recibo não comprova sozinha a persistência.

| Risco | Observado em dados sintéticos | Critério após correção |
|---|---|---|
| P0 · perda de acesso a leituras | Com dois registros, ausência simultânea de ponteiro e slot 0 produziu fila vazia mesmo com o slot 1 íntegro. | A leitura falha se restar qualquer um dos quatro fragmentos sem ponteiro. Escrita e envio bloqueados. Nunca adivinhar o lote vigente. |
| P0 · perda após migração | A leitura por chave em protected-store consultava AsyncStorage quando a linha SQLite faltava, mesmo com réplica SQLite disponível. | Consultar legado somente na ausência completa do lote SQLite. O teste reabre lotes 1 → 2 → 3 e verifica o conteúdo da réplica atual após retirar o original. |
| P1 · baixa sem confirmação válida | Um recibo de conflito com ID “?” removeu ambas as leituras na reprodução. | Exigir UUID antes da baixa para todos os tipos. Manter o identificador original e registrar falha para reenvio. |
| P1 · artefato incorreto | A PR para 5.3 não disparava o workflow Android e a seleção manual de 5.4 usava a URL pública. | PR interna 5.4 para 5.3 com alteração nativa usa loopback. Verificar pacote de homologação e URL no bundle antes de disponibilizar o APK. |

Reprodução local em Node 24.24.0 com `node --import tsx --test tests/mobile.test.ts`. Antes das correções, os dois primeiros testes de regressão falharam e 14 passaram. Após incluir também a migração, 17 de 17 passaram. ESLint nos arquivos alterados e `npm run typecheck --workspace @syswork/mobile` passaram. YAML lido com js-yaml, comandos validados por bash -n. Os testes em memória exercitam a lógica de seleção, serialização, falha de gravação, reenvio, autorização e QR. Não executam a camada nativa de SQLite, SecureStore ou câmera.

Também foi executado expo export --platform android com origem de loopback na instalação limpa. O empacotamento Hermes concluiu em um bundle de 3,3 MB. Esse artefato intermediário não comprova instalação ou assinatura de APK.

## Operação e contingência

1. Obter do job da PR o artefato syswork-preview-apk. Registrar SHA da PR e do checkout testado, execução, SHA-256 e verificação de assinatura. Seguir o [roteiro USB](../../apps/mobile/README.md) usando esta branch e apenas PostgreSQL descartável.
2. Desconectar o túnel depois de abrir a ficha. Aferir, confirmar a gravação, encerrar o processo e abrir novamente. Conferir a pendência e o banco sem alteração. Reconectar e sincronizar. Repetir a desconexão e reconexão, conferir a fila e exigir exatamente uma nova aferição no banco pelo identificador e horário originais. O [smoke](../../scripts/android-smoke.py) cobre encerramento e duas reconexões do túnel com contagem SQL. Repetir em rede móvel física com evidência separada.
3. Repetir após troca de unidade e revogação. A pendência da unidade anterior não pode migrar para a atual. Em modo offline há janela de até quatro horas limitada pela validade da sessão. A revalidação em primeiro plano não é um serviço contínuo. O QR exige rede. Para rodízio efetivo usar a aplicação web online.
4. Diante de fila ilegível, interromper novas coletas no dispositivo, preservar a instalação e encaminhar ao suporte o horário, versão e quantidade esperada. Não apagar dados, reinstalar, fazer downgrade, copiar a chave ou escolher um slot manualmente. Reconciliar no servidor antes de decidir por nova coleta com autorização do gestor. A perda completa de todos os fragmentos ou da chave local não é recuperável por esta alteração. A restauração do servidor não recupera registros nunca sincronizados.
5. Antes do piloto, ensaiar atualização sobre fila antiga, armazenamento cheio, energia interrompida durante a gravação, expiração prolongada, câmera negada e retomada, etiqueta sob sol, TalkBack, uso com luvas, bateria e memória em uma jornada. Registrar resultados por modelo e versão do Android sem fotografar dados reais.
