# Evidências de engenharia · 20/12/2026

Ambiente de execução isolado, Node 24, PostgreSQL 17.12 descartável, dados fictícios. Base 65d025c.

| Verificação | Resultado local |
|---|---|
| Instalação reproduzível, OpenAPI, lint e build web | Aprovados |
| Testes unitários (incluindo mobile e conexão) | 41/41 |
| Testes de integração API/domínio | 115/115 |
| Catálogo PostgreSQL | 78 tabelas, 56 com FORCE RLS, 9 views security_invoker, 21 funções SECURITY DEFINER; zero violações das regras do gate |
| Controles negativos de privilégios | 4 regressões deliberadas detectadas e revertidas em banco descartável |
| npm audit | Zero vulnerabilidades reportadas |
| SBOM CycloneDX | 1.052 componentes |
| Gitleaks | Histórico alcançável do clone; zero achados |
| Semgrep | Cinco regras específicas do projeto; zero achados |
| Typecheck mobile | Aprovado |
| E2E Chromium | Não validado: instalação do executável incompleta no ambiente local |
| Restore drill, modo Vercel, APK físico | Não validados localmente |

Resultados são evidências de testes, não certificação, pentest ou aprovação de produção.
A política de branches deve ser aplicada e confirmada por um administrador GitHub.
O pipeline remoto precisa ser aprovado na candidata exata por revisor independente.
