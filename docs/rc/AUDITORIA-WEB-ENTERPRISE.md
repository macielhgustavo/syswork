# Auditoria funcional web · 21/12/2026

Base `f7311d5` da PR 23. Chromium local, Next.js em modo de produção, API separada e PostgreSQL descartável com 35 migrations, somente dados sintéticos. O ambiente remoto não foi examinado. A auditoria identificou duas falhas prioritárias de visibilidade; a versão não está aprovada para produção.

## Revalidação local dos itens 1 a 4

Na branch `feat/web-enterprise-readiness`, após as correções:

- **Pneus:** 220 registros, 1 crítico na Central e 1 no filtro. O teste encontrou `TX-0105` na segunda página e no topo ao ordenar por sulco crescente.
- **Retenção:** o teste manteve o bloqueio mais antigo visível com opção de liberação habilitada enquanto navegava por 51 liberações em duas páginas. Não houve expurgo.
- **Cadastros:** `active` retornou zero clientes. O nome com maiúsculas e espaços nas pontas encontrou o cliente esperado.
- **Ficha do pneu:** após acrescentar 101 movimentações e 21 aferições antigas, as contagens exibidas depois de carregar as páginas coincidiram com o PostgreSQL. O teste de API conferiu desempate por ID, isolamento e ocultação dos custos.

`npm test`: 120/120. `npm run audit:web`: o cenário de pneus passou; o inventário de 42 telas concluiu as verificações funcionais e falhou na asserção final pelas quatro regras de acessibilidade do item 5. As seções abaixo registram o diagnóstico original em `f7311d5`.

## Falhas reproduzidas na base original

| Prioridade | Observação e impacto | Causa e critério de correção |
|---|---|---|
| P1 · Pneus | Com 220 pneus, a Central aponta **1 crítico**, mas Pneus → Condição do pneu → Crítico exibe **0**. Buscar `tx-0105` diretamente encontra o pneu. O aviso de 200 resultados não permite chegar ao restante pelo filtro. | `apps/api/src/frota.ts:941` limita a 200 por número de fogo antes do filtro local em `apps/web/app/fleet.tsx:645`. Aplicar condição, montagem e ordenação antes de paginar, oferecer navegação e exibir contagens com o mesmo escopo. Repetir com críticos fora da primeira página. |
| P1 · Retenção | Console → Retenção: criados 51 bloqueios e liberados os 50 mais recentes. O único ativo permanece no PostgreSQL, mas não aparece na tela nem oferece a ação de liberação. Não se observou exclusão do bloqueio; o teste não executou expurgo. | `apps/api/src/platform.ts:523` traz 50 registros misturados, `apps/web/app/plataforma/retention.tsx:124` separa ativos depois. Consultar ativos separadamente e paginar o histórico. O bloqueio antigo deve permanecer localizável com motivo, responsável e ação autorizada. |
| Média · Clientes | Na oficina, `active` retorna 6/6 clientes, mesmo sem o texto nas colunas. Uma busca sem correspondência retorna vazio normalmente. | `apps/web/app/registry.tsx:187` pesquisa o JSON inteiro, incluindo chaves internas. Definir os campos pesquisáveis por cadastro, tratar espaços e testar nomes, contatos, placas e termos inexistentes. |

## Acessibilidade e telas estreitas

O axe verificou regras WCAG 2.0 e 2.1 A/AA a 390 e 1440 px. Ocorrências em telas diferentes podem ter a mesma origem. A varredura automática não certifica conformidade.

| Regra | Onde reproduzir | Correção recomendada |
|---|---|---|
| `label-content-name-mismatch` | Atalho Buscar ferramentas em 31 rotas internas no desktop, cartões da Central, calendário de manutenção, sensor e posições do mapa no site. | Fazer o nome acessível incluir o texto visível e anunciar atalhos separadamente. Conferir também com controle por voz. |
| `aria-hidden-focus` | Central → gráfico de distribuição `.ring` nas duas larguras. | Remover o foco dos elementos decorativos ou expor o gráfico com descrição equivalente. |
| `listitem` | Console → Operação com alertas. | Mover `role="alert"` para fora de `ul` para preservar a semântica da lista. |
| `scrollable-region-focusable` | Oficina → Relatórios e Integração Excel, `.scroll` a 390 px. | Permitir foco por teclado na região rolável, dar nome e testar o acesso às últimas colunas sem mouse. |

Em 168 combinações de tela e largura (320, 390, 768 e 1440 px), nenhuma página excedeu a largura da janela. Isso não exclui conteúdo cortado dentro de componentes. Em 1440 px, o Playwright concluiu 509 verificações de acionabilidade (`trial: true`), incluindo controles repetidos e botões com `role=button`. Essas verificações testam a possibilidade de clicar, **não** executam a ação. Controles desativados foram excluídos dos cliques. Os testes funcionais executaram as ações das jornadas abaixo.

## Cobertura

- **4 entradas:** site, contato, login e acesso ao console.
- **7 abas internas do console:** Transportadoras, Planos, Catálogo, Auditoria, Comercial, Retenção e Operação.
- **17 rotas de transportadora:** Central, Veículos, Motoristas, Inspeções, Pneus, Manutenção, Abastecimentos, Estoque, Compras, Intelligence, Alertas, Relatórios, Custos, Sincronização, Equipe, Primeiros passos e Minha segurança.
- **14 rotas de oficina:** Visão geral, Ordens de serviço, Relatórios, Clientes, Veículos, Catálogo de serviços, Equipe, Sincronização, Integração Excel, Auditoria, Configurações, Minha segurança, Avisos e Nova OS.

O inventário usa administradores dos dois segmentos e um operador interno sintético. Jornadas adicionais cobrem perfis de frota, motorista, financeiro, atendimento e suprimentos. Não foram exercitadas todas as combinações de perfil, modal, ação destrutiva, estado vazio, tema e navegador. A auditoria mede o site web, não o aplicativo nativo.

## Evidência funcional aprovada

- `npm test`: 119/119, incluindo extração de texto do PDF, versões, tipos e valores do XLSX, filtros de relatórios, isolamento de filial e CPK.
- `npm run test:e2e`: 26/26. Navegação por teclado, pesquisa por placa, retorno com filtros preservados, Intelligence, períodos e ordenação, ordens, compras, abastecimentos, MFA e passkeys com autenticador virtual.
- **Oficina:** OS concluída, total e pagamento de R$ 230,00 conferidos no PostgreSQL. PDF v6 baixado e assinatura de arquivo conferida. Busca por placa, número, status e serviço; arquivo XLSX filtrado aberto e validado contra o ID e total da OS no banco.
- **Frota:** valor original de R$ 200 preservado, compensação de R$ 40,00, histórico e CPK de 0,1500 para 0,1550 conciliados com o lançamento e a base de km no banco.
- **Offline:** rascunho de OS, recarga, reautenticação, fila e versão final; checklist com foto, recarga e sincronização; conflito de hodômetro e leitura atrasada após recapagem. Não se pressupõe que todas as consultas ou exportações funcionem sem rede.
- Lint e verificação de tipos aprovados.

## Limitações funcionais identificadas no código

- A ficha do pneu pede até 100 movimentos e 20 aferições sem paginação nesses blocos (`apps/api/src/frota.ts:1016–1022`). Informar recorte e permitir consulta do restante; o histórico de CPK é uma consulta separada.
- Correções financeiras e de km dependem de `APP_MODE=demo`. A política de retenção segue em rascunho. O console simula mensalidades e o adaptador Excel do worker é local; os downloads validados não comprovam integração com serviço externo.

## Reprodução

Com ambiente local de demonstração, dependências, Prisma, PostgreSQL, Chromium e `pdftotext` disponíveis, executar `npm run build`, `npm test`, `npm run test:e2e` e `npm run audit:web`. Cada suíte cria e remove seu próprio banco. O comando adicional `audit:web` é independente do CI regular e **retorna falha** enquanto os achados persistirem. O primeiro teste registra inventário, controles, seletores, larguras e detalhes do axe em `playwright-report/web-audit/**/inventario.json`; o segundo verifica o inventário acima de 200 pneus e o carregamento do histórico. O relatório bruto é local e regenerável.
