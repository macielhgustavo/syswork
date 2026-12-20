# Site comercial · Bloco 5.3

## Como avaliar

Na branch `integration/bloco-05-3`, use Node 24 e uma base local descartável. Em um checkout limpo, execute `npm ci`, `npm run env:init`, `docker compose up -d --wait`, `npm run db:generate`, `npm run db:migrate`, `npm run db:seed` e `npm run dev`. Não use dados reais nos testes.

- Em `/site`, alterne Pneus, Frota e Campo. Selecione um dos seis veículos, compare os sulcos e amplie o Intelligence. A demonstração não pede credenciais, não lê a frota do visitante e não escreve movimentações.
- Em `/site/contato`, escolha demonstração ou contato comercial. Use um endereço sintético no teste. O sucesso depende da resposta da API.
- Em `/plataforma`, use uma sessão interna da Syswork e abra **Comercial**. A permissão é da equipe interna ativa e a consulta é auditada. Cada página contém até 20 pedidos. O teste automatizado usa a conta e o código temporários gerados pela suíte.
- A raiz `/` mantém o aplicativo, o login, os convites e os links antigos. O login inclui um link para o site. A prévia não muda a rota inicial dos usuários autenticados.
- `node scripts/site-preview.mjs` produz `artifacts/Syswork-5.3.html` a partir dos componentes React. A cópia local incorpora a fonte, as imagens e o mapa. A política de conteúdo proíbe conexões e o botão de envio está desativado. Ela não serve para validar persistência.

## Integração e isolamento

A base 40ffe4f e a main dab0014 divergiam em uma correção exclusiva da main. A integração 151b79b trouxe a aprovação por outro responsável, o aviso em Custos, a migração 019, o proxy e a cobertura de regressão. Não houve conflito. A árvore resultante coincidiu com a composição calculada pelo Git. No proxy local o endereço é obtido do socket. O Nest local, ligado a 127.0.0.1, confia no proxy de loopback. Na Vercel mantém a configuração de um salto. Ao introduzir outro balanceador, revisar a cadeia antes de confiar em endereços encaminhados.

A migração aditiva 020 cria uma tabela independente de clientes e filiais. Não confere acesso aos dados das transportadoras. A aplicação usa SQL parametrizado, RLS forçada, validação estrita, permissão de inserção só nas colunas necessárias e política de leitura condicionada a internal_session(). O console grava na auditoria a identidade interna e a página consultada, sem replicar os dados do contato. Não há envio automático de e-mail, CRM, rastreador externo ou publicação de preços.

O POST público `/api/v1/platform/demonstrations` exige cabeçalho de aplicação, valida origem quando fornecida, aceita corpo de até 4 KiB e exige consentimento afirmativo. O campo isca deve permanecer vazio. Limites por janela de dez minutos são 12 tentativas por IP e 5 por e-mail. A combinação de dia UTC, e-mail normalizado, empresa e assunto tem impressão digital única. O primeiro pedido prevalece mesmo sob concorrência. Repetições válidas têm a mesma confirmação e não indicam se já existia um pedido. Um pedido com a mesma chave no dia não atualiza o nome ou a faixa de frota. A proteção reduz spam, mas não verifica a titularidade do e-mail.

Consentimento site-1 registrado junto do horário de recebimento. Texto aprovado tecnicamente para teste: “Autorizo a Syswork a guardar estes dados e entrar em contato por e-mail para atender a esta solicitação.” Validar o aviso de privacidade, o prazo de retenção, o canal de atendimento e o processo de correção e eliminação antes de coletar dados reais. Nenhuma rotina apaga contatos automaticamente.

Para recuar a aplicação, usar a versão compatível com 019, desabilitar a entrada comercial e preservar 020 e seus registros. Não reverter políticas de aprovação, não remover tabelas e não reescrever migrations aplicadas. O ensaio de restauração do CI usa PostgreSQL descartável.

## Direção de arte

Os [três estudos locais](images/bloco-05-3/estudos.html) usam a mesma marca e tipografia. Abra o arquivo após instalar as dependências.

| Proposta | Ponto forte | Decisão |
| --- | --- | --- |
| A · Estrada | Proximidade da cabine, espaço para o título e contraste ao entardecer | A imagem acompanha o contexto de campo. Isolada, explica menos sobre a escala da operação. |
| B · Intelligence | Leitura direta da ferramenta, boa densidade no desktop | A captura fica na explicação de CPK, com ampliação para telas estreitas. |
| C · Comboio | A frota em movimento identifica o setor antes da leitura | Abertura escolhida. A imagem ocupa a tela, com diagnóstico sintético ligado ao mapa por um atalho. |

O primeiro ciclo ajustou o recorte do comboio e o contraste da transição da imagem. O segundo reposicionou o diagnóstico e reorganizou a ordem do mapa no celular. O terceiro reviu os alvos de toque em 320 px, a ampliação do Intelligence, o retorno ao diagnóstico e a recuperação do formulário. A navegação não avança sozinha. Motion trata deslocamento e barras de sulco. CSS cuida das entradas e desativa animações para redução de movimento. GSAP foi dispensado porque não há sequência que exija outra linha do tempo.

Os sulcos usam décimos de milímetro, o limite do domínio e uma faixa de atenção demonstrativa de 5 mm. A pressão é uma leitura sintética, sem classificação por pressão recomendada. Os 13 conjuntos de amostras atendem até a carreta de três eixos com estepe. A interface pública usa positionsOf, arrange, chassis, paints e tread, sem montar o componente autenticado ou consultar históricos privados.

## Materiais

As três fotografias são distribuídas localmente em WebP sob a [licença Pexels](https://www.pexels.com/license/). Foram redimensionadas e reenquadradas para a composição. Não representam clientes, parceiros ou endosso de fabricantes.

| Arquivo | Origem |
| --- | --- |
| estrada.webp | [Quintin Gellar · 2199293](https://www.pexels.com/photo/white-volvo-semi-truck-on-side-of-road-2199293/) |
| cabine.webp | [Jon Champaigne · 40650628](https://www.pexels.com/photo/white-semi-truck-driving-at-dusk-on-highway-40650628/) |
| frota.webp | [Ahmet Polat · 5410923](https://www.pexels.com/photo/a-trailer-truck-on-the-road-5410923/) |
| intelligence.webp | [Captura do próprio Syswork](images/bloco-04/intelligence-1440.png), Chromium e PostgreSQL com dados sintéticos |
| campo.webp | Captura 02-patio da [execução Android 14](https://github.com/macielhgustavo/syswork/actions/runs/50345176627), homologação com dados sintéticos |
| syswork.webp e mapa | Logo oficial do projeto e desenho paramétrico compartilhado da plataforma |
| Geist e Lucide | Fonte Geist sob SIL OFL 1.1 e ícones sob as [licenças Lucide](https://lucide.dev/license), conforme pacotes instalados |

## Verificação e publicação

O build gera HTML estático para as duas rotas públicas. A indexação requer explicitamente SYSWORK_INDEX=1, SYSWORK_SITE_ORIGIN com origem HTTPS e build de produção. Previews Vercel continuam bloqueadas. Sem autorização, o HTML traz noindex e nofollow, o sitemap fica vazio e robots.txt bloqueia rastreamento. Esses controles não protegem informações confidenciais. Não inserir dados reais nas capturas. A imagem Open Graph usa a origem oficial somente quando habilitada.

Executar lint, build com typecheck, conferência OpenAPI, testes de integração, E2E nos dois modos e restauração. O CI publica capturas de 320, 390, 820 e 1440 px. As métricas de navegação e bytes de recursos são medidas pontuais de Chromium contra servidor local, com imagens carregadas para as capturas. Não equivalem a dados de campo ou a uma avaliação completa de acessibilidade.

A homologação física do Android permanece pendente. A revisão comercial e visual pelo proprietário deve anteceder a próxima etapa.
