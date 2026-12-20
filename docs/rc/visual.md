# Experiência web e mapas • Bloco 5.4

Base examinada em `5183918`. Identidade Crystal Blue, Geist, pictogramas, fotografia, proporções do chassi, cores e temas foram mantidos. Os ajustes se concentram em comportamento, legibilidade dos dados e acesso por teclado.

| Prioridade | Evidência na base | Mudança observável | Verificação |
|---|---|---|---|
| P1 | `login.tsx` usa o mesmo formulário não controlado ao alternar login e recuperação | Cada modo ganha campos próprios. Ao voltar, a senha permanece oculta e vazia. A troca de modo fica indisponível durante o envio. | `evidence.spec.ts` alterna nos dois sentidos com valores sintéticos e testa a máscara. |
| P2 | No menu móvel de `site/experience.tsx`, os links precedem o botão na ordem do documento | O primeiro link recebe foco ao abrir, Tab alcança o segundo e Escape retorna ao botão. | `site.spec.ts` |
| P2 | `fleet-truck.tsx` mantinha o deslocamento de 300% mesmo ao reduzir a escala. O foco podia passar para fora do recorte. | A margem disponível limita o deslocamento na redução. Se o foco por teclado entrar numa roda cortada, o mapa volta a 100%. | `supplies.spec.ts` testa foco a 300%, seleção, diagnóstico e restauração da origem ao cancelar a troca. Arraste por toque requer validação manual. |
| P2 | O modo CPK usava um traço para todas as causas de ausência do índice | O mapa informa “Revisar” para legado pendente e “Km parcial” para histórico incompleto. Traço indica índice indisponível sem essas marcações. Sem alteração na fórmula ou nas permissões. | Conferir com legado e quilometragem parcial antes do piloto. |

## Critérios e evidências

- **Validada apenas localmente** a geometria de domínio. `node --import tsx --test tests/truck-geometry.test.ts` passou nos três testes em Node 24.24.0. Cobertura de encaixe e não sobreposição em 18 combinações de seis geometrias e zero, um ou dois estepes. Simetria, quantidade de diferenciais e folga são verificações adicionais. A geometria não comprova o tamanho dos alvos de toque.
- **Navegador**. Executar `CAPTURE_DOCS=1 npm run test:e2e` na instalação de teste compilada. O resultado efetivo fica no relatório de execução da versão e no job verify. A suíte cobre 320, 390, 768, 1024 e 1440 px no login, no console com convite oculto, no mapa operacional e na landing. Inspecionar em `capturas-web` os arquivos `rc-{login,console,mapa}-{largura}.png` e `site-{largura}.png`. O teste mede transbordamento do documento. Uma tabela pode ter rolagem interna legítima.
- **Conteúdo e navegação**. A landing compara a sequência de códigos de cada configuração com `positionsOf`, seleciona o estepe pelo teclado e confere a seleção exclusiva. No mapa operacional, os sete modos devem preservar o desenho. A prévia deve permitir cancelamento antes da escrita. Axe cobre regiões e estados selecionados. Não há certificação de acessibilidade.
- **Aguardando homologação externa**. Conferir foco, contraste, corte dos rótulos, teclado virtual, modo escuro e legibilidade com luz externa nas telas efetivamente usadas pela transportadora. Repetir em aparelho físico com tecnologia assistiva e zoom de página. Registrar navegador, versão, largura, escala e tela afetada.

Referências históricas do bloco 3 para comparação, com dados e resolução potencialmente diferentes das novas capturas — [mapa desktop](../images/refino-web/mapa.png), [mapa móvel](../images/refino-web/m-mapa.png), [login móvel](../images/refino-web/m-login.png) e [tema escuro](../images/refino-web/escuro.png). Essas imagens não são evidências de execução desta revisão.
