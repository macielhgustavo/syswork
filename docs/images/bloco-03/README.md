# Bloco 03 · evidências visuais

Capturas reais do Chromium no servidor local com dados sintéticos de homologação gravados pela API. Os modelos ausentes no seed e suas montagens foram cadastrados para a sessão. Os valores exibidos pertencem à demonstração. As imagens em largura móvel mostram o site responsivo. Não há captura de aparelho Android.

| Bloco 02 | Bloco 03 |
|---|---|
| ![Mapa anterior](antes.png) | ![Vista ortográfica com 2DI selecionado](cavalo_6x2.png) |

## Configurações

| Cavalo 4×2 | Cavalo 6×2 | Cavalo 6×4 |
|---|---|---|
| ![4×2](cavalo_4x2.png) | ![6×2](cavalo_6x2.png) | ![6×4](cavalo_6x4.png) |

| Truck 6×2 | Carreta com dois eixos | Carreta com três eixos |
|---|---|---|
| ![Truck](truck_6x2.png) | ![Dois eixos](carreta_2e.png) | ![Três eixos](carreta_3e.png) |

[Três propostas e decisão técnica](../../adr/006-mapas-suprimentos.md) · [Prévia de rodízio](rodizio-final.png) · [Modo escuro](dark-final.png) · [Mapa em 390 px](mobile-final.png)

## Aplicação

[Login](login.png) · [Central](painel.png) · [Busca por comandos](palette.png) · [Tabela de pneus](pneus.png) · [Abastecimentos](abastecimentos.png) · [Compras](compras.png) · [Estoque](estoque.png) · [Estoque em 390 px](estoque-mobile.png)

## Verificação local

- O conjunto de 83 testes inclui offline, idempotência, isolamento, custos, concorrência e geometria. A validação da geometria percorre os seis modelos com zero, um e dois estepes.
- A suíte Playwright executou 14 cenários com a API separada e os mesmos 14 com o adaptador Next em execução local. O teste de mapa compara coordenadas nos sete modos e pixels do chassi antes e depois da troca de modo. Verifica setas, zoom, centralização, expansão, cancelamento de rodízio e axe no SVG. Não cobre toda a aplicação com axe.
- Ensaio exploratório de 24 seleções por teclado por largura em Chromium headless. A medida inclui duas chamadas requestAnimationFrame e verificação de aria-pressed. Em 1460 px a mediana inferior foi 31,9 ms e o percentil 95 foi 33,2 ms. Em 390 px com CPU simulada 4× mais lenta, 30,6 e 35,7 ms. Não inclui o tempo de consulta integral do histórico. Não extrapolar para hardware real.
- O roteiro físico e a recuperação estão no [guia de homologação](../../runbooks/homologacao-bloco-03.md).
