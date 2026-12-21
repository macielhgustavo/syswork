import { requireCriticalApproval } from "./critical-controls";
import { reversal } from "../../../packages/intelligence/contracts";
import { Controller, Get, Post, Body, Req, Param, Query } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { supply, type Supply } from "../../../packages/contracts/supplies";
import type { Db } from "../../../packages/db";
import { once, scoped, audit, requireThat, type Actor } from "./security";
import { image, one } from "./operations";

const manage = (a: Actor) => ["admin", "gestor_frota"].includes(a.role);
function access(a: Actor, kind = "view") {
  requireThat(
    a.segment === "transportadora" &&
      (manage(a) ||
        (a.role === "comprador" && ["view", "buy", "vendor"].includes(kind)) ||
        (a.role === "almoxarife" &&
          ["view", "receive", "reserve", "release"].includes(kind)) ||
        (a.role === "financeiro" &&
          ["view", "proof", "approve", "reviewFuel"].includes(kind)) ||
        (kind === "fuel" && a.role === "motorista")),
    403,
    "Sem acesso a esta operação.",
  );
}
async function execute(db: Db, a: Actor, c: Supply) {
  async function done(id: string, details: object = {}) {
    await audit(db, a, "suprimentos." + c.kind, id, { ...details });
    return { id, state: "registrada" };
  }
  if (c.kind === "fuel") {
    const s = await one(
      db,
      `select plate,vehicle,operator,$2::timestamptz between date_trunc('milliseconds',at) and least(coalesce(ended,clock_timestamp()),clock_timestamp()) valid from fleet_shifts where id=$1`,
      [c.shift, c.observedAt],
    );
    requireThat(
      s.valid &&
        s.vehicle === c.target &&
        (manage(a) || s.operator === a.actor),
      422,
      "Horário ou veículo fora da escala.",
    );
    const { id } = await one(
      db,
      `insert into fuel_logs(shift,vehicle,plate,observed,km,ml,cents,supplier,receipt,full_tank,photo) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [
        c.shift,
        c.target,
        s.plate,
        c.observedAt,
        c.km,
        c.ml,
        c.cents,
        c.supplier,
        c.receipt,
        c.full,
        c.photo ? await image(c.photo) : null,
      ],
    );
    return done(id, { vehicle: c.target, shift: c.shift });
  }
  if (c.kind === "reviewFuel") {
    const f = await one(db, "select * from fuel_logs where id=$1 for update", [
      c.id,
    ]);
    requireThat(
      c.state === "conciliado"
        ? f.state === "aprovado"
        : f.state === "pendente",
      409,
      "Decisão já tomada ou fora da sequência.",
    );
    if (c.state !== "rejeitado") {
      await db.query("select pg_advisory_xact_lock(hashtextextended($1,1))", [
        f.vehicle,
      ]);
      await one(db, "select id from vehicles where id=$1 for share", [
        f.vehicle,
      ]);
      const conflict = await db.query(
        `select 1 from effective_readings where vehicle=$1 and
      ((coalesce(observed_at,at)<=$2 and km>$3) or (coalesce(observed_at,at)>=$2 and km<$3)) limit 1`,
        [f.vehicle, f.observed, f.km],
      );
      requireThat(
        !conflict.rowCount,
        409,
        "Quilometragem incompatível com o hodômetro do veículo.",
      );
      const invalid = await db.query(
        `select id from fuel_logs where vehicle=$1 and id<>$2 and state in ('aprovado','conciliado') and ((observed<=$3 and km>=$4) or (observed>=$3 and km<=$4)) limit 1`,
        [f.vehicle, f.id, f.observed, f.km],
      );
      requireThat(
        !invalid.rowCount,
        409,
        "Hodômetro ou horário incompatível com o histórico aprovado.",
      );
    }
    await db.query("update fuel_logs set state=$2 where id=$1", [
      c.id,
      c.state,
    ]);
    return done(c.id, { state: c.state });
  }
  if (c.kind === "item" || c.kind === "vendor" || c.kind === "depot") {
    const row =
      c.kind === "item"
        ? await one(
            db,
            "insert into materials(name,category,minimum) values($1,$2,$3) returning id",
            [c.name, c.category, c.minimum],
          )
        : await one(
            db,
            c.kind === "vendor"
              ? "insert into vendors(name) values($1) returning id"
              : "insert into depots(name) values($1) returning id",
            [c.name],
          );
    return done(row.id);
  }
  if (c.kind === "approve") {
    const r = await db.query(
      "update purchases set approved=true where id=$1 and not approved and author<>$2 returning id",
      [c.id, a.actor],
    );
    requireThat(
      r.rowCount,
      409,
      "A solicitação precisa estar pendente e ter outro autor.",
    );
    return done(c.id);
  }
  if (!("qty" in c)) throw Error("Comando desconhecido");
  const purchase =
    c.kind === "receive"
      ? await one(db, "select * from purchases where id=$1 for update", [c.id])
      : null;
  const { item, depot } = c.kind === "receive" ? purchase : c;
  // All writers take the same material lock before reading the ledger under READ COMMITTED.
  await db.query(
    "select pg_advisory_xact_lock(hashtextextended($1::uuid::text,2))",
    [item],
  );
  const material = await one(db, "select name from materials where id=$1", [
    item,
  ]);
  await one(db, "select id from depots where id=$1", [depot]);
  if (c.kind === "buy") {
    await one(db, "select id from vendors where id=$1", [c.vendor]);
    const p = await one(
      db,
      "insert into purchases(item,depot,vendor,qty,cents) values($1,$2,$3,$4,$5) returning id",
      [item, depot, c.vendor, c.qty, c.cents],
    );
    return done(p.id, { item, depot, qty: c.qty });
  }
  if (purchase) {
    requireThat(
      purchase.approved && purchase.received + c.qty <= purchase.qty,
      409,
      "Pedido não aprovado ou quantidade acima do saldo.",
    );
    await db.query("update purchases set received=received+$2 where id=$1", [
      purchase.id,
      c.qty,
    ]);
  }
  const work = "order" in c ? (c.order ?? null) : null;
  requireThat(c.kind !== "consume" || work, 422, "Informe a ordem da reserva.");
  if (work)
    await db.query(
      "select pg_advisory_xact_lock(hashtextextended($1::uuid::text,7))",
      [work],
    );
  const order = work
    ? await one(
        db,
        a.role === "almoxarife"
          ? "select status from maintenance_orders where id=$1"
          : "select status,lines from maintenance_orders where id=$1 for update",
        [work],
      )
    : null;
  requireThat(!order || order.status !== "concluida", 409, "Ordem encerrada.");
  const qty = ["out", "consume"].includes(c.kind)
    ? -c.qty
    : ["receive", "in"].includes(c.kind)
      ? c.qty
      : 0;
  const held =
    c.kind === "reserve"
      ? c.qty
      : ["release", "consume"].includes(c.kind)
        ? -c.qty
        : 0;
  const cents = "cents" in c ? c.cents : purchase?.cents;
  const b = await one(
    db,
    `select coalesce(sum(qty-held),0)::float8 available,coalesce(sum(held) filter(where work=$3),0)::float8 reserved from stock_entries where item=$1 and depot=$2`,
    [item, depot, work],
  );
  requireThat(
    b.available + qty - held >= 0 && b.reserved + held >= 0,
    409,
    "Saldo disponível ou reserva insuficiente.",
  );
  const entry = await one(
    db,
    `insert into stock_entries(item,depot,kind,work,purchase,qty,held,cents) values($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [item, depot, c.kind, work, purchase?.id, qty, held, cents],
  );
  if (order && qty < 0) {
    requireThat(
      order.lines.length < 100,
      409,
      "Limite de lançamentos atingido.",
    );
    await db.query(
      "update maintenance_orders set lines=lines||$2::jsonb,cost=cost+$3,version=version+1 where id=$1",
      [
        work,
        JSON.stringify([
          {
            type: "peca",
            name: material.name,
            qty: c.qty,
            cents,
            entry: entry.id,
          },
        ]),
        cents * c.qty,
      ],
    );
    await audit(db, a, "operacao.estoque", work, {
      entry: entry.id,
      item,
      qty: c.qty,
    });
  }
  return done(entry.id, {
    item,
    depot,
    work,
    qty,
    held,
    purchase: purchase?.id,
  });
}
@Controller("frota/supplies")
export class SuppliesController {
  @Post("reversals") reverse(@Req() req: Request, @Body() body: unknown) {
    const c = reversal.parse(body);
    return scoped(req, async (db, a) => {
      access(a, "reverse");
      return once(db, a, c.mutationId, "suprimentos.estorno", c, async () => {
        if (c.fuel) {
          const f = await one(
            db,
            "select * from fuel_logs where id=$1 for update",
            [c.entry],
          );
          await requireCriticalApproval(req,db,a,"supply.reverse",c.entry.toLowerCase(),c);
          requireThat(
            f.state === "conciliado",
            409,
            "Apenas abastecimentos conciliados podem ser estornados.",
          );
          await db.query(
            "select pg_advisory_xact_lock(hashtextextended($1,1))",
            [f.vehicle],
          );
          const { id } = await one(
            db,
            "insert into fuel_reversals(original,cents,ml,reason) values($1,$2,$3,$4) returning id",
            [f.id, -f.cents, -f.ml, c.reason],
          );
          await db.query("update fuel_logs set state='estornado' where id=$1", [
            f.id,
          ]);
          await audit(db, a, "suprimentos.estorno", id, {
            original: f.id,
            cents: -f.cents,
            ml: -f.ml,
            reason: c.reason,
          });
          return { id };
        }
        const e = await one(db, "select * from stock_entries where id=$1", [
          c.entry,
        ]);
        await requireCriticalApproval(req,db,a,"supply.reverse",c.entry.toLowerCase(),c);
        requireThat(
          ["in", "out", "consume", "receive"].includes(e.kind) && e.cents,
          409,
          "Para reservas, use a liberação.",
        );
        if (e.purchase)
          await one(db, "select id from purchases where id=$1 for update", [
            e.purchase,
          ]);
        await db.query(
          "select pg_advisory_xact_lock(hashtextextended($1::uuid::text,2))",
          [e.item],
        );
        const previous = await db.query(
          "select 1 from stock_reversals where original=$1 or correction=$1",
          [e.id],
        );
        requireThat(
          !previous.rowCount,
          409,
          "O lançamento já participa de um estorno.",
        );
        const balance = await one(
          db,
          "select sum(qty-held)>=$3 as sufficient from stock_entries where item=$1 and depot=$2",
          [e.item, e.depot, e.qty],
        );
        requireThat(
          balance.sufficient,
          409,
          "O estorno comprometeria o saldo disponível.",
        );
        const { id } = await one(
          db,
          "insert into stock_entries(item,depot,kind,qty,held,cents) values($1,$2,$3,$4,0,$5) returning id",
          [e.item, e.depot, e.qty > 0 ? "out" : "in", -e.qty, e.cents],
        );
        if (e.purchase)
          await one(
            db,
            "update purchases set received=received-$2 where id=$1 and received>=$2 returning id",
            [e.purchase, e.qty],
          );
        if (e.work) {
          const order = await one(
            db,
            "select lines from maintenance_orders where id=$1 for update",
            [e.work],
          );
          const line = order.lines.find(
            (x: { entry: string }) => x.entry === e.id,
          );
          requireThat(
            line && line.qty === -e.qty && line.cents === e.cents,
            409,
            "Custo da ordem divergente.",
          );
          await db.query(
            "update maintenance_orders set lines=lines||$2::jsonb,cost=cost+$3,version=version+1 where id=$1",
            [
              e.work,
              JSON.stringify([
                {
                  type: "peca",
                  name: "Estorno · " + line.name,
                  entry: id,
                  original: e.id,
                  qty: e.qty,
                  cents: e.cents,
                },
              ]),
              e.qty * e.cents,
            ],
          );
          await audit(db, a, "operacao.estorno", e.work, {
            original: e.id,
            correction: id,
            delta: e.qty * e.cents,
            reason: c.reason,
          });
        }
        await db.query(
          "insert into stock_reversals(original,correction,reason) values($1,$2,$3)",
          [e.id, id, c.reason],
        );
        await audit(db, a, "suprimentos.estorno", id, {
          original: e.id,
          qty: -e.qty,
          cents: e.cents,
          reason: c.reason,
        });
        return { id };
      });
    });
  }
  @Post() post(@Req() req: Request, @Body() body: unknown) {
    const c = supply.parse(body);
    return scoped(req, async (db, a) => {
      access(a, c.kind);
      return once(db, a, c.mutationId, "suprimentos." + c.kind, c, () =>
        execute(db, a, c),
      );
    });
  }
  @Get("proof/:id") proof(@Req() req: Request, @Param("id") id: string) {
    return scoped(req, async (db, a) => {
      access(a, "proof");
      const r = await one(
        db,
        "select photo from fuel_logs where id=$1 and photo is not null",
        [z.uuid().parse(id)],
      );
      await audit(db, a, "suprimentos.comprovante", id, {});
      return { data: r.photo.toString("base64") };
    });
  }
  @Get("entries") entries(@Req() req: Request, @Query() raw: unknown) {
    const { item, depot, page } = z
      .strictObject({
        item: z.uuid(),
        depot: z.uuid(),
        page: z.coerce.number().int().min(0).max(10000),
      })
      .parse(raw);
    return scoped(req, async (db, a) => {
      access(a);
      const { rows } = await db.query(
        `select e.id,e.kind,e.work,e.purchase,e.qty,e.held,${a.role === "almoxarife" ? "null" : "e.cents"} as cents,e.at,r.correction,u.original,coalesce(r.reason,u.reason) reason
      from stock_entries e left join stock_reversals r on r.original=e.id left join stock_reversals u on u.correction=e.id
      where e.item=$1 and e.depot=$2 order by e.at desc,e.id desc limit 26 offset $3`,
        [item, depot, page * 25],
      );
      return { rows: rows.slice(0, 25), more: rows.length > 25 };
    });
  }
  @Get() get(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      access(a);
      const rows = async (sql: string) => (await db.query(sql)).rows;
      return {
        fills:
          !manage(a) && a.role !== "financeiro"
            ? []
            : await rows(
                `select f.id,f.vehicle,f.plate,f.shift,f.observed,f.km,f.ml,f.cents,f.supplier,f.receipt,f.state,f.full_tank as "full",f.photo is not null proof,s.driver_name,r.reason
        from fuel_logs f left join fuel_reversals r on r.original=f.id left join fleet_shifts s on s.id=f.shift order by f.observed desc,f.id desc`,
              ),
        shifts: manage(a)
          ? await rows(
              "select id,vehicle,plate,driver_name from fleet_shifts where ended is null",
            )
          : [],
        vendors: await rows("select id,name from vendors order by name"),
        depots: await rows("select id,name from depots order by name"),
        materials: await rows(
          "select id,name,category,minimum from materials order by name",
        ),
        orders:
          a.role === "comprador"
            ? []
            : await rows(
                "select id,plate,title,status from maintenance_orders order by at desc",
              ),
        balances: await rows(
          `select m.id item,d.id depot,coalesce(sum(e.qty),0)::float8 qty,coalesce(sum(e.held),0)::float8 held,m.minimum from materials m cross join depots d left join stock_entries e on e.item=m.id and e.depot=d.id group by m.id,d.id order by m.name,d.name`,
        ),
        purchases: await rows(
          `select id,item,depot,vendor,qty,received,approved,${a.role === "almoxarife" ? "null" : "cents"} as cents,at,author=current_setting('app.actor')::uuid as mine from purchases ${a.role === "almoxarife" ? "where approved" : ""} order by at desc,id`,
        ),
        entries: await rows(
          `select e.id,e.item,e.depot,e.kind,e.work,e.purchase,e.qty,e.held,${a.role === "almoxarife" ? "null" : "e.cents"} as cents,e.at,
 r.correction,undo.original,coalesce(r.reason,undo.reason) reason from stock_entries e
 left join stock_reversals r on r.original=e.id left join stock_reversals undo on undo.correction=e.id order by e.at desc,e.id desc limit 25`,
        ),
      };
    });
  }
}
