# Syswork Android · Mobile Apex

Base de trabalho `integration/live` em `d2febf9`. O APK anterior do [build 50728505664](https://github.com/macielhgustavo/syswork/actions/runs/50728505664) foi compilado em `4e9b0c9`. Entre esse commit e a base só mudaram o workflow do emulador e o script de validação da entrada. A [auditoria em Android 14](https://github.com/macielhgustavo/syswork/actions/runs/50732993148) usa o APK Live original para entrada e uma compilação do mesmo código mobile com loopback para tarefas autenticadas.

## 1. Auditoria

| Área | Problema observado | Critério para conferir a mudança |
|---|---|---|
| Entrada | Marca pouco visível sobre fundo escuro e faixas de sulcos decorativas | Marca legível nos dois temas, teclado avança à senha e a recuperação usa a chave da conta |
| Pátio | Havia contagem de críticos sem abrir a placa responsável | A prioridade leva ao prontuário pelo ID retornado pelo servidor |
| Busca | Informações financeiras se repetiam na lista de pneus | Fogo, placa, posição e condição entram antes dos detalhes |
| Mapa | Placa duplicada e grande bloco de metadados empurravam o estepe para baixo | O mapa usa o espaço da antiga barra de abas e a camada selecionada tem unidade |
| Aferição | Os três desenhos não respondiam ao toque e a aferição individual não tinha conferência resumida | Cada faixa foca um campo, com revisão antes do único comando de gravação |
| Ficha | Histórico longo sempre expandido e apenas o sulco mínimo em destaque | Três sulcos da vida atual, pressão, última data e histórico sob demanda |
| Campo | Voltar podia trocar a aba em vez de retornar à escala | Voltar encerra o formulário e mantém o mecanismo anterior de rascunho |
| Envios | Fila vazia exibia botão de envio inativo e descarte concorria com a ação principal | Ação de envio só com itens, descarte em opções com confirmação e conflitos em seção distinta |
| Ajustes | Sessões e detalhes técnicos ocupavam a tela continuamente | Conta e filial, sessões e versão ficam expansíveis |

## 2. Direção de arte

A proposta A usa composição técnica com alinhamento por eixos e medições tabulares. A B explora fotografia de frota, espaço livre e marca em alto contraste. A C coloca as ações e exceções da filial no primeiro plano. A combinação mantém B na entrada, C no pátio e A no diagnóstico. A fotografia e a matriz de pontos vêm dos arquivos oficiais do projeto, sem alteração do site.

## 3. Reconstrução

O tema inicia claro quando não existe preferência. A chave `syswork.appearance.v1` e os dados da sessão são mantidos. As cores ficam em `theme.ts`, os elementos de composição e movimento em `craft.tsx` e os controles de formulário em `components.tsx`. A pilha raiz mantém a busca e o veículo sob os detalhes. Motoristas entram em Campo. Os demais perfis usam as permissões do domínio e a concessão nativa vigente.

As prioridades vêm de `/frota/summary`, com até cinco pneus críticos ordenados pelo menor sulco. “Sem aferição” indica um pneu montado sem medição da vida atual. A busca usa o limite real de 200 itens por consulta. É possível refinar o resultado por placa ou fogo. Não há inferência de vencimento por data. A regra de atenção da filial vem do campo `level` da API. Durante o preenchimento, o alerta usa apenas o mínimo legal disponível no domínio. A leitura de 1,6 mm não está abaixo desse mínimo.

O desenho conserva `arrange`, `chassis`, `tread` e as medidas de `vehicle-art`. A camada de pressão não atribui criticidade a um valor sem referência. A cor de condição está associada ao sulco. Seleção por eixo e posição complementa o toque no desenho. A simulação de rodízio permanece local.

## 4. Operação e segurança

1. Abra a ficha e a escala online antes de trabalhar sem conexão. O QR precisa confirmar o ativo na API.
2. Confira placa, fogo, posição, sulcos e pressão antes de salvar. O envio é assíncrono. A próxima posição exige um toque e mantém a ordem da montagem.
3. Uma gravação local só recebe a confirmação visual do servidor após recibo válido e baixa da mutação correspondente. Conflitos exigem revisão. Fila vazia por si só não prova que o gestor resolveu um conflito.
4. Em caso de erro da fila, não apague dados nem reinstale. Preserve o aparelho, a conta e a unidade. Verifique a fila e reconcilie no servidor com o gestor.
5. Para atualizar o Live, confira `br.com.syswork.live`, versão 5 e o certificado. Use a instalação por cima da anterior. Se o Android recusar, interrompa a instalação. Nunca force downgrade ou desinstale para resolver uma assinatura diferente.

O APK destina-se exclusivamente à prévia externa de testes. A assinatura do template Expo usada no Live serve para compatibilidade de homologação. Não deve ser usada como identidade de distribuição de produção. A compilação de bancada é exclusiva do emulador, com outro pacote e API local.

## 5. Verificação reproduzível

- Na raiz, execute `npm ci`, `npm run test:unit`, `npm run lint` e `npm run typecheck -w @syswork/mobile`.
- `.github/workflows/apex.yml` gera os APKs e valida endereço HTTPS, SHA, pacote e assinatura do Live. O arquivo `commit.txt` identifica a revisão compilada.
- `.github/workflows/apex-device.yml` procura um build ancestral com as mesmas fontes Android e dependências. O teste compara certificados, instala com `adb install -r` e verifica os temas. Os testes autenticados usam o Nest e o PostgreSQL descartáveis, com credencial efêmera gerada no runner.
- Os testes dependem da retenção dos artefatos históricos indicados no workflow. Se expirarem, preserve os APKs originais e confirme a proveniência antes de substituir as referências. Nunca use o APK candidato como referência anterior.
- Para desempenho, compare o estado de abertura registrado por `am start -W`, a memória de `dumpsys meminfo` e os quadros de `dumpsys gfxinfo`. A primeira Activity desenhada não equivale a dados de operação prontos. O AVD usa renderização por software e tempos de automação incluem esperas de UI.
- Homologação em Samsung, leitura de etiqueta física sob sol, TalkBack, luvas, vibração e consumo de bateria durante o turno dependem de ensaios com aparelho.
