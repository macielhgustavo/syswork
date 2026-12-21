# Syswork RC.4 · Web Excellence

Revisão web na [PR 14](https://github.com/macielhgustavo/syswork/pull/14), sobre 20cb04f da [PR 13](https://github.com/macielhgustavo/syswork/pull/13). O aceite visual cabe ao proprietário. A homologação externa está pendente. Permanecem os limites de segurança, recuperação, filas e aceite físico da [RC.3](RC3.md), da [RC.4](RC4.md) e da [auditoria](auditoria.md).

## Decisões e ciclos

1. Diagnóstico e reconstrução. Renderização da referência com dados sintéticos. A proposta A de precisão de engenharia favoreceu leitura por eixo, valores e origem de movimento. A B de inteligência operacional priorizou o risco que pede investigação. A C de produto corporativo contemporâneo reduziu ruído em navegação, tabelas e acesso. Escolha de B na Central, A em mapa e perfil, C nas superfícies de trabalho. Prioridade alta e esforço médio para diagnóstico e busca. Risco maior em permissões, memória financeira e rodízio. Mantidos os contratos e as confirmações. O primeiro ensaio expôs deslocamento da ilustração na troca de camada.
2. Composição e interação. Novas renderizações do mapa e das rotas autenticadas. A explicação de camada passou para baixo do desenho. O teste de estabilidade voltou a passar sem alteração do critério. Filtros de página, listas e atalhos dão acesso às pendências com baixo risco. Consultas de histórico só começam após 100 ms de seleção estável. A leitura corrente permanece imediata.
3. Auditoria e correções. Repetição com motorista, viagem, inspeção, ordem, recebimento, abastecimento e custos sintéticos. Ajuste da largura de cabeçalhos após observar quebras em tablet. Correção do agrupamento mensal que o executivo rejeitava com HTTP 422. Relatórios com série mensal mantêm essa dimensão. Repetição do retorno ao mapa, comparação, navegação por teclado, exportação e galeria pública.

## Matriz de revisão

Capturas por largura CSS de 1440, 768 e 390 px em Chromium. Tema escuro na Central. Contas de gestor, administrador e operador da plataforma. A coluna de revisão indica intervenção na superfície específica. Elementos compartilhados também mudam nas páginas preservadas.

| Superfície | Revisão | O que verificar na galeria e no produto |
|---|---|---|
| Login | Pontual | Hierarquia de acesso, marca, erro e recuperação sem reaproveitar segredos |
| Central clara e escura | Profunda | Prioridade, condição de montagem, custos e link para o ativo |
| Busca e navegação | Profunda | Ctrl/Cmd+K, placa, fogo, Enter, recolhimento e retorno |
| Veículos | Profunda | Desenhos, lista compacta, situação do hodômetro, busca recuperável |
| Mapa | Profunda e funcional | Camadas, eixo, foco, contraste, atalhos e estabilidade |
| Comparação e prévia de rodízio | Profunda | Posições de origem e destino, evidência disponível e cancelamento |
| Pneus | Pontual | Filtro de condição e número de fogo |
| Perfil | Profunda | Condição, vida, seleção de eventos, aferições e evolução |
| CPK | Pontual | Memória da filial por carcaça e acesso pelo Intelligence |
| Intelligence | Profunda e funcional | Indicador, barras por placa, diferenças entre períodos, link e retorno |
| Relatórios | Funcional | Ordem por coluna dentro da página e primeira coluna fixa |
| Motoristas | Pontual | Filtro de vencimento da CNH |
| Inspeções | Pontual | Contagem do trabalho a realizar e histórico |
| Manutenção | Pontual | Recorte de ordens vencidas, agenda e prioridade |
| Abastecimentos | Pontual | Busca e recorte de pendências |
| Estoque | Pontual | Materiais abaixo do mínimo |
| Compras | Pontual | Recebimentos em aberto |
| Custos | Funcional | Filtro, ordenação, subtotal da seleção e decisão explícita |
| Alertas | Funcional | Recorte por prioridade e explicação da regra |
| Sincronização | Pontual | Conectividade, fila e conflitos |
| Equipe, primeiros passos e segurança | Preservadas | Controles de acesso, importação e sessões sensíveis |
| Console de transportadoras | Pontual | Totais, consulta e contexto de conta |
| Planos, catálogo, auditoria e comercial | Preservadas | Separação de funções e formulários em contexto próprio |
| Site | Profunda na demonstração | Seis geometrias, três etapas e capturas ampliáveis da versão web |
| Contato | Preservada | Consentimento, validação e envio só na aplicação conectada |

## Evidência e limites

- Comparar [referência](https://github.com/macielhgustavo/syswork/actions/runs/50584631784) e [segundo ciclo](https://github.com/macielhgustavo/syswork/actions/runs/50629583751) com o registro MEDICAO de tests/browser/atlas.spec.ts. A rota percorre as seções da filial e dispara 30 seleções antes de contar recursos. Foram 59 e 29 requisições à API no percurso em cada configuração. A mediana entre clique sintético e próximo quadro passou de 17,3 para 17,1 ms no teste comum. JS decodificado passou de 1.504.312 para 1.517.130 bytes nesse ciclo. O valor da ponta deve ser lido no CI da PR. O total inclui outras rotas. Uma execução não prova taxa de quadros sustentada ou tempo humano economizado.
- Na Central, conferir TX-0105. Pela busca abrir a mesma unidade. Em RTA1B23 conferir o eixo, comparar TX-0105 e TX-0103 e cancelar o rodízio antes de gravar. No executivo escolher 30 dias, comparar e abrir a placa. Voltar deve recuperar o filtro. A comparação consulta a janela anterior de mesma duração mediante solicitação. Diferença é atual menos anterior. Percentuais usam pontos percentuais. Ausência não equivale a zero. Acima da primeira página anterior, filtrar uma placa.
- A memória acumulada usa a filial ativa independentemente da janela analítica. A tabela ordena a página atual. Os limites de comparabilidade, cobertura e critérios de alertas constam da RC.4. A sessão e o servidor continuam determinando acesso. A prévia portátil usa recortes sintéticos em leitura, sem autenticação, envio, persistência, sincronização real ou garantia de cobertura para filtros arbitrários.
- Reproduzir em ambiente isolado com as dependências do lockfile e PostgreSQL local descartável. Executar npm run build, npm test, npm run test:e2e e npm run test:vercel. CAPTURE_DOCS=1 habilita capturas. A última modalidade usa o adaptador local. Consultar o job verify na revisão exata, incluindo o ensaio de restauração. Não há evidência de validação física ou de todos os navegadores e combinações de papel.

## Homologação externa futura

1. Obter autorização de segurança específica e confirmar gratuidade, proprietário e isolamento do projeto e da branch. Enquanto a restrição existir, manter a revisão local. Não alterar a RC.3, suas credenciais, aliases ou bancos.
2. Usar um banco descartável independente, sem dados de clientes. Verificar origem, escopo e custo antes de utilizar qualquer cópia de testes existente. Provisionar identidades novas pelo responsável autorizado. Separar conta de migração e papel restrito da aplicação. Conferir políticas de filial e empresa.
3. Validar o destino antes de aplicar somente migrações do repositório e seed sintético. Gerar segredos exclusivos no gerenciador aprovado. Restringir variáveis de servidor à prévia da branch. Nunca transportar valores por chat, arquivos versionados, logs, HTML ou variáveis públicas. Conferir origem HTTPS exata, cookies, proteção de acesso e ausência de integrações reais.
4. Conferir revisão, saúde, autenticação, recuperação, sessão, permissões negativas entre filiais e empresas, CPK e sincronização com registros descartáveis. Interromper o acesso em caso de divergência. Liberar somente o endereço temporário autorizado.
5. Ao terminar, revogar o acesso e as credenciais exclusivas da prévia, remover variáveis e desligar a prévia. A retirada do banco depende de confirmação do responsável. Retorno por retirada do ambiente isolado, sem mudar produção nem RC.3.
