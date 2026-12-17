# Syswork • Avaliação web do Bloco 3

[Prévia da branch](https://syswork-git-integration-bloco-03-gustavos-projects-99423559.vercel.app) · [PR 6](https://github.com/macielhgustavo/syswork/pull/6)

As capturas são do Chromium local com aplicação compilada, API e PostgreSQL temporário com dados sintéticos. Para ver na resolução original, abra a imagem. As capturas de celular usam viewport de 390 px. As de desktop usam 1440 px. Não são capturas de aparelho físico nem da Vercel.

| Tela | Base f322fab | Revisão |
|---|---|---|
| Mapa de eixos | ![Mapa anterior](images/refino-web/antes-mapa.png) | ![Mapa revisado](images/refino-web/mapa.png) |
| Central | ![Central anterior](images/refino-web/antes-painel.png) | ![Central revisada](images/refino-web/painel.png) |
| Veículos | ![Veículos antes](images/refino-web/antes-veiculos.png) | ![Veículos agora](images/refino-web/veiculos.png) |
| Oficina | ![Oficina anterior](images/refino-web/antes-oficina-1440painel.png) | ![Oficina revisada](images/refino-web/oficina-1440painel.png) |
| Mapa no celular | ![Mapa móvel anterior](images/refino-web/antes-m-mapa.png) | ![Mapa móvel revisado](images/refino-web/m-mapa.png) |

## Três ciclos de inspeção

1. Aplicação da marca fornecida, navegação agrupada, materiais do veículo, sulcos e contraste dos controles compartilhados.
2. Revisão da hierarquia da central, do gráfico por placa e do acesso ao diagnóstico. Comparação de temas e densidade das páginas de oficina.
3. Ajustes de seleção em telas estreitas, menu, identificação de veículos e trajetória de rodízio. O teste de contraste também motivou suspender as transições durante a mudança de tema.

Foram capturados 42 estados por rodada, incluindo os fluxos de oficina e transportadora. A galeria reúne uma seleção. A inspeção visual complementa os testes de navegador e não equivale à cobertura de todos os diálogos, permissões ou dispositivos.

## Roteiro de avaliação

Na transportadora, abra a Central, localize RTA1B23 e confira o pneu TX-0105 na posição 2DI. Alterne a visualização, selecione uma segunda posição no rodízio e cancele antes de confirmar. Confira a navegação recolhida, o tema escuro e a seleção no celular. Entre separadamente como oficina para conferir ordens e cadastros.

[Rodízio](images/refino-web/troca.png) · [Tema escuro](images/refino-web/escuro.png) · [Pneus](images/refino-web/pneus.png) · [Manutenção](images/refino-web/manutencao.png) · [Central móvel](images/refino-web/m-painel.png) · [Login móvel](images/refino-web/m-login.png)

## Homologação

A função web retornava 503 antes de iniciar a API por ausência de DATABASE_URL e PHOTO_SIGNING_KEY em Preview. A configuração da branch usa banco próprio no Neon, schema syswork, conexão TLS com verificação completa, role syswork_runtime sujeita a RLS e segredos exclusivos. Não reutilizar credenciais da produção. Validar /api/v1/health após cada publicação e testar login na URL da branch. Os dados são descartáveis. Não carregar documentos reais.
