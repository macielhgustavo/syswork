# Homologação local · Bloco 03

Use a branch integration/bloco-03 em instalação isolada, Node 24 e PostgreSQL local do Compose. O app de teste acessa http://127.0.0.1:3000/api/v1 por USB, no mesmo servidor web. Não há infraestrutura de homologação pública. O workflow Android desta branch configura o destino de teste. Não use builds avulsos sem verificar EXPO_PUBLIC_API_URL.

## Preparação

Use env:init apenas na primeira instalação. Nunca substitua segredos de uma base existente. Antes da evolução faça backup verificável e sincronize os aparelhos. O comando db:seed é exclusivo para a base sintética.

```sh
npm ci
npm run env:init
docker compose up -d --wait
npm run db:generate
npm run db:migrate
npm run db:seed
npm run build
node scripts/start.mjs homologacao
```

Em outro terminal execute `node scripts/check-homologacao.mjs`. O teste valida quatro perfis e as permissões do painel financeiro. Use o artefato syswork-preview-apk do workflow Android da branch. Após descompactar, confirme o identificador br.com.syswork.homolog e a assinatura. Com Android Platform Tools e um aparelho de teste autorizado, execute os comandos abaixo.

```sh
adb devices
adb reverse tcp:3000 tcp:3000
adb install -r syswork-preview.apk
```

## Aceite em aberto

1. Execute o [ensaio de campo do Bloco 02](homologacao-bloco-02.md#ensaio-de-aceite-pendente-no-android) com este APK. Não desinstale ou limpe dados com fila pendente.
2. No mapa compare os seis modelos, duplos e estepes com as posições da API. Teste toque, TalkBack, fontes ampliadas e vibração desativada. Na web teste setas, Enter, zoom, arraste, centralização e cancelamento. Antes de confirmar um rodízio, altere a versão em outro dispositivo e verifique o conflito.
3. Em Campo, com vínculo ativo, registre tanque cheio, parcial e cheio com fotos diferentes. Interrompa a conexão, encerre o processo e reinicie. Restaure o túnel e sincronize duas vezes. Confira três eventos e o acesso privado. Concilie pela web e recalcule o intervalo conforme a ADR 006.
4. Crie depósito, filtro e fornecedor. Solicite quatro unidades, aprove com outra conta, receba duas e confira o saldo. Reserve uma unidade para manutenção e confronte saídas concorrentes com o disponível. Consuma a reserva e confira o custo da ordem. Complete o recebimento.
5. Registre modelo, Android, memória, latência, consumo de bateria e falhas. Remova o túnel com `adb reverse --remove tcp:3000`. Desative a depuração USB.

## Recuperação

Interrompa novas operações e preserve backups anterior e posterior, mídia, segredos e filas. O erro de comando reverte o conjunto da transação. Para reenvio ambíguo reutilize a mesma chave. Não tente reverter removendo tabelas em uso. Execute `npm run db:restore-drill` na demonstração isolada para ensaiar dump, restauração, verificação de hashes e consistência dos custos. Para voltar ao Bloco 02 restaure a cópia pré-013 em banco separado com código 306b1c1, verifique os vínculos e reconcilie a diferença de eventos antes de qualquer troca. O app anterior não reconhece a nova fila de combustível. Não efetue downgrade com registros locais pendentes.
