# Operar a oficina

No [piloto da Vercel](runbooks/vercel.md), use o convite da Oficina Piloto para entrar no painel. Use cadastros sintéticos. Cada foto pode ter até 3 MiB no piloto publicado e 4 MiB na instalação local.

## Entrar, mudar de unidade e sair

Entre com seu e-mail e senha. No menu de perfil, selecione uma das unidades autorizadas. A troca renova a sessão e muda os dados disponíveis. O menu lateral pode ser recolhido; em tela pequena, o botão de navegação abre o mesmo menu. O botão de tema alterna claro e escuro. O sino abre as pendências operacionais do seu perfil.

Em **Equipe**, o administrador gera um convite com e-mail e função. Copie o link e entregue-o pelo canal aprovado pela empresa. O sistema não realiza o envio. O convidado cria senha e informa seu nome. Para usar um e-mail já cadastrado, confirma a senha atual. O convite tem um resgate e validade de 24 horas. A ação **Revogar** encerra acesso àquela unidade. O administrador precisa de outra conta administrativa para revogar o próprio vínculo.

## Perfis fixos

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

## Transportadoras · pneus e rodízio

A F1.1 está disponível pela API de frota. O roteiro pressupõe um cliente autorizado da integração. Administrador, gestor de frota e borracheiro podem movimentar e aferir. Financeiro consulta. Motorista e perfis da oficina não executam a operação.

1. Confira a empresa e a filial da sessão. Leia o mapa do veículo e compare placa, números de fogo, posições e versões com a intervenção física. E1 e E2 são estepes quando previstos na configuração de eixos.
2. Para destino livre, use a movimentação de rodízio de um pneu. Para duas vagas ocupadas no mesmo veículo, envie a troca com as duas posições **atuais** e suas versões. Informe a leitura real do painel. Para outro veículo, registre retirada e montagem.
3. Confira no mapa os dois números de fogo invertidos e as duas versões incrementadas. Guarde a correlação e confira uma movimentação por pneu. Se perder a resposta, reenvie exatamente o mesmo comando com o mesmo identificador e a mesma conta e filial.
4. Em conflito 409, recarregue o mapa e confira a situação física antes de iniciar uma nova operação. Em erro 422, revise o estado, o eixo, a leitura e a vida. Se faltar referência histórica, preserve o registro e encaminhe ao gestor. Uma troca física já feita exige conciliação antes de outro lançamento.
5. Aferir com o mapa atualizado e enviar a versão observada. Registre os três sulcos em décimos de milímetro e a pressão em psi. Vale o menor sulco. Abaixo de 1,6 mm é crítico. A partir desse valor e abaixo do aviso da filial é atenção. Na nova vida, a leitura anterior permanece no histórico.

Um estepe não ganha km. Uma troca entre posições de rodagem mantém o período aberto. Na passagem de ou para estepe, a leitura separa os períodos. Na ausência de leitura explícita, o rodízio usa o último valor registrado. Evite essa opção se o veículo se deslocou. Montagem e retirada exigem a leitura. CPK nulo indica falta de distância ou de referência confiável. Com `km_incomplete`, o total exibido contém apenas os períodos contabilizados. Registre a divergência no [roteiro do piloto](runbooks/homologacao.md).
