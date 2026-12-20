# Inventário técnico da 5.4

## Interfaces

Next App Router serve / (entrada e operação por hash), /plataforma, /site e /site/contato. O Pages Router expõe o cron e encaminha /api/v1 ao Nest local ou à instância incorporada na Vercel. Esta tabela deriva de docs/openapi.json. A coluna indica autenticação declarada. A verificação de função e objeto exige consultar o controlador e a política SQL. O cron separado exige Bearer próprio. 88 operações, 76 caminhos.

| Método | Recurso em /api/v1 | Autenticação declarada |
|---|---|---|
| GET | /health | pública / fluxo próprio |
| GET | /openapi.json | pública / fluxo próprio |
| POST | /login | pública / fluxo próprio |
| GET | /me | session ou nativeSession |
| POST | /logout | session ou nativeSession |
| POST | /switch | session ou nativeSession |
| POST | /invitations | session ou nativeSession |
| POST | /invitations/accept | pública / fluxo próprio |
| POST | /members/{id}/revoke | session ou nativeSession |
| GET | /resources | session ou nativeSession |
| POST | /registry/{kind} | session ou nativeSession |
| PATCH | /registry/{kind}/{id} | session ou nativeSession |
| GET | /customers/{id}/related | session ou nativeSession |
| POST | /customers/{id}/{kind} | session ou nativeSession |
| PATCH | /customers/{id}/{kind}/{ref} | session ou nativeSession |
| GET | /services/{id}/prices | session ou nativeSession |
| POST | /imports/{kind} | session ou nativeSession |
| GET | /orders | session ou nativeSession |
| POST | /orders | session ou nativeSession |
| GET | /orders/{id} | session ou nativeSession |
| PATCH | /orders/{id} | session ou nativeSession |
| POST | /orders/{id}/transitions | session ou nativeSession |
| POST | /orders/{id}/reopen | session ou nativeSession |
| PATCH | /orders/{id}/execution | session ou nativeSession |
| POST | /orders/{id}/payments | session ou nativeSession |
| POST | /orders/{id}/payments/{payment}/reverse | session ou nativeSession |
| POST | /orders/{id}/photos | session ou nativeSession |
| GET | /orders/{id}/photos/{photo}/link | session ou nativeSession |
| GET | /orders/{id}/photos/{photo} | session ou nativeSession |
| GET | /orders/{id}/documents/{version} | session ou nativeSession |
| GET | /exports/orders.xlsx | session ou nativeSession |
| GET | /dashboard | session ou nativeSession |
| GET | /reports | session ou nativeSession |
| GET | /audit | session ou nativeSession |
| GET | /integrations | session ou nativeSession |
| POST | /integrations/{id}/retry | session ou nativeSession |
| GET | /settings | session ou nativeSession |
| PATCH | /settings | session ou nativeSession |
| POST | /organizations | session ou nativeSession |
| POST | /branches | session ou nativeSession |
| GET | /integrations/excel/mapping | session ou nativeSession |
| PATCH | /integrations/excel/mapping | session ou nativeSession |
| GET | /integrations/excel/reconciliation | session ou nativeSession |
| GET | /alerts | session ou nativeSession |
| POST | /frota/readings | session ou nativeSession |
| GET | /frota/conflicts | session ou nativeSession |
| POST | /frota/conflicts/{id}/resolve | session ou nativeSession |
| GET | /frota/costs | session ou nativeSession |
| POST | /frota/costs/{id}/decision | session ou nativeSession |
| POST | /frota/costs/{id}/reversal | session ou nativeSession |
| GET | /frota/catalog | session ou nativeSession |
| POST | /frota/catalog/{kind} | session ou nativeSession |
| GET | /frota/intelligence | session ou nativeSession |
| GET | /frota/intelligence/{format} | session ou nativeSession |
| GET | /frota/signals | session ou nativeSession |
| POST | /frota/signals | session ou nativeSession |
| POST | /platform/demonstrations | pública / fluxo próprio |
| GET | /platform/demonstrations | controlSession |
| POST | /platform/login | pública / fluxo próprio |
| GET | /platform | controlSession |
| POST | /platform | controlSession |
| POST | /platform/logout | controlSession |
| GET | /platform/invitations/{tenant}/{branch} | controlSession |
| GET | /activation | session ou nativeSession |
| POST | /activation | session ou nativeSession |
| GET | /activation/devices | session ou nativeSession |
| POST | /activation/revoke | session ou nativeSession |
| POST | /activation/key | session ou nativeSession |
| POST | /activation/recover | pública / fluxo próprio |
| POST | /frota/supplies/reversals | session ou nativeSession |
| GET | /frota/supplies/entries | session ou nativeSession |
| GET | /frota/supplies | session ou nativeSession |
| POST | /frota/supplies | session ou nativeSession |
| GET | /frota/supplies/proof/{id} | session ou nativeSession |
| GET | /frota/operations | session ou nativeSession |
| POST | /frota/operations | session ou nativeSession |
| GET | /frota/operations/photo/{id} | session ou nativeSession |
| GET | /frota/summary | session ou nativeSession |
| GET | /frota/vehicles | session ou nativeSession |
| POST | /frota/vehicles | session ou nativeSession |
| GET | /frota/vehicles/{id} | session ou nativeSession |
| POST | /frota/vehicles/{id}/odometer | session ou nativeSession |
| POST | /frota/vehicles/{id}/tire-swaps | session ou nativeSession |
| GET | /frota/tires | session ou nativeSession |
| POST | /frota/tires | session ou nativeSession |
| GET | /frota/tires/{id} | session ou nativeSession |
| POST | /frota/tires/{id}/movements | session ou nativeSession |
| POST | /frota/tires/{id}/inspections | session ou nativeSession |

## PostgreSQL 17 após migration 026

Catálogo do banco descartável. RLS habilitada em 60 de 76 tabelas e forçada em 54. As seis tabelas de retenção têm RLS habilitada sem FORCE, com escrita direta revogada do runtime e comandos por funções SECURITY DEFINER. Ausência de RLS requer considerar grants e uso interno, especialmente em accounts, memberships e sessões. FKs listam destinos distintos, sem implicar cardinalidade. Os índices incluem PK e unicidade. Ver DDL em packages/db/migrations para colunas, chaves compostas e predicados.

| Tabela | RLS | FORCE | Índices | Referências |
|---|---|---|---:|---|
|accounts|não|não|2|-|
|attachments|sim|sim|3|accounts, branches, orders|
|audit|sim|sim|5|accounts, branches|
|benchmark_consents|sim|sim|2|accounts, organizations|
|bi_inbox|sim|sim|4|memberships|
|bi_jobs|sim|sim|2|memberships|
|bi_routes|sim|sim|2|branches, memberships|
|bi_rules|sim|sim|1|memberships|
|branches|não|não|2|organizations|
|catalog_requests|sim|sim|2|organizations|
|check_templates|sim|sim|3|branches|
|contacts|sim|sim|3|customers|
|counters|sim|sim|1|branches|
|customers|sim|sim|3|branches|
|demo_requests|sim|sim|3|-|
|depots|sim|sim|3|memberships|
|events|sim|sim|3|accounts, branches, orders|
|excel_configuration|sim|sim|1|branches|
|excel_mock|sim|sim|1|branches|
|fleet_checks|sim|sim|3|branches, check_templates, fleet_shifts, memberships|
|fleet_conflicts|sim|sim|1|accounts, branches|
|fleet_drivers|sim|sim|4|branches, memberships|
|fleet_shifts|sim|sim|4|branches, fleet_drivers, memberships, vehicles|
|fleet_usage|não|não|1|organizations|
|fleets|sim|sim|4|customers|
|fuel_logs|sim|sim|5|fleet_shifts, memberships, vehicles|
|fuel_reversals|sim|sim|2|fuel_logs, memberships|
|invitations|sim|sim|4|branches|
|items|sim|sim|3|branches, orders, services|
|login_limits|não|não|2|-|
|maintenance_orders|sim|sim|6|branches, fleet_checks, maintenance_plans, memberships, vehicles|
|maintenance_plans|sim|sim|3|branches, maintenance_services, vehicles|
|maintenance_services|sim|sim|3|branches|
|materials|sim|sim|3|memberships|
|memberships|não|não|2|accounts, branches|
|odometer_readings|sim|sim|3|accounts, branches, vehicles|
|orders|sim|sim|5|branches, memberships, vehicles|
|organizations|não|não|2|-|
|outbox|sim|sim|4|branches, orders|
|payments|sim|sim|4|accounts, branches, orders, payments|
|platform_codes|não|não|3|platform_users|
|platform_events|sim|sim|3|organizations, platform_users|
|platform_plans|sim|sim|2|-|
|platform_sessions|não|não|3|platform_users|
|platform_users|não|não|2|-|
|policies|sim|sim|1|branches|
|purchases|sim|sim|2|depots, materials, memberships, vendors|
|receipts|sim|sim|1|accounts, branches|
|recovery_keys|não|não|4|accounts|
|retention_class_definitions|sim|não|1|-|
|retention_holds|sim|não|3|organizations, platform_users, retention_class_definitions|
|retention_policies|sim|não|4|platform_users|
|retention_policy_items|sim|não|1|retention_class_definitions, retention_policies|
|retention_run_items|sim|não|1|retention_class_definitions, retention_runs|
|retention_runs|sim|não|2|platform_users, retention_policies|
|retreaders|não|não|2|-|
|revisions|sim|sim|3|branches, orders|
|schema_versions|não|não|1|-|
|service_prices|sim|sim|1|accounts, services|
|services|sim|sim|3|branches|
|sessions|não|não|4|memberships|
|stock_entries|sim|sim|5|depots, maintenance_orders, materials, memberships, purchases|
|stock_reversals|sim|sim|3|memberships, stock_entries|
|subscriptions|sim|sim|2|organizations, platform_plans|
|support_grants|sim|sim|1|memberships|
|tire_brands|não|não|2|-|
|tire_cost_decisions|sim|sim|3|accounts, tire_movements|
|tire_cost_reversals|sim|sim|3|accounts, tire_cost_decisions, tire_movements|
|tire_inspections|sim|sim|3|accounts, branches, tire_lives, tires, vehicles|
|tire_lives|sim|sim|1|retreaders, tires|
|tire_models|não|não|2|tire_brands|
|tire_movements|sim|sim|4|accounts, branches, retreaders, tire_lives, tires, vehicles|
|tire_sizes|não|não|2|-|
|tires|sim|sim|6|branches, tire_lives, tire_models, tire_sizes, vehicles|
|vehicles|sim|sim|5|branches, customers, fleets|
|vendors|sim|sim|3|memberships|
