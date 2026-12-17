# ADR 006 · Diagnóstico de pneus e razão de suprimentos

Decisão em avaliação na integração do Bloco 03, derivada de 306b1c1. O aceite físico continua aberto.

## Mapa

O cadastro e as regras de eixo de packages/domain/frota.ts determinam tração, rodados e posições. O módulo vehicle-art.ts converte essas posições em coordenadas e caminhos originais de cabine, chassi, eixos, suspensão e banda. Web e Expo usam a mesma vista superior. Os elementos gráficos são esquemáticos, sem escala dimensional de fabricante. O gerador de SVG recebe apenas geometrias internas. Textos de usuário continuam fora da marcação injetada. A visualização de composição consulta duas placas e não grava vínculos.

| Proposta funcional | Ergonomia e precisão | Impacto e custo de renderização |
|---|---|---|
| [Liga metálica](../images/bloco-03/proposal-alloy.png) | Identificadores nas laterais e rodas legíveis com as mesmas posições do cadastro | Melhor separação entre cabine, estrutura e alertas. O SVG usa pinturas vetoriais estáticas |
| [Desenho técnico](../images/bloco-03/proposal-plan.png) | Linhas de construção facilitam conferir alinhamentos e competem com o texto nas dimensões menores | Boa leitura estrutural. A mesma geometria limita diferenças de custo |
| [Instrumentação noturna](../images/bloco-03/proposal-night.png) | Contraste útil no escuro. A visibilidade de rodas escuras depende do contorno | Boa distinção dos alertas no fundo escuro. Não exige outro motor gráfico |

Escolhemos a primeira alternativa com tema escuro. A comparação de desempenho das propostas foi qualitativa. Não há benchmark independente de cada acabamento. React Three Fiber 9 é compatível com a geração de React avaliada, mas Three.js e WebGL introduziriam um segundo caminho de renderização, seleção por raios e validação em GPU móvel. A vista superior resolve a localização de rodados internos sem oclusão. Reavaliar 3D quando houver uma tarefa que o exija.

Na primeira inspeção corrigimos colisões de estilos que comprimiam a área do veículo. Na segunda separamos os alvos das rodas das linhas de indicação e ajustamos o contraste. Na terceira revisamos a prévia da troca, o acesso ao diagnóstico em 390 px e os controles de zoom. As consultas não movem as posições. A troca usa a operação atômica da ADR 003 ou a movimentação para posição livre. A prévia pode ser cancelada sem comando de escrita.

Sulcos usam décimos de milímetro. O corte normaliza as três medidas pela maior entre 10 mm e a maior medida disponível. Isso preserva proporções no mesmo pneu, sem inferir a profundidade de fábrica. A ausência de medição aparece como traço. CPK segue a autorização e o histórico elegível da ADR 004. A decisão de custo e o período de uso podem divergir. Não há série temporal de CPK nem distribuição retroativa de custos de pneus por veículo. Os custos de peças são atribuídos diretamente à ordem.

## Componentes

Next 16 e React 19 continuam com o roteamento existente. Tailwind 4 carrega tema e utilitários sem redefinir globalmente os controles legados. Os tokens estão em apps/web/app/system.css. A paleta usa Dialog adaptado do shadcn/ui com Radix, Lucide e atalhos. Motion trata as transições do mapa. Recharts exibe a distribuição real e TanStack Table ordena pneus. O app usa react-native-svg, Pressable, Animated e Expo Haptics. O build Android executa apps/mobile/svg-jni.mjs após o prebuild para selecionar a assinatura JNI de seis argumentos. Remover a adaptação quando a biblioteca regenerar a ponte.

## Dados e atomicidade

A migração 013 acrescenta seis tabelas com RLS forçada e referências compostas por empresa e filial. A função op_role valida conta, vínculo, unidade e segmento. O módulo de oficina permanece fora dessas rotas. GET e POST /frota/supplies e GET /frota/supplies/proof/{id} estão descritos no OpenAPI. O contrato de comandos fica em packages/contracts/supplies.ts. Cada comando usa mutationId, hash do conteúdo, recibo, auditoria e uma transação do escopo atual.

- O motorista pode enviar pela sua escala no instante observado. Gestor e administrador podem lançar, movimentar e revisar. Financeiro consulta, revisa combustível e aprova compras. O autor da compra não pode aprová-la. Técnico e borracheiro não têm acesso ao livro financeiro.
- A foto opcional do abastecimento passa por decodificação e recodificação JPEG. A consulta exige perfil autorizado, registra auditoria e não entra no cache offline web. O número do comprovante e fornecedor têm unicidade por filial sem distinção de caixa entre registros não rejeitados.
- A aprovação e a conciliação serializam por veículo e conferem leituras oficiais e abastecimentos aprovados nos dois sentidos temporais. O registro de campo não sobrescreve o hodômetro da frota. O volume é inteiro em mL e o valor em centavos. Preço por litro deriva de 10 × centavos / mL. Somam-se volumes e custos após a primeira referência cheia até a próxima cheia inclusive. Um registro pendente, rejeitado ou regressivo interrompe a cadeia por precaução. A central usa soma das distâncias dividida pela soma dos litros, não a média dos índices. Conciliação é uma decisão humana sem integração bancária.
- O lançamento físico e a reserva usam deltas imutáveis. O disponível é a soma de qty menos held. Cada escritor da API bloqueia o UUID canônico do material antes de consultar o saldo em READ COMMITTED. As reservas também são verificadas por ordem e depósito. Recebimentos bloqueiam o pedido. Saídas para uma ordem bloqueiam a mesma linha usada para encerramento e atualizam custo, itens e versão juntos. Uma reserva aberta impede concluir a ordem. Não criar escritores SQL fora desse protocolo.
- O mínimo por material vale para cada depósito. A saída registra custo unitário declarado pelo operador. Não há avaliação contábil por custo médio, lote ou FIFO. Pneus continuam no cadastro especializado. O cadastro de materiais rejeita a palavra pneu e não gerencia carcaças. A validação nominal não substitui uma classificação fiscal.

## Limites

Consultas de suprimentos retornam o histórico da filial e calculam totais na aplicação. Medir em bases grandes e paginar antes de adoção em larga escala. Faltam estornos formais, normalização de fornecedores de campo por identificador fiscal, detecção de anomalias por perfil de veículo e perfis específicos de comprador e almoxarife. A implantação progressiva preserva telas legadas, inclusive em configurações e sincronização. O app prioriza posição, pressão e sulcos. Não há evidência em dispositivo físico para câmera, leitura por TalkBack, resposta tátil ou autonomia.
