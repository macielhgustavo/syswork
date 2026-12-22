# Fase 5 — Perímetro, contenção de abuso e resposta a incidentes

## Escopo e decisões

A fase 5 é incremental sobre 4B. Não é certificação bancária, WAF implantado, SOC ou autorização para dados reais. Não modifica regras de negócio, autenticação multifator, auditoria, RLS de clientes ou chaves das fases anteriores. O objetivo é limitar consumo de recursos (OWASP API4:2023), inclusive em réplicas diferentes, e tornar falhas e abuso visíveis sem registrar conteúdo sensível.

- Em todos os modos: métodos GET/HEAD/POST/PATCH/OPTIONS, URL até 8 KiB, caminho ASCII não ambíguo, sem corpo em leituras, apenas JSON UTF-8, sem compressão de entrada, limite antes do parsing e durante streaming. Prazo de leitura de corpo de 15 s. No Nest separado: prazo de headers 10 s e request 20 s; no serverless valem também os limites do provedor. Resposta genérica e ID de correlação, nunca corpo rejeitado. A verificação de origem já existente permanece.
- Limites de parsing: 16 KiB login/MFA; 128 KiB WebAuthn; 32 KiB controles de identidade; 4 KiB demonstração; 256 KiB mutações normais, console e sinais; 2 MiB importação/operacional/suprimentos; 6 MiB foto de O.S. (a Vercel pode impor teto menor; o cliente já anuncia 3 MiB de imagem nessa topologia). Não ampliar limite geral para aceitar arquivo.
- Concurrency gate local por instância: 48 simultâneas no total, 32 leituras, 16 escritas, 8 operações de autenticação, 6 pesadas. Não há fila de admissão ilimitada. HTTP 503 + Retry-After quando saturado; desconexão prematura mantém reserva por até 30 s, para reduzir cancelamento abusivo. Não é cancelamento garantido de trabalho no banco.
- Rate limiter com token bucket no PostgreSQL, relógio do banco e row lock. Crédito e contadores são incrementais. Tabelas normalizadas e limitadas a **589.888** linhas (9 × 65.536 + 64). HMAC-SHA-256 com chave independente recorta o resultado em slots; não persiste IP, e-mail, token, identidade de usuário ou empresa. IPv6 agrupado em /64 e IPv4-mapped normalizado. Slots são pseudônimos agregados, não anonimização matemática. Colisões são esperadas e podem causar contenção cruzada; IPs atrás do mesmo NAT compartilham quota. Não tratar hash como identificador de ataque/cliente.
- Filtro de borda antes do controlador, filtro de ator/tenant após validação de sessão do banco e antes de acesso de negócio; sem confiar no cabeçalho de membro como identidade. Console usa owner_id autenticado. Endpoints sem sessão aplicam quota de rede e global; limitadores legados por credencial/login continuam independentes.
- As quotas são cumulativas por estágio: podem consumir um token de rede ainda que um estágio posterior rejeite. Contadores representam verificações de buckets, não número de solicitações únicas. Não interpretá-los como faturamento, usuários ou evidência individual.

| Bucket | Rajada (tokens) | Reposição (tokens/s) |
|---|---:|---:|
| Rede geral | 240 | 4 |
| Rede auth | 40 | 1 |
| Rede pesada | 30 | 1 |
| Rede escrita | 100 | 2 |
| Global, cada um dos 64 shards | 1.000 | 20 |
| Ator por tenant | 180 | 4 |
| Ator pesado | 30 | 1 |
| Tenant geral | 600 | 20 |
| Tenant pesado | 80 | 2 |
| Owner console | 120 | 2 |

Valor inicial de política, não capacidade comprovada. Global é repartido por HMAC de rede; não é uma quota global exata com redistribuição de crédito entre shards. A conexão de admissão tem pool separado (máximo 4 por instância), conexão/consulta com timeouts curtos. A mesma instância PostgreSQL ainda é dependência partilhada: não impede DDoS volumétrico, cold starts, saturação de conexões em grande escala, consumo de CPU upstream ou ataque com muitos IPs. Se teste de carga justificar, migrar armazenamento de quotas para serviço isolado/gerenciado e manter contratos atômicos, fail-closed e privacidade.

## Homologação (sem dados reais)

1. Aprovar revisão independente das fases anteriores e executar 001–040 em destino isolado. A migração 040 cria syswork_perimeter e syswork_perimeter_monitor como NOLOGIN, NOINHERIT e sem privilégios administrativos. Proibir grants diretos às tabelas; o primeiro só executa perimeter_admit, o segundo só perimeter_snapshot; o helper interno perimeter_take não é executável por ambos. O gate em banco descartável detecta grants indevidos. Após verificação, administrador provisiona LOGIN com segredos independentes, fora de código/chat/CLI history, no gerenciador de segredos. Revogar acesso CONNECT a outros bancos conforme política da infraestrutura (roles PG são de cluster). Nunca compartilhar credenciais com serviços/preview.
2. API: SYSWORK_DB_ISOLATION=1, nome/schema aprovados, SYSWORK_PERIMETER_DB_URL (login dedicado, verificação TLS), SYSWORK_PERIMETER_DEPLOYMENT_ID identificador estável não secreto, SYSWORK_PERIMETER_KEY_FILE absoluto, arquivo privado 0400/0600 contendo 32 bytes aleatórios em 64 caracteres hexadecimais. Não armazenar chave no repo, variável textual compartilhada ou banco. Mesmo ID/chave em todas as réplicas; montar via gerenciador. Vercel requer validar que o mecanismo de montagem de chave está disponível; caso não esteja, não contornar para cumprir cronograma. Não usar credencial de owner/runtime.
3. Topologia: direct usa exclusivamente socket e ignora encaminhamento; loopback-proxy exige conexão local e exatamente um endereço fornecido pelo Next, que substitui cabeçalho do cliente. Não expor o Nest em interfaces externas, nem usar essa opção com proxy não autenticado. vercel-edge aceita apenas um x-forwarded-for fornecido pela borda Vercel, sob contrato documentado de sobrescrita. Não permitir preview isolado com credencial de produção. Se houver CDN/proxy externo, revisar contrato de Verified Proxy/documentação do provedor; não confiar em cabeçalhos arbitrários, validar spoofing em HTTPS real. IP ausente/ambíguo é rejeitado. Simulação local não prova o comportamento da borda.
4. Modos: off (padrão transitório) mantém quotas legadas e validações/concorrência locais; observe exige configuração/role inicial válida e conta, registra mas não bloqueia por quota ou indisponibilidade posterior do storage; enforce responde 429 com Retry-After, 503 em falha do storage (inclusive leituras), sem fallback privilegiado. Iniciar observe durante janela curta e aprovada, verificar NATs dos clientes, app offline sincronizando, passkeys, múltiplas filiais, exportação, operações pesadas e tempos p95/p99. Só então mudar todas réplicas para enforce, validar resposta 429/503 e alertas, configurar rollback operacional autorizado.
5. Quotas antigas não são reinicializadas. Rotacionar chave HMAC de forma coordenada, sem coexistência de chaves diferentes na mesma frota, em janela aprovada; troca muda mapeamento/reutiliza slots e pode alterar limites observados, manter contadores agregados, registrar a rotação, não apagar tabela para fugir dos alarmes. Não restaurar backup diretamente sobre produção. Restore drill inclui estado de quota; comparar checkpoint externo antes de aceitar tráfego, investigar perda/regressão ou relógio deslocado. Se necessidade de reset controlado, preservar evidência e reestabelecer baseline explicitamente.

## WAF e controle de custo (infra externa; não aplicado)

- Na Vercel do projeto Syswork (e não outro time), verificar que DDoS gerenciado está ativo e que todos os aliases/domínios/URLs de preview não permitem bypass. No Firewall: regra para /api/v1 e mais específicas para login, MFA/passkey, recuperação, console, importação/exportação; usar rate limiting nativo e regras gerenciadas conforme plano disponível. Começar monitoramento/log, medir falsos positivos, promover para block somente com teste e aprovação. Evitar challenge em API nativa/mobile; responder corretamente 429. Não introduzir bypass global por IP.
- Quotas/custos de invocação, egress, banco, armazenamento e serviços externos; alertas de orçamento e escalonamento antes do limite. Isolar capacidade para administração, backup e resposta a incidentes. Definir SLO de disponibilidade, latência, RTO/RPO com responsáveis e medir em carga/failover; não presumir valores de RTO/RPO por existir backup.
- Teste de carga somente em homologação própria, com limite de gasto e janela autorizada. Medir 50 veículos iniciais e headroom de clientes maiores, NAT compartilhado, latência do banco e lock contention, pool/conexões/CPU/memória, taxa de rejeição e disponibilidade. O aplicativo não protege a infraestrutura antes de receber a solicitação.

## Monitor independente e resposta

Runner separado de API/web/worker, com SYSWORK_DB_ISOLATION=1, SYSWORK_DB_NAME, SYSWORK_DB_SCHEMA, SYSWORK_PERIMETER_DEPLOYMENT_ID e SYSWORK_PERIMETER_MONITOR_DB_URL. Não montar chave HMAC, credenciais de operação/admin, tokens ou dados pessoais. O runner verifica identidade, destino e exclusividade da role. Comando de bootstrap, executado por responsável e baseline guardada em armazenamento fora do banco/host de API:

```bash
umask 077
npm run --silent security:perimeter-monitor -- snapshot > /caminho/privado/baseline.json
npm run --silent security:perimeter-monitor -- check /caminho/privado/baseline.json
```

Agendar check a cada 60 s (intervalo aceito de 10 s a 15 min; relógio da coleta até 2 min do runner). CLI retorna JSON agregado; exit 0 sem alerta, 2 com alertas, 1 com erro de configuração/storage/baseline. Preservar baseline anterior em armazenamento independente, enviar saída ao SIEM; promover atomicamente next como baseline seguinte somente após validação e arquivo da anterior. Não promover automaticamente quando houver COUNTER_REGRESSION ou falha de coleta. Ausência de execução também é alerta (heartbeat). Contadores estritamente validados e sem slots individuais. Limiares iniciais por intervalo: 100 rejeições, ou 20 e 20% das verificações, ou 10 de auth. Não são modelo antifraude; ajuste via revisão, não desative alertas para reduzir ruído.

| Sinal | Ação imediata |
|---|---|
| perimeter.denied / observe_denied, ABUSE_THRESHOLD | Confirmar volume, WAF, tipo de rota e NAT; investigar autenticação/auditoria em acesso autorizado e acionar plantão |
| perimeter.local_saturated / 503 | Verificar latência, CPU, pool, locks e DB; conter na borda, evitar crescimento irrestrito de réplicas/conexões |
| perimeter.store_unavailable / connection_lost / monitor_failure ou heartbeat ausente | Incidente de disponibilidade: verificar TLS, credenciais, grants, banco e rede, preservar falha fechada; rollback somente autorizado |
| COUNTER_REGRESSION | Investigar restore/alteração, preservar snapshot externo e trilha de implantação, não apagar/avançar baseline |
| invalid_request | Investigar aumento por classe/motivo, sem coletar conteúdo rejeitado |

Logs locais são estruturados e amostrados por categorias fixas em janelas de 10 s, com quantidade suprimida no evento seguinte; não são contagem exata, nem substituem WAF, monitor e auditoria selada. Ingestão em SIEM, retenção, acesso, alertas on-call, escalonamento manual, timestamp confiável e evidências imutáveis dependem de implantação externa. Simular incidente, teste de comunicação, isolamento, recuperação e retrospectiva; documentar tempo de detecção/resposta e responsáveis. Não registrar JWT, cookies, MFA, CNH, senha, registros brutos de clientes ou endereços IP no monitor.

## Critérios de aceite

- Unitários de política, monitor e configuração; gate de roles e injeção de grants; ensaio com duas réplicas em enforce e uma em observe, mesma base/chave, 40 chamadas concorrentes em bucket congelado, 30 admitidas, escopo de tenant, spoofing, 413/415/400, stream chunked, 429/Retry-After, 503 se storage recusa, retomada e leitura monitor independente. Testes com dados sintéticos.
- Restore drill, regressões web, API, mobile e simulação Vercel no CI. As suítes de navegador usam observe com quotas reais no banco descartável, sem bloqueio distribuído (a validação de tamanho/concorrência permanece ativa). CI verde no commit exato e aprovação independente antes de promover.
- Homologação real com WAF, TLS, montagem de chave, telemetria externa, capacidade e custos, failover e restore remoto, pentest independente. Pendentes até evidência e autorização. Não mesclar fases automaticamente, não alterar produção ou infraestrutura paga.

Referências: [OWASP API4:2023](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/), [OWASP WSTG — rate limiting](https://wstg.owasp.org/latest/16-API_Testing/06-Rate_Limiting_and_Resource_Consumption/), [Vercel request headers](https://vercel.com/docs/headers/request-headers), [Vercel DDoS mitigation](https://vercel.com/docs/vercel-firewall/ddos-mitigation).
