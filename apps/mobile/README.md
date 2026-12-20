# Syswork Campo · Bloco 5.2

Aplicativo Expo SDK 58 e React Native 0.89 para o pátio e a viagem. A [auditoria e o roteiro de aceite](../../docs/MOBILE-5-2.md) registram os limites da validação.

## Homologação com Android e USB

O artefato **syswork-preview-apk** da PR 9 contém `syswork-preview.apk`. O pacote `br.com.syswork.homolog` usa exclusivamente a API local em `http://127.0.0.1:3000/api/v1`. A configuração Android permite HTTP só nesse endereço de loopback. Não use o artefato de referência visual para operar. Use um aparelho de teste. Uma instalação anterior com assinatura distinta pode impedir atualização. Sincronize as pendências antes de qualquer troca de instalação. Não remova o app nem limpe seus dados com registros pendentes.

Em um checkout limpo de `integration/bloco-05-2`, com Node 24, Docker Compose e Android Platform Tools, execute na raiz. Use uma base local nova, sem credenciais de produção. O inicializador recusa sobrescrever .env.

```sh
npm ci
npm run env:init
docker compose up -d --wait
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

Em outro terminal, conecte um único Android, autorize a depuração USB e confira a saúde do servidor antes de abrir o app.

```sh
curl -fsS http://127.0.0.1:3000/api/v1/health
adb devices
adb reverse tcp:3000 tcp:3000
adb install -r syswork-preview.apk
```

O login de gestão da demonstração é `gestor@rotaazul.example`. Use a senha gerada localmente em DEMO_PASSWORD. Nunca envie o .env. O perfil `motorista@rotaazul.example` usa as escalas criadas pelo gestor. Para testar apenas com a API Nest na porta 3101, use `adb reverse tcp:3000 tcp:3101`. O redirecionamento precisa ser restabelecido depois de desconectar o cabo. Ao terminar, use `adb reverse --remove tcp:3000` e desative a depuração.

## Teste operacional

1. Abra Veículos, selecione RTA1B23 e confira eixos, estepe, sulcos e pressão. Amplie o mapa e simule uma troca. Somente o web confirma rodízios online.
2. Abra Pneus no web, selecione um número de fogo e use **Imprimir etiqueta QR**. No aplicativo, use **Pneus → Ler QR do pneu**. Confirme a identificação antes de aferir. A câmera precisa de autorização e a identificação por QR exige acesso à API.
3. Abra as fichas e a escala online antes de ficar sem rede. Confira rascunhos recuperados e registros na aba Sync. Os conflitos exigem revisão no web. Não repita uma coleta sem conferir a fila.
4. Para desenvolvimento, gere imagens com `npm run assets -w @syswork/mobile`. O workflow Android contém prebuild, ajustes de Fabric e JNI, montagem release, verificação do endereço e teste de interface. O simples empacotamento Hermes não produz um APK.

