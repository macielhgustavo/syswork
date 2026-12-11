import { getPolicy } from "./settings";
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import * as c from "../../../packages/contracts";
import {
  canMove,
  lineAmount,
  states,
  totals,
  transitions,
  type State,
} from "../../../packages/domain";
import type { Db } from "../../../packages/db";
import {
  audit,
  Fault,
  once,
  permit,
  requireThat,
  scoped,
  type Actor,
} from "./security";
export async function order(db: Db, a: Actor, id: string, lock = false) {
  c.uuid.parse(id);
  const row = (
    await db.query(
      "select * from orders where id=$1 and ($2::text<>'tecnico' or assignee=$3)" +
        (lock ? " for update" : ""),
      [id, a.role, a.actor],
    )
  ).rows[0];
  requireThat(row, 404, "Ordem de serviço não encontrada.", "AUSENTE");
  return row;
}
export async function detail(db: Db, a: Actor, id: string) {
  const row = await order(db, a, id);
  const rows = async (sql: string) => (await db.query(sql, [id])).rows;
  return {
    ...row,
    items: await rows(
      "select id,service,name,quantity,price,amount from items where order_id=$1 order by name,id",
    ),
    events: await rows(
      "select actor_name,action,version,reason,at from events where order_id=$1 order by at,id",
    ),
    payments:
      a.role === "tecnico"
        ? []
        : await rows(
            "select id,amount,method,at,reversal_of from payments where order_id=$1 order by at,id",
          ),
    attachments: await rows(
      "select id,at from attachments where order_id=$1 order by at",
    ),
    revisions: await rows(
      "select version from revisions where order_id=$1 order by version",
    ),
  };
}
async function track(
  db: Db,
  a: Actor,
  id: string,
  version: number,
  action: string,
  reason = "",
) {
  await db.query(
    "insert into events(order_id,actor,actor_name,action,reason,version) values($1,$2,$3,$4,$5,$6)",
    [id, a.actor, a.name, action, reason, version],
  );
  await audit(db, a, action, id, { version });
}
function checkVersion(row: { version: number }, version: number) {
  if (row.version !== version)
    throw new Fault(
      409,
      "CONFLITO",
      "A OS mudou em outro dispositivo. Revise a versão atual.",
      { version: row.version },
    );
}
export async function saveDraft(
  db: Db,
  a: Actor,
  id: string,
  baseVersion: number,
  data: c.Draft,
) {
  permit(a, "draft");
  let previousOpened: string | null = null;
  if (baseVersion) {
    const old = await order(db, a, id, true);
    previousOpened = new Date(old.opened_at).toISOString();
    checkVersion(old, baseVersion);
    requireThat(
      old.status === "rascunho",
      422,
      "Somente rascunhos podem ser editados.",
    );
  }
  const veh = data.vehicle
    ? (
        await db.query(
          "select v.plate,v.fleet,c.name from vehicles v join customers c on c.id=v.customer where v.id=$1 and v.active and c.active for share",
          [data.vehicle],
        )
      ).rows[0]
    : null;
  requireThat(
    !data.vehicle || veh,
    422,
    "Veículo ou cliente inativo ou indisponível.",
  );
  const assignee = data.assignee
    ? (
        await db.query(
          "select u.name from accounts u join memberships m on m.actor=u.id where m.tenant=$1 and m.branch=$2 and u.id=$3 and m.active and u.active and m.role in ('admin','gestor','tecnico') for share of m",
          [a.tenant, a.branch, data.assignee],
        )
      ).rows[0]
    : null;
  requireThat(!data.assignee || assignee, 422, "Responsável indisponível.");
  if (data.discount) permit(a, "catalog");
  const lines = [];
  const snapshots = baseVersion
    ? (
        await db.query(
          "select service,price,name from items where order_id=$1",
          [id],
        )
      ).rows
    : [];
  for (const line of data.lines) {
    if ("service" in line) {
      const service =
        snapshots.find((i) => i.service === line.service) ??
        (
          await db.query(
            "select name,price from services where id=$1 and active for share",
            [line.service],
          )
        ).rows[0];
      requireThat(service, 422, "Serviço indisponível.");
      requireThat(
        service.price === line.expectedPrice,
        409,
        "Preço mudou. Revise o catálogo antes de confirmar.",
        "PRECO",
      );
      lines.push({
        service: line.service,
        name: service.name,
        price: service.price,
        quantity: line.quantity,
      });
    } else {
      permit(a, "catalog");
      lines.push({ ...line, service: null });
    }
  }
  let values;
  try {
    values = totals(lines, data.discount);
  } catch (e) {
    throw new Fault(422, "VALOR", (e as Error).message);
  }
  const policy = await getPolicy(db, a.timezone);
  requireThat(
    data.discount * 10000 <= values.subtotal * policy.discount_bps,
    422,
    "Desconto acima do limite da unidade.",
  );
  requireThat(
    !data.method || policy.methods.includes(data.method),
    422,
    "Forma de pagamento indisponível.",
  );
  const params = [
    id,
    data.vehicle,
    veh?.name || "",
    veh?.plate || "",
    data.driver,
    data.seller,
    data.fleet || veh?.fleet || "",
    data.km,
    data.occurrence,
    data.method,
    data.assignee,
    assignee?.name || "",
    values.subtotal,
    data.discount,
  ];
  let result;
  if (!baseVersion) {
    const seq = (
      await db.query(
        "insert into counters(value) values(1) on conflict(tenant,branch) do update set value=counters.value+1 returning value",
      )
    ).rows[0].value;
    result = await db.query(
      "insert into orders(id,vehicle,customer_name,plate,driver,seller,fleet,km,occurrence,method,assignee,assignee_name,subtotal,discount,number) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id,version,number,total",
      [...params, seq],
    );
  } else {
    result = await db.query(
      "update orders set vehicle=$2,customer_name=$3,plate=$4,driver=$5,seller=$6,fleet=$7,km=$8,occurrence=$9,method=$10,assignee=$11,assignee_name=$12,subtotal=$13,discount=$14,version=version+1,updated_at=now() where id=$1 returning id,version,number,total",
      params,
    );
    await db.query("delete from items where order_id=$1", [id]);
  }
  if (
    data.openedAt &&
    new Date(data.openedAt).toISOString() !== previousOpened
  ) {
    permit(a, "manage");
    requireThat(
      Date.parse(data.openedAt) <= Date.now() + 60000,
      422,
      "A data de abertura deve ser atual ou anterior.",
    );
    await db.query("update orders set opened_at=$2 where id=$1", [
      id,
      data.openedAt,
    ]);
    await audit(db, a, "abertura.ajustada", id, {
      previous: previousOpened,
      current: data.openedAt,
    });
  }
  for (const line of lines)
    await db.query(
      "insert into items(order_id,service,name,quantity,price,amount) values($1,$2,$3,$4,$5,$6)",
      [
        id,
        line.service,
        line.name,
        line.quantity,
        line.price,
        lineAmount(line.quantity, line.price),
      ],
    );
  await track(
    db,
    a,
    id,
    result.rows[0].version,
    baseVersion ? "Rascunho editado" : "OS criada",
  );
  return result.rows[0];
}
export async function move(
  db: Db,
  a: Actor,
  id: string,
  input: z.infer<typeof c.transition>,
) {
  const row = await order(db, a, id, true);
  checkVersion(row, input.baseVersion);
  requireThat(canMove(a.role, input.next), 403, "Transição sem permissão.");
  requireThat(
    transitions[row.status as State].includes(input.next),
    422,
    "Transição indisponível neste estado.",
  );
  if (input.next === "cancelada")
    requireThat(
      input.reason.length > 0,
      422,
      "Informe o motivo do cancelamento.",
    );
  if (input.next === "atribuida")
    requireThat(
      row.assignee,
      422,
      "Selecione o alinhador no rascunho antes da atribuição.",
    );
  if (input.next === "aberta" || input.next === "concluida") {
    requireThat(row.plate, 422, "Selecione um veículo com placa.");
    requireThat(row.assignee, 422, "Selecione o alinhador.");
    requireThat(
      (await db.query("select id from items where order_id=$1 limit 1", [id]))
        .rowCount,
      422,
      "Inclua pelo menos um serviço.",
    );
  }
  if (input.next === "concluida") {
    const p = await getPolicy(db, a.timezone);
    requireThat(
      !p.require_km || row.km !== null,
      422,
      "Quilometragem obrigatória para concluir.",
    );
    requireThat(
      !p.require_method || row.method,
      422,
      "Forma de pagamento obrigatória para concluir.",
    );
    requireThat(
      !p.require_photo ||
        (
          await db.query(
            "select id from attachments where order_id=$1 limit 1",
            [id],
          )
        ).rowCount,
      422,
      "Anexe um comprovante antes de concluir.",
    );
  }
  const updated = (
    await db.query(
      "update orders set version=version+1, status=$2::order_state, updated_at=now(), completed_at=case when $2::order_state='concluida' then now() else completed_at end where id=$1 returning id,status,version,total",
      [id, input.next],
    )
  ).rows[0];
  await track(db, a, id, updated.version, states[input.next], input.reason);
  if (["concluida", "cancelada"].includes(input.next)) {
    const snapshot = {
      ...(await detail(db, a, id)),
      org: a.org,
      unit: a.unit,
      timezone: a.timezone,
    };
    if (input.next === "concluida")
      await db.query(
        "insert into revisions(order_id,version,snapshot) values($1,$2,$3)",
        [id, updated.version, snapshot],
      );
    const config = (await db.query("select mapping from excel_configuration"))
      .rows[0];
    await db.query(
      "insert into outbox(order_id,version,payload) values($1,$2,$3)",
      [id, updated.version, { ...snapshot, excelMapping: config?.mapping }],
    );
  }
  return updated;
}
export const filters = z
  .object({
    q: z.string().max(100).default(""),
    status: z.enum(Object.keys(states) as [State, ...State[]]).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    assignee: c.uuid.optional(),
    service: c.uuid.optional(),
    cursor: z.coerce.number().int().positive().optional(),
  })
  .strict()
  .refine((v) => !v.from || !v.to || v.from <= v.to, "Período inválido.");
export function queryScope(a: Actor, f: z.infer<typeof filters>) {
  const args: unknown[] = [a.role, a.actor];
  const clauses = ["($1::text<>'tecnico' or o.assignee=$2)"];
  const add = (sql: string, value: unknown) => {
    args.push(value);
    clauses.push(sql.replaceAll("?", "$" + args.length));
  };
  if (f.q)
    add(
      "strpos(lower(concat_ws(' ',o.plate,o.customer_name,'OS-'||lpad(o.number::text,greatest(4,length(o.number::text)),'0'),o.number)),lower(?))>0",
      f.q,
    );
  if (f.status) add("o.status=?", f.status);
  if (f.assignee) add("o.assignee=?", f.assignee);
  if (f.service)
    add(
      "exists(select 1 from items i where i.order_id=o.id and i.service=?)",
      f.service,
    );
  if (f.from)
    add(
      "o.opened_at >= (?::date::timestamp at time zone '" +
        safeZone(a.timezone) +
        "')",
      f.from,
    );
  if (f.to)
    add(
      "o.opened_at < ((?::date+1)::timestamp at time zone '" +
        safeZone(a.timezone) +
        "')",
      f.to,
    );
  if (f.cursor) add("o.number<?", f.cursor);
  return { where: clauses.join(" and "), args };
}
function safeZone(zone: string) {
  requireThat(
    /^[A-Za-z0-9_/+-]+$/.test(zone),
    500,
    "Fuso da unidade inválido.",
  );
  return zone;
}
@Controller("orders")
export class Orders {
  @Get() async list(@Req() req: Request, @Query() raw: unknown) {
    return scoped(req, async (db, a) => {
      const f = filters.parse(raw);
      const { where, args } = queryScope(a, f);
      const rows = (
        await db.query(
          "select o.* from orders o where " +
            where +
            " order by o.number desc limit 51",
          args,
        )
      ).rows;
      return {
        rows: rows.slice(0, 50),
        cursor: rows.length > 50 ? rows[49].number : null,
      };
    });
  }
  @Get(":id") async one(@Req() req: Request, @Param("id") id: string) {
    return scoped(req, (db, a) => detail(db, a, id));
  }
  @Post() async create(@Req() req: Request, @Body() raw: unknown) {
    const v = c.create.parse(raw);
    return scoped(req, (db, a) => {
      permit(a, "draft");
      return once(db, a, v.mutationId, "create", v, () =>
        saveDraft(db, a, v.entityId, 0, v.data),
      );
    });
  }
  @Patch(":id") async edit(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const v = c.edit.parse(raw);
    requireThat(v.entityId === id, 422, "Referência divergente.");
    return scoped(req, (db, a) => {
      permit(a, "draft");
      return once(db, a, v.mutationId, "edit", v, () =>
        saveDraft(db, a, id, v.baseVersion, v.data),
      );
    });
  }
  @Post(":id/transitions") async transition(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const v = c.transition.parse(raw);
    return scoped(req, async (db, a) => {
      await order(db, a, id);
      requireThat(canMove(a.role, v.next), 403, "Transição sem permissão.");
      return once(db, a, v.mutationId, id + "/move", v, () =>
        move(db, a, id, v),
      );
    });
  }
  @Post(":id/reopen") async reopen(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const v = z
      .strictObject({
        mutationId: c.uuid,
        baseVersion: z.int().positive(),
        reason: z.string().trim().min(1).max(500),
      })
      .parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "manage");
      return once(db, a, v.mutationId, id + "/reopen", v, async () => {
        const o = await order(db, a, id, true);
        checkVersion(o, v.baseVersion);
        requireThat(
          o.status === "concluida" &&
            (await getPolicy(db, a.timezone)).allow_reopen,
          422,
          "Reabertura indisponível pela política ou estado.",
        );
        const balance = (
          await db.query(
            "select coalesce(sum(amount),0)::int received from payments where order_id=$1",
            [id],
          )
        ).rows[0].received;
        requireThat(
          balance === 0,
          422,
          "Estorne os recebimentos antes de reabrir.",
        );
        const updated = (
          await db.query(
            "update orders set version=version+1,status='rascunho',completed_at=null,updated_at=now() where id=$1 returning id,version,status",
            [id],
          )
        ).rows[0];
        await track(
          db,
          a,
          id,
          updated.version,
          "Reabertura para correção",
          v.reason,
        );
        const config = (
          await db.query("select mapping from excel_configuration")
        ).rows[0];
        await db.query(
          "insert into outbox(order_id,version,payload) values($1,$2,$3)",
          [
            id,
            updated.version,
            {
              ...(await detail(db, a, id)),
              org: a.org,
              unit: a.unit,
              timezone: a.timezone,
              excelMapping: config?.mapping,
            },
          ],
        );
        return updated;
      });
    });
  }
  @Patch(":id/execution") async execution(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const v = z
      .strictObject({
        mutationId: c.uuid,
        baseVersion: z.int().positive(),
        km: z.int().min(0).max(99999999).nullable(),
        occurrence: z.string().trim().max(2000),
        method: c.draft.shape.method.removeDefault().optional(),
      })
      .parse(raw);
    return scoped(req, async (db, a) => {
      requireThat(
        ["admin", "gestor", "tecnico"].includes(a.role),
        403,
        "Sem permissão para executar.",
      );
      await order(db, a, id);
      return once(db, a, v.mutationId, id + "/execution", v, async () => {
        const o = await order(db, a, id, true);
        checkVersion(o, v.baseVersion);
        requireThat(
          ["atribuida", "execucao", "revisao"].includes(o.status),
          422,
          "OS fora de execução.",
        );
        if (v.method !== undefined) {
          permit(a, "manage");
          requireThat(
            !v.method ||
              (await getPolicy(db, a.timezone)).methods.includes(v.method),
            422,
            "Forma de pagamento indisponível.",
          );
        }
        const result = (
          await db.query(
            "update orders set km=$2,occurrence=$3,method=coalesce($4,method),version=version+1,updated_at=now() where id=$1 returning id,version",
            [id, v.km, v.occurrence, v.method],
          )
        ).rows[0];
        await track(db, a, id, result.version, "Execução atualizada");
        return result;
      });
    });
  }
  @Post(":id/payments") async pay(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const v = c.payment.parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "finance");
      return once(db, a, v.mutationId, id + "/pay", v, async () => {
        const o = await order(db, a, id, true);
        requireThat(
          o.status === "concluida",
          422,
          "Conclua a OS antes de registrar recebimentos.",
        );
        const balance = (
          await db.query(
            "select coalesce(sum(amount),0)::int paid from payments where order_id=$1",
            [id],
          )
        ).rows[0].paid;
        requireThat(
          (await getPolicy(db, a.timezone)).methods.includes(v.method),
          422,
          "Método de pagamento indisponível.",
        );
        requireThat(
          balance + v.amount <= o.total,
          422,
          "Valor superior ao saldo em aberto.",
        );
        const p = (
          await db.query(
            "insert into payments(order_id,actor,amount,method) values($1,$2,$3,$4) returning id",
            [id, a.actor, v.amount, v.method],
          )
        ).rows[0];
        await audit(db, a, "pagamento.registrado", id, { amount: v.amount });
        return p;
      });
    });
  }
  @Post(":id/payments/:payment/reverse") async reverse(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("payment") p: string,
    @Body() raw: unknown,
  ) {
    const v = z
      .strictObject({
        mutationId: c.uuid,
        reason: z.string().trim().min(1).max(500),
      })
      .parse(raw);
    c.uuid.parse(p);
    return scoped(req, async (db, a) => {
      permit(a, "finance");
      return once(
        db,
        a,
        v.mutationId,
        id + "/" + p + "/reverse",
        v,
        async () => {
          await order(db, a, id, true);
          const orig = (
            await db.query(
              "select * from payments where id=$1 and order_id=$2 and amount>0",
              [p, id],
            )
          ).rows[0];
          requireThat(orig, 404, "Recebimento não encontrado.");
          const r = (
            await db.query(
              "insert into payments(order_id,actor,amount,method,reversal_of) values($1,$2,$3,$4,$5) returning id",
              [id, a.actor, -orig.amount, orig.method, p],
            )
          ).rows[0];
          await audit(db, a, "pagamento.estornado", id, { reason: v.reason });
          return r;
        },
      );
    });
  }
}
