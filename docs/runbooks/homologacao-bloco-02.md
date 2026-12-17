# Homologação local · bloco 02

Use uma cópia isolada com dados sintéticos e banco vazio. O APK de homologação tem pacote br.com.syswork.homolog. O aplicativo e o navegador acessam a mesma API em http://127.0.0.1:3000/api/v1. HTTP no APK está liberado somente para o endereço de loopback. Não há ambiente externo provisionado por este roteiro.

## Preparação

Com Node 24, npm, Docker Compose v2 e portas locais 3000, 3101 e 55432 livres, execute na raiz da branch integration/bloco-02. O comando env:init cria um novo .env e recusa sobrescrever outro. O seed de uma instalação antiga pode não incluir o técnico.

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

Em outro terminal, execute `node scripts/check-homologacao.mjs`. O teste usa a senha sintética gerada localmente, abre sessões dos três perfis, consulta a operação e encerra as sessões. Abra http://127.0.0.1:3000 no navegador. A senha é DEMO_PASSWORD do .env local. Não envie o arquivo.

Baixe o [artefato Android de 32c2444](https://github.com/macielhgustavo/syswork/actions/runs/49928319479/artifacts/17061401217), extraia o ZIP e use Android Platform Tools com um aparelho de teste autorizado por USB. Artefatos expiram. Para regenerar, execute o workflow Android na branch de integração do bloco 02.

```sh
adb devices
adb reverse tcp:3000 tcp:3000
adb install -r syswork-preview.apk
```

## Ensaio de aceite pendente no Android

1. Como gestor@rotaazul.example na web, cadastre o condutor de teste, vincule a conta motorista@rotaazul.example, atribua uma placa disponível e publique modelos de pré e pós-viagem. Marque uma falha crítica.
2. No APK entre como motorista, abra Inspeções e confira conta e placa. Retire o redirecionamento com `adb reverse --remove tcp:3000`. Reabra o app dentro da janela offline, responda, fotografe e confira a fila após encerrar o processo. Não limpe o armazenamento.
3. Restaure o redirecionamento. Sincronize duas vezes. Confira uma inspeção e uma ordem, a versão original, a foto autorizada e o bloqueio. Revise na web e atribua a manutenção ao técnico.
4. Como manutencao@rotaazul.example na web, registre entrada, execução e relato. Como gestor, lance custos e conclua. Verifique a disponibilidade, os totais e o histórico. Encerre a viagem e confira a pós-viagem no aplicativo.
5. Repita com acesso à câmera negado, armazenamento cheio, sessão expirada e mudança de filial. Registre aparelho, versão, falhas e capturas sem dados pessoais. Remova o redirecionamento e desative a depuração ao terminar.

## Recuperação

Falhas transacionais revertem inspeção, ocorrência, auditoria e recibo juntos. Se o envio for ambíguo, mantenha o mesmo UUID. Antes de trocar de versão, sincronize e confira todas as filas. Não desinstale o app com registros pendentes.

Para retorno de versão, suspenda escritas e worker, preserve o estado atual e restaure o backup pré-migração em banco separado conforme o [runbook de restauração](backup-restore.md). Preserve também os segredos da instalação. Reconcilie lançamentos e coletas posteriores ao backup antes de qualquer troca. Versões antigas desconhecem os novos papéis e as filas cifradas. Não há downgrade destrutivo automático. O ensaio de CI restaura o esquema atual em banco descartável e compara o conteúdo e os totais, sem simular reversão de produção.
