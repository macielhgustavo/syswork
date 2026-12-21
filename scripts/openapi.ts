import {approvalRequest,approvalReview,recoveryIssue,recoveryBegin,recoveryConfirm} from "../apps/api/src/critical-controls";
import {passkeyRegistrationStart,passkeyRegistrationFinish,passkeyLoginStart,passkeyLoginFinish,passkeyRevoke} from "../apps/api/src/passkeys";
import {demoRequest,staffLogin,control,setup,recovery} from "../packages/contracts/platform";
import {notify,reversal} from "../packages/intelligence/contracts";
import {supply} from "../packages/contracts/supplies";
import {command} from "../packages/contracts/operations";
import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { mapping } from "../packages/domain/excel";
import { responses } from "../packages/contracts/responses";
import * as c from "../packages/contracts";
import * as fr from "../packages/contracts/frota";
import { filters } from "../apps/api/src/orders";
import { policy } from "../apps/api/src/settings";
const s = z.string(),
  int = z.int(),
  id = c.uuid,
  flag = z.boolean();
const obj = z.strictObject;
const body = (shape: Record<string, z.ZodType>) => obj(shape);
const ack = obj({ ok: flag }),
  recordId = obj({ id });
const schemas: Record<string, z.ZodType> = {
  Login: c.login,
  Invitation: c.invite,
  Accept: c.redeem,
  CreateOrder: c.create,
  EditOrder: c.edit,
  Transition: c.transition,
  Payment: c.payment,
  Customer: c.customer,
  Vehicle: c.vehicle,
  Service: c.service,
  Policy: policy,
  Filters: filters,
};
const schema = (v: z.ZodType) =>
  z.toJSONSchema(v, {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "any",
  });
const components: Record<string, any> = Object.fromEntries(
  Object.entries(schemas).map(([k, v]) => [k, schema(v)]),
);
const paths: Record<string, any> = {};
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
type Spec = {
  request?: string | z.ZodType;
  response?: z.ZodType;
  binary?: string;
  public?: boolean;
  query?: string[];
  params?: Record<string, string[]>;
};
function endpoint(method: string, path: string, summary: string, o: Spec = {}) {
  const write = method !== "get";
  const output = o.response ?? responses[method + " " + path];
  if (!output && !o.binary)
    throw Error("Resposta sem documentação: " + method + " " + path);
  const parameters: any[] = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({
    name: m[1],
    in: "path",
    required: true,
    schema: o.params?.[m[1]]
      ? { type: "string", enum: o.params[m[1]] }
      : m[1] === "version"
        ? { type: "integer" }
        : { type: "string", format: "uuid" },
  }));
  for (const name of o.query || [])
    parameters.push({
      name,
      in: "query",
      required: ["until", "sig"].includes(name) || (path.startsWith("/frota/intelligence") && ["from","to","report"].includes(name)),
      schema:
        name === "days"
          ? { type: "integer", enum: [7, 30, 90] }
          : name === "until" || name === "cursor"
            ? { type: "integer" }
            : name === "from" || name === "to"
              ? { type: "string", format: "date" }
              : name === "assignee" || name === "service"
                ? { type: "string", format: "uuid" }
                : { type: "string" },
    });
  if (write)
    parameters.push({
      name: "X-Syswork-Request",
      in: "header",
      required: true,
      schema: { type: "string", const: "1" },
    });
  if (write && ["/invitations","/members/{id}/revoke","/frota/costs/{id}/decision","/frota/costs/{id}/reversal","/frota/supplies/reversals"].includes(path))
    parameters.push({name:"X-Syswork-Approval",in:"header",required:false,description:"Obrigatório quando a política de dupla autorização está ativa; aprovação exata de uso único.",schema:{type:"string",format:"uuid"}});
  if (!o.public && !path.startsWith("/platform"))
    parameters.push({
      name: "X-Syswork-Member",
      in: "header",
      required: false,
      description: "Membership esperada. Obrigatório para o cliente de sync.",
      schema: { type: "string", format: "uuid" },
    });
  if(path==="/login")parameters.push({name:"X-Syswork-Native",in:"header",required:false,description:"Valor 1 solicita sessão Bearer em vez de cookie.",schema:{type:"string",enum:["1"]}});
  const entry: any = {
    summary,
    operationId: method + "_" + path.replace(/[^a-z0-9]+/gi, "_"),
    security: o.public ? [] : path.startsWith("/platform")?[{controlSession:[]}]:[{ session: [] },{ nativeSession: [] }],
    parameters,
    responses: {
      [method === "post" ? "201" : "200"]: {
        description: "Operação concluída",
        content: o.binary
          ? { [o.binary]: { schema: { type: "string", format: "binary" } } }
          : {
              "application/json": {
                schema: output ? schema(output) : {},
              },
            },
      },
      default: {
        description: "Erro tipado",
        content: { "application/json": { schema: ref("Error") } },
      },
    },
  };
  if (o.request)
    entry.requestBody = {
      required: true,
      content: {
        "application/json": {
          schema:
            typeof o.request === "string" ? ref(o.request) : schema(o.request),
        },
      },
    };
  (paths[path] ??= {})[method] = entry;
}
components.Error = {
  type: "object",
  required: ["code", "message", "correlationId"],
  properties: {
    code: { type: "string" },
    message: { type: "string" },
    correlationId: { type: "string", format: "uuid" },
    detail: {},
  },
};
const consent = { mutationId: id, reason: s.min(1).max(500) };
const listFilters = ["q", "status", "from", "to", "assignee", "service"];
endpoint("get", "/health", "Verificar conexão com PostgreSQL", {
  public: true,
  response: obj({ status: s }),
});
endpoint("get", "/openapi.json", "Ler contrato da API", { public: true });
const sessionResult=obj({ok:flag,accessToken:z.string().regex(/^[0-9a-f]{64}$/).optional()});
endpoint("post", "/login", "Abrir sessão web de 8h ou nativa de até 5h", {
  public: true,
  request: "Login",
  response: sessionResult,
});
const passkeyOptions=obj({id,options:z.looseObject({})});
endpoint("get","/identity/passkeys","Consultar chaves de acesso",{response:obj({configured:flag,credentials:z.array(obj({credential_id:s,label:s,created_at:s,last_used_at:s.nullable(),backed_up:flag}))})});
endpoint("post","/identity/passkeys/register/options","Iniciar cadastro WebAuthn com senha e MFA",{request:passkeyRegistrationStart,response:passkeyOptions});
endpoint("post","/identity/passkeys/register/verify","Verificar cadastro WebAuthn",{request:passkeyRegistrationFinish,response:ack});
endpoint("post","/identity/passkeys/login/options","Iniciar autenticação WebAuthn após senha",{public:true,request:passkeyLoginStart,response:passkeyOptions});
endpoint("post","/identity/passkeys/login/verify","Autenticar chave de acesso e emitir sessão web",{public:true,request:passkeyLoginFinish,response:sessionResult});
endpoint("post","/identity/passkeys/revoke","Revogar chave de acesso e todas as sessões",{request:passkeyRevoke,response:ack});
endpoint("get","/identity/mfa","Consultar configuração de segundo fator",{response:obj({enabled:flag,configured:flag})});
endpoint("post","/identity/mfa/enroll","Iniciar cadastro de autenticador e emitir códigos de recuperação; expira em 10 min",{request:obj({password:z.string().min(1).max(100)}),response:obj({version:id,secret:s,recoveryCodes:z.array(s).length(8),expiresInSeconds:z.literal(600)})});
endpoint("post","/identity/mfa/confirm","Confirmar autenticador e revogar sessões",{request:obj({version:id,code:z.string().regex(/^\d{6}$/)}),response:ack});
endpoint("get","/identity/security","Consultar autorizações críticas e sinais de segurança",{response:obj({required:flag,recovery:flag,approvals:z.array(z.looseObject({})),alerts:z.array(z.looseObject({}))})});
endpoint("post","/identity/security/approvals","Solicitar autorização com nova prova TOTP",{request:approvalRequest,response:obj({id,expiresInSeconds:int})});
endpoint("post","/identity/security/approvals/{id}/review","Revisar autorização por ator independente",{request:approvalReview,response:ack});
endpoint("post","/identity/security/recovery/issue","Emitir token assistido de uso único após aprovação",{request:recoveryIssue,response:obj({token:s,expiresInSeconds:int})});
endpoint("post","/identity/security/recovery/begin","Iniciar novo autenticador com token assistido e senha",{public:true,request:recoveryBegin,response:obj({version:id,secret:s,recoveryCodes:z.array(s).length(8)})});
endpoint("post","/identity/security/recovery/confirm","Ativar novo autenticador e revogar credenciais anteriores",{public:true,request:recoveryConfirm,response:ack});
endpoint("get", "/me", "Identidade, unidade e memberships ativas");
endpoint("post", "/logout", "Encerrar sessão", { response: ack });
endpoint("post", "/switch", "Trocar unidade e rotacionar sessão", {
  request: obj({ member: id }),
  response: sessionResult,
});
endpoint("post", "/invitations", "Gerar convite de uso único por 24 horas", {
  request: "Invitation",
  response: obj({ token: s, tenant: id, branch: id }),
});
endpoint(
  "post",
  "/invitations/accept",
  "Resgatar convite e validar conta existente",
  { public: true, request: "Accept", response: ack },
);
endpoint("post", "/members/{id}/revoke", "Revogar associação e sessões", {
  response: ack,
});
endpoint(
  "get",
  "/resources",
  "Catálogo, clientes, veículos, frotas, política e equipe autorizados",
);
const registry = { kind: ["customers", "vehicles", "services"] };
endpoint("post", "/registry/{kind}", "Criar cadastro na unidade", {
  request: z.union([c.customer, c.vehicle, c.service]),
  params: registry,
  response: recordId,
});
endpoint("patch", "/registry/{kind}/{id}", "Alterar preço ou disponibilidade", {
  request: body({ active: flag.optional(), price: c.price.optional() }),
  params: registry,
  response: recordId,
});
endpoint("get", "/customers/{id}/related", "Consultar contatos e frotas");
const related = { kind: ["contacts", "fleets"] };
endpoint("post", "/customers/{id}/{kind}", "Cadastrar vínculo", {
  request: c.customer,
  params: related,
  response: recordId,
});
endpoint(
  "patch",
  "/customers/{id}/{kind}/{ref}",
  "Alterar disponibilidade do vínculo",
  { params: related, request: body({ active: flag }), response: recordId },
);
endpoint("get", "/services/{id}/prices", "Consultar histórico de preços");
endpoint("post", "/imports/{kind}", "Mapear, validar e confirmar CSV ou XLSX", {
  params: registry,
  request: body({
    format: z.enum(["csv", "xlsx"]),
    delimiter: z.enum([";", ","]).optional(),
    mapping: z.record(s, s),
    data: s.max(1400000),
    confirm: flag,
    mutationId: id,
  }),
});
endpoint("get", "/orders", "Consultar 50 OS por página", {
  query: [...listFilters, "cursor"],
});
endpoint("post", "/orders", "Criar rascunho idempotente", {
  request: "CreateOrder",
});
endpoint(
  "get",
  "/orders/{id}",
  "Obter OS, itens, histórico, fotos e recebimentos",
);
endpoint("patch", "/orders/{id}", "Substituir dados do rascunho por versão", {
  request: "EditOrder",
});
endpoint("post", "/orders/{id}/transitions", "Aplicar transição por versão", {
  request: "Transition",
});
endpoint(
  "post",
  "/orders/{id}/reopen",
  "Iniciar correção mantendo o PDF histórico",
  { request: body({ ...consent, baseVersion: int.positive() }) },
);
endpoint(
  "patch",
  "/orders/{id}/execution",
  "Atualizar dados operacionais na execução",
  {
    request: body({
      mutationId: id,
      baseVersion: int.positive(),
      km: int.nonnegative().nullable(),
      occurrence: s.max(2000),
      method: c.draft.shape.method.removeDefault().optional(),
    }),
  },
);
endpoint("post", "/orders/{id}/payments", "Registrar recebimento simples", {
  request: "Payment",
  response: recordId,
});
endpoint(
  "post",
  "/orders/{id}/payments/{payment}/reverse",
  "Registrar lançamento compensatório",
  { request: body(consent), response: recordId },
);
endpoint(
  "post",
  "/orders/{id}/photos",
  "Validar e gravar foto com UUID estável",
  { request: body({ id, data: s.max(5600000) }), response: recordId },
);
endpoint(
  "get",
  "/orders/{id}/photos/{photo}/link",
  "Gerar link de 60 segundos vinculado à sessão",
  { response: obj({ url: s }) },
);
endpoint("get", "/orders/{id}/photos/{photo}", "Ler JPEG autorizado", {
  query: ["until", "sig"],
  binary: "image/jpeg",
});
endpoint(
  "get",
  "/orders/{id}/documents/{version}",
  "Baixar PDF da revisão fechada",
  { binary: "application/pdf" },
);
endpoint("get", "/exports/orders.xlsx", "Baixar workbook com abas OS e Itens", {
  query: listFilters,
  binary: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
});
endpoint("get", "/dashboard", "Consultar KPIs, série diária e distribuição", {
  query: ["days", "assignee", "service"],
});
endpoint(
  "get",
  "/reports",
  "Consultar indicadores e rankings da coorte de abertura",
  { query: listFilters },
);
endpoint("get", "/audit", "Consultar eventos da unidade");
endpoint("get", "/integrations", "Consultar eventos do adaptador Excel local");
endpoint("post", "/integrations/{id}/retry", "Reprocessar evento em falha", {
  response: ack,
});
endpoint("get", "/settings", "Consultar política da unidade", {
  response: policy,
});
endpoint("patch", "/settings", "Configurar fechamento, descontos e fuso", {
  request: "Policy",
  response: policy,
});
endpoint("post", "/organizations", "Criar organização e primeira unidade", {
  request: body({ name: s, slug: s, unit: s, timezone: s }),
  response: obj({ member: id }),
});
endpoint("post", "/branches", "Criar filial e membership administrativa", {
  request: body({ name: s }),
  response: obj({ member: id }),
});
endpoint(
  "get",
  "/integrations/excel/mapping",
  "Consultar mapeamento das colunas locais",
  { response: mapping },
);
endpoint(
  "patch",
  "/integrations/excel/mapping",
  "Definir mapeamento para novos eventos",
  { request: mapping, response: mapping },
);
endpoint(
  "get",
  "/integrations/excel/reconciliation",
  "Comparar IDs, versões e conteúdo do adaptador local",
);
endpoint(
  "get",
  "/alerts",
  "Pendências operacionais ativas sem duplicação por entidade",
);
const fleetRows = z.object({ rows: z.array(z.looseObject({ id })) });
endpoint("get","/frota/adjustments","Correções da filial em demonstração",{response:z.looseObject({})});
endpoint("post","/frota/adjustments/preview","Simular impacto na vida do pneu",{request:fr.adjustment,response:z.looseObject({})});
endpoint("post","/frota/adjustments","Propor correção com prévia conferida",{request:fr.adjustmentSubmit,response:obj({id})});
endpoint("post","/frota/adjustments/{id}/review","Decidir correção como segundo operador",{request:fr.adjustmentReview,response:obj({id})});
const fleetKinds = { kind: [...fr.catalogKinds] };
endpoint("post", "/frota/readings", "Sincronizar aferição ou hodômetro com o identificador original", {
  request: fr.reading, response: obj({ id, state: z.enum(["registrada","conflito"]) }),
});
endpoint("get", "/frota/conflicts", "Consultar leituras para conferência e decisões", { response: fleetRows });
endpoint("post", "/frota/conflicts/{id}/resolve", "Resolver leitura da filial com justificativa do gestor", {
  request: fr.resolution, response: recordId,
});
endpoint("get", "/frota/costs", "Custos da filial, situação e histórico de decisão (admin, gestor e financeiro)", { response: fleetRows });
endpoint("post", "/frota/costs/{id}/decision", "Aprovar ou rejeitar custo do movimento (gestor ou financeiro)", {
  request: fr.costDecision, response: obj({ id, decision: z.enum(["aprovado","rejeitado"]) }),
});
endpoint("post", "/frota/costs/{id}/reversal", "Estornar decisão ativa de custo com motivo, preservando histórico e auditoria", {
  request: fr.costReversal, response: obj({ id, movement: id }),
});
endpoint("get", "/frota/catalog", "Catálogo comum de marcas, modelos, medidas e recapadoras", {
  response: z.object({
    brands: z.array(z.looseObject({ id })),
    models: z.array(z.looseObject({ id })),
    sizes: z.array(z.looseObject({ id })),
    retreaders: z.array(z.looseObject({ id })),
  }),
});
endpoint("post", "/frota/catalog/{kind}", "Acrescentar item ao catálogo comum (gestor de frota)", {
  request: z.union([fr.catalogEntry.brands, fr.catalogEntry.models, fr.catalogEntry.sizes]),
  params: fleetKinds,
  response: recordId,
});
const biQuery=["from","to","report","unit","vehicle","category","group","page"];
endpoint("get","/frota/intelligence","Inteligência da frota por período e filial",{query:biQuery,response:z.looseObject({columns:z.array(s),rows:z.array(z.array(z.union([s,z.number(),z.null()]))),total:int})});
endpoint("get","/frota/intelligence/{format}","Exportar PDF ou XLSX",{params:{format:["pdf","xlsx"]},query:biQuery,binary:"application/octet-stream"});
endpoint("get","/frota/signals","Avisos pessoais",{query:["page","history"],response:z.looseObject({unread:int})});
endpoint("post","/platform/demonstrations","Solicitar contato comercial",{public:true,request:demoRequest,response:z.object({received:z.literal(true)})});
endpoint("get","/platform/demonstrations","Consultar solicitações comerciais",{query:["page"],response:z.looseObject({})});
endpoint("post","/platform/login","Acesso da equipe interna",{public:true,request:staffLogin,response:z.looseObject({})});
endpoint("get","/platform","Contratos, moderação, catálogo e evidências de retenção",{query:["page"],response:z.looseObject({})});
endpoint("post","/platform","Comando administrativo auditado, incluindo rascunho, aprovação, bloqueios e execução de retenção",{request:control,response:z.looseObject({})});
endpoint("post","/platform/logout","Encerrar sessão interna",{response:z.looseObject({})});
endpoint("get","/platform/invitations/{tenant}/{branch}","Convites iniciais",{response:z.array(z.looseObject({}))});
endpoint("get","/activation","Implantação da filial",{response:z.looseObject({})});
endpoint("post","/activation","Importações, parâmetros e suporte",{request:setup,response:z.looseObject({})});
endpoint("get","/activation/devices","Sessões pessoais",{response:z.array(z.looseObject({}))});
endpoint("post","/activation/revoke","Revogar sessão",{request:obj({id}),response:z.looseObject({})});
endpoint("post","/activation/key","Emitir chave de recuperação",{request:obj({password:s}),response:z.looseObject({})});
endpoint("post","/activation/recover","Recuperação de conta",{public:true,request:recovery,response:z.looseObject({})});
endpoint("post","/frota/signals","Avaliar regras, configurar ou marcar leitura",{request:notify,response:z.looseObject({})});
endpoint("post","/frota/supplies/reversals","Estornar combustível, recebimento ou material com compensação integral",{request:reversal,response:obj({id})});
endpoint("get","/frota/supplies/entries","Histórico por material e depósito",{response:z.looseObject({rows:z.array(z.looseObject({id}))})});
endpoint("get","/frota/supplies","Saldos, pedidos e abastecimentos da filial",{response:z.looseObject({fills:z.array(z.looseObject({id}))})});
endpoint("post","/frota/supplies","Comando de abastecimento, estoque e compras",{request:supply,response:z.looseObject({id})});
endpoint("get","/frota/supplies/proof/{id}","Comprovante privado",{response:obj({data:s})});
endpoint("get","/frota/operations","Painel operacional autorizado por função e filial",{response:z.looseObject({today:s,orders:z.array(z.looseObject({id}))})});
endpoint("post","/frota/operations","Comando idempotente de escala, inspeção ou manutenção",{request:command,response:z.looseObject({id})});
endpoint("get","/frota/operations/photo/{id}","Evidência privada da inspeção",{response:obj({data:s})});
endpoint("get", "/frota/cpk-basis", "Memória do CPK acumulado da filial, 20 pneus por página", {
  query: ["page","group"], response: z.object({updated:s, matches:int, total:int, pending:int, eligible:int, unpaid:int, amount:int, distance:int, cpk:int.nullable(),
    rows:z.array(z.object({id:s,fire_number:s,brand:s,model:s,size:s,life:int,cost:int,km:int,basis:z.enum(["incluido","parcial","distancia","evidencia"])}))})
});
endpoint("get", "/frota/summary", "Indicadores da filial conforme permissões do vínculo", { response: fr.summary });
endpoint("get", "/frota/vehicles", "Listar veículos da frota própria", { response: fleetRows });
endpoint("post", "/frota/vehicles", "Cadastrar veículo da frota própria", {
  request: fr.fleetVehicle,
  response: fr.idVersion,
});
endpoint("get", "/frota/vehicles/{id}", "Mapa de eixos com o pneu de cada posição", {
  response: z.object({
    vehicle: z.looseObject({ id }),
    positions: z.array(z.looseObject({ code: s })),
  }),
});
endpoint("post", "/frota/vehicles/{id}/odometer", "Registrar hodômetro manualmente", {
  request: fr.odometer,
  response: obj({ id, km: int }),
});
endpoint("post", "/frota/vehicles/{id}/tire-swaps", "Trocar dois pneus montados no veículo pelas posições e versões atuais", {
  request: fr.tireSwap,
  response: fr.tireSwapResult,
});
endpoint("get", "/frota/tires", "Listar pneus com CPK", {
  query: ["status", "q"],
  response: fleetRows,
});
endpoint("post", "/frota/tires", "Cadastrar pneu e sua primeira vida", {
  request: fr.tireCreate,
  response: fr.idVersion,
});
endpoint("get", "/frota/tires/{id}", "Detalhe do pneu: vidas, movimentações e aferições", {
  response: z.object({
    tire: z.looseObject({ id }),
    lives: z.array(z.looseObject({ life: int })),
    movements: z.array(z.looseObject({ id })),
    inspections: z.array(z.looseObject({ id })),
  }),
});
endpoint("post", "/frota/tires/{id}/movements", "Montar, rodiziar, retirar, recapar, consertar ou descartar", {
  request: fr.tireMovement,
  response: z.object({ id, version: int, status: s }),
});
endpoint("post", "/frota/tires/{id}/inspections", "Registrar aferição de sulco (3 pontos) e pressão", {
  request: fr.tireInspection,
  response: z.object({ id, minGroove: int, belowLegal: flag, level: s }),
});
const doc = {
  openapi: "3.1.0",
  info: {
    title: "Syswork · API de oficina, frota e plataforma",
    version: "0.1.0",
    description:
      "BRL em centavos, quantidade em milésimos, datas ISO 8601. Erros de domínio 422, conflito 409, sessão 401, permissão 403, recurso fora do escopo 404 e taxa 429.",
  },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      controlSession:{type:"apiKey",in:"cookie",name:"sw_control"},
      nativeSession: { type:"http",scheme:"bearer",bearerFormat:"opaque" },
      session: { type: "apiKey", in: "cookie", name: "sw_session" },
    },
    schemas: components,
  },
  paths,
};
const file = "docs/openapi.json",
  json = JSON.stringify(doc, null, 2) + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== json)
    throw Error("OpenAPI desatualizado. Execute npm run api:spec.");
} else writeFileSync(file, json);
console.log(
  Object.values(paths).reduce((n, x) => n + Object.keys(x).length, 0) +
    " operações documentadas.",
);
