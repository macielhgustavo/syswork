# Guia do operador

Para o piloto de frota, vá direto a [Transportadoras](#transportadoras).

No [piloto da Vercel](runbooks/vercel.md), use o convite da Oficina Piloto para entrar no painel. Use cadastros sintéticos. Cada foto pode ter até 3 MiB no piloto publicado e 4 MiB na instalação local.

## Entrar, mudar de unidade e sair

Entre com seu e-mail e senha. No menu de perfil, selecione uma das unidades autorizadas. A troca renova a sessão e muda os dados disponíveis. O menu lateral pode ser recolhido; em tela pequena, o botão de navegação abre o mesmo menu. O botão de tema alterna claro e escuro. O sino abre as pendências operacionais do seu perfil.

Em **Equipe**, o administrador gera um convite com e-mail e função. Copie o link e entregue-o pelo canal aprovado pela empresa. O sistema não realiza o envio. O convidado cria senha e informa seu nome. Para usar um e-mail já cadastrado, confirma a senha atual. O convite tem um resgate e validade de 24 horas. A ação **Revogar** encerra acesso àquela unidade. O administrador precisa de outra conta administrativa para revogar o próprio vínculo.

## Perfis da oficina

| Perfil | Operações disponíveis nesta versão |
|---|---|
| Admin | Configuração e criação de unidade/organização, convites, revogação, cadastros, preços, OS, execução, fechamento, recebimentos, relatórios e auditoria |
| Gestor | Catálogo, cadastros, descontos, execução, revisão, fechamento, relatórios, auditoria e integração local |
| Atendimento | Clientes e veículos, rascunho de OS, abertura e atribuição |
| Técnico | Catálogo de leitura e OS atribuídas. Registra KM, ocorrência e foto autorizada; inicia execução e envia para revisão |
| Financeiro | Consulta autorizada, recebimentos e estornos, PDF, XLSX e relatórios |

## Clientes, contatos, veículos e catálogo

Em **Clientes**, use **Adicionar** para cadastrar nome e contato principal. O nome abre os contatos adicionais e frotas daquele cliente. Na tela **Veículos**, selecione o cliente, a frota e o modelo. A placa é normalizada; um gestor pode justificar placa excepcional. Em **Catálogo de serviços**, o gestor define o preço em reais. O nome do serviço abre o histórico de alterações. Inativar preserva os registros anteriores. Serviços inativos deixam de aparecer para novas seleções.

A importação de clientes, veículos ou serviços aceita CSV UTF-8 e a primeira planilha de um XLSX simples. Use cabeçalhos únicos, até 500 registros, até 50 colunas e arquivo até 1 MB na interface. XLSX importado aceita dados simples, com limites de descompactação. Na prévia, associe as colunas aos campos e reveja os erros por linha. A confirmação revalida o arquivo inteiro na unidade e aplica a importação em uma transação.

| Cadastro | Cabeçalhos padrão | Observações |
|---|---|---|
| Clientes | name, contact | Nome obrigatório, duplicata gera erro |
| Serviços | name, price | Preço em reais, até duas casas, aceita 12,50 ou 12.50 |
| Veículos | plate, customer, model, fleet | customer é o nome de cliente ativo existente. Placa comum segue o padrão brasileiro. Para exceção use cadastro manual com justificativa |

Exemplo sintético de CSV de serviços, separado por ponto e vírgula:

```csv
name;price
Serviço de teste A;12,50
Serviço de teste B;24,00
```

## Ordem de serviço e fechamento

- **Nova OS** aceita rascunho incompleto. Informe cliente/veículo, alinhador, quilometragem e os campos do formulário. A unidade vem da sessão. A alteração manual da data, disponível para gestão, fica auditada. Um KM abaixo do último fechamento gera aviso.
- Selecione serviços e quantidades. O catálogo define o preço esperado. O gestor pode lançar item livre com descrição e preço explícitos. O desconto se aplica uma vez à OS inteira e respeita o limite da unidade. Alteração concorrente do preço exige revisão.
- Ao salvar online, o servidor atribui o número oficial. Sem rede, a fila exibe o UUID local. O perfil com acesso pode reabrir o rascunho salvo, até a abertura formal.
- **Aberta** exige veículo, alinhador e pelo menos um serviço. **Atribuída** confirma o responsável. Na execução, o técnico pode atualizar o KM, a ocorrência e anexar foto. **Em revisão** permite devolver para execução ou concluir com perfil autorizado.
- A política em **Configurações** controla obrigatoriedade de KM, forma prevista e comprovante no fechamento. A conclusão congela o documento PDF e gera um evento para o adaptador Excel local.
- Cancelar uma OS em andamento exige motivo. Para corrigir uma concluída, habilite a política de reabertura e registre motivo. O saldo recebido deve ser zero. Após estorno, o gestor inicia um novo rascunho da mesma OS. A revisão emitida anteriormente continua disponível.
- A forma prevista no cadastro da OS é separada do recebimento efetivo. Em OS concluída, **Registrar recebimento** aceita valor até o saldo em aberto. **Estornar** registra lançamento inverso e motivo. O sistema não aciona adquirente, banco ou Pix real.

## Consultas, documentos e avisos

| Tela | Como interpretar |
|---|---|
| Visão geral | Aberturas e conclusões no intervalo selecionado. Em andamento e saldo a receber usam a carteira atual. Recebido considera a data do lançamento |
| Ordens de serviço | Busca por número, placa e cliente, filtro de estado e filtros adicionais por intervalo, serviço e responsável. XLSX respeita a seleção |
| Detalhe da OS | Identificação, itens, subtotal, desconto, valor final, histórico, fotos e versões PDF. O link de foto é temporário e exige sessão |
| Relatórios | Coorte de OS por data de abertura, com volume por responsável/cliente/serviço, mediana de duração e retrabalho. Sem margem até haver custo |
| Avisos | Ordens aguardando atribuição/revisão ou atribuídas ao técnico, falhas do adaptador e pendências locais. A condição resolvida sai da lista |
| Integração Excel | Eventos da unidade, estado, tentativas, reprocessamento, mapeamento e conciliação. A simulação é local; o download de XLSX gera arquivo real |
| Auditoria | Últimos eventos da unidade, recurso, data e identificador de correlação para suporte |

## Recuperar uma falha

Em erro de campo ou regra (422), corrija os campos indicados ou abra a fila para revisar o rascunho. Conflito (409) indica versão, preço ou cadastro divergente. A aplicação preserva a mutação local e apresenta o estado atual. Sessão expirada (401) exige novo login. Falta de permissão (403) requer atuação de um perfil autorizado. Um recurso fora da unidade pode responder 404. Ao solicitar suporte, informe o identificador de correlação, sem compartilhar senhas ou fotos reais.

A fila e o processo de recuperação estão detalhados em [Sincronização](runbooks/sync.md). O uso em campo depende dos ensaios de [Homologação](runbooks/homologacao.md).

## Transportadoras

Entre com uma conta da transportadora. Para o primeiro acesso na Vercel, siga o [roteiro de convite](runbooks/vercel.md#primeiro-administrador). Confira empresa e unidade no perfil antes de lançar qualquer operação. **Unidade ativa** só oferece filiais autorizadas. Para trabalhar em uma segunda filial, peça ao administrador dessa filial um convite para o mesmo e-mail. Cada unidade tem permissões e fila próprias.

| Perfil | O que pode fazer na unidade ativa |
|---|---|
| Administrador | Criar filial e convidar ou revogar pessoas em **Equipe**. Cadastrar, movimentar, aferir e consultar custos, decisões e CPK |
| Gestor de frota | Cadastrar, movimentar, aferir, consultar CPK, decidir custos e resolver conflitos da equipe |
| Borracheiro | Ver o mapa e o histórico operacional, movimentar, informar o valor de um serviço, aferir, lançar KM e acompanhar as próprias divergências. Valores anteriores e CPK ficam ocultos |
| Financeiro | Consultar frota, histórico e CPK, aprovar ou rejeitar custos |
| Motorista | Sem acesso à operação de pneus nesta etapa |

### Do cadastro à retirada

1. Em **Veículos → Novo veículo**, informe a placa, o tipo de veículo, a configuração de eixos, os estepes e o hodômetro real. Salve e confira o mapa com o veículo. E1 e E2 identificam estepes.
2. Em **Pneus → Novo pneu**, informe número de fogo, modelo, medida, DOT se conhecido, vida e valor de compra. A vida zero representa um pneu novo. Use apenas nomes genéricos no catálogo compartilhado. Nunca escreva nomes de clientes, contratos ou preços nesse catálogo.
3. Abra o pneu em estoque, escolha **Montagem**, selecione veículo e vaga livre e confirme o hodômetro do painel. A placa e a posição levam de volta ao mapa.
4. Em **Rodízio**, confira o destino. Para uma vaga livre, use **Confirmar operação**. Se já houver um pneu ali, confira os dois números de fogo e use **Confirmar troca**. Confira as posições e os dois históricos. Para mudar de veículo, faça **Retirada** com o KM atual e depois monte no outro veículo.
5. Em **Aferir**, digite os sulcos externo, central e interno em milímetros e a pressão em psi. Vale o menor sulco. Abaixo de 1,6 mm é crítico. A partir daí, abaixo do aviso da filial, é atenção. No mapa do veículo use **Registrar KM** para atualizar apenas o hodômetro.
6. Abra **Pneus** e busque por número de fogo ou placa. O detalhe mostra carcaça, vidas, movimentações e aferições. Escolha **Conserto**, **Envio para recapagem**, **Retorno da recapagem** ou **Descarte** conforme o estado. O retorno inicia outra vida. Aferições da vida anterior permanecem no histórico.

Montagens, retiradas, rodízios e demais movimentações exigem conexão. Se perder a resposta, confira **Atualizar mapa** e o histórico antes de repetir. Se houver divergência, suspenda lançamentos do par e chame o gestor para comparar o registro com a situação física. Um estepe não acumula KM. A passagem entre rodagem e reserva separa os períodos. Nunca preencha uma leitura ausente por estimativa.

### Conferir valores e CPK

Compra, conserto e retorno com valor positivo geram uma pendência em **Custos**. O registro operacional já vale. Gestor de frota ou financeiro confere pneu, vida, operação e comprovante, escolhe **Aprovar** ou **Rejeitar**, informa a justificativa e confirma. A decisão é única. **Ver histórico** mostra autor, decisão, responsável, motivo e horário. Se outra pessoa já decidiu, consulte o histórico antes de qualquer nova ação.

O CPK considera somente valores aprovados e inclui o percurso em aberto. Por exemplo, R$ 1.000 aprovados em 8.000 km resultam em R$ 0,1250/km. Um conserto de R$ 200 muda o indicador para R$ 0,1500/km quando aprovado. Rejeitar mantém o valor anterior. Sem distância ou com KM incompleto, o indicador fica indisponível. **Revisar legado** ou **Sem comprovação** indica que o gestor deve reunir documentos e seguir o [roteiro de conciliação](runbooks/homologacao.md). Não relance o custo histórico.

### Coleta sem rede e revisão do gestor

Entre online e abra previamente o veículo e o pneu no aparelho. Sem rede, salve apenas aferições e leituras de KM. Confirme a contagem em **Sincronização**. Ela indica o que ainda está no aparelho. Reconecte com a mesma conta e filial e use **Sincronizar agora**. Confira também **Conflitos na filial**. Uma fila local vazia pode ter leituras aguardando revisão no servidor.

O gestor confere valor, horário e situação física. Se houver KM incorreto, use **Corrigir KM** com a leitura conferida e uma justificativa. Se houve mudança de versão do pneu ou horário futuro inválido, use **Descartar leitura**, justifique, confira o relógio e faça uma nova coleta no mapa atualizado. O registro original e a decisão ficam no histórico. Uma falha local de envio exige verificar rede, sessão e unidade antes de prosseguir. Preserve o armazenamento do navegador até conciliar todas as pendências.
