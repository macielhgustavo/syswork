import { Controller, Get, Post, Body, Req, Param } from "@nestjs/common";
import type { Request } from "express";
import {randomUUID} from "node:crypto";
import {documentCrypto} from "./document-crypto";
import sharp from "sharp";
import { z } from "zod";
import {
  command,
  type Command,
  type Question,
} from "../../../packages/contracts/operations";
import { type Db } from "../../../packages/db";
import { evaluate, plansQuery } from "../../../packages/db/preventive";
import {
  audit,
  once,
  scoped,
  requireThat,
  Fault,
  type Actor,
} from "./security";

const manager = (a: Actor) => ["admin", "gestor_frota"].includes(a.role);
function access(a: Actor) {
  requireThat(
    a.segment === "transportadora" &&
      (manager(a) ||
        ["motorista", "tecnico_frota", "financeiro"].includes(a.role)),
    403,
    "Acesso restrito à operação da frota.",
  );
}
export async function one(db: Db, sql: string, args: unknown[]) {
  const row = (await db.query(sql, args)).rows[0];
  requireThat(row, 404, "Registro indisponível nesta filial.");
  return row;
}
export async function image(raw: string) {
  try {
    const img = sharp(Buffer.from(raw, "base64"), {
      limitInputPixels: 16000000,
    });
    const meta = await img.metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format)) throw Error();
    return await img
      .rotate()
      .resize({
        width: 1440,
        height: 1440,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    throw new Fault(
      422,
      "FOTO",
      "Use uma foto JPEG, PNG ou WebP válida de até 16 megapixels.",
    );
  }
}
const ownedVehicle = (db: Db, id: string) =>
  one(
    db,
    "select id,plate,odometer_km from vehicles where id=$1 and ownership='propria' and active for update",
    [id],
  );
const checkVersion = (actual: number, requested?: number) =>
  requireThat(
    actual === requested,
    409,
    "Versão alterada. Atualize a página antes de continuar.",
  );
const nextStage: Record<string, string> = {
  aberta: "entrada",
  entrada: "execucao",
  execucao: "revisao",
  revisao: "concluida",
};
async function execute(db: Db, a: Actor, c: Command) {
  // Condutor e técnico não podem bloquear diretamente a linha de vehicles sob RLS.
  // Serializar a abertura de bloqueios e a checagem de disponibilidade da escala.
  const lockDispatch = (vehicle: string) =>
    db.query("select pg_advisory_xact_lock(hashtextextended($1,1))", [
      [a.tenant, a.branch, vehicle].join("/"),
    ]);
  const admin = manager(a);
  requireThat(
    admin ||
      (a.role === "motorista" && c.kind === "check") ||
      (a.role === "tecnico_frota" &&
        c.kind === "advance" &&
        c.next !== "concluida"),
    403,
    "Ação não autorizada.",
  );
  const log = async (id: string, detail: object = {}) => {
    await audit(db, a, "operacao." + c.kind, id, {
      mutationId: c.mutationId,
      ...detail,
    });
    return { id };
  };
  if (c.kind === "driver") {
    // All document writers (including rotation) serialize by tenant/branch.
    // Acquire before the row lock, preserving one lock order.
    await db.query("select pg_advisory_xact_lock(hashtextextended($1,2))",["cnh/"+a.tenant+"/"+a.branch]);
    const driverId=(c.id??randomUUID()).toLowerCase();
    const old = c.id
      ? await one(db, "select id,version,operator from fleet_drivers where id=$1 for update", [
          c.id,
        ])
      : null;
    if (old) {
      checkVersion(old.version, c.version);
      if (c.availability !== "disponivel" || old.operator !== c.operator)
        requireThat(
          !(
            await db.query(
              "select id from fleet_shifts where driver=$1 and ended is null",
              [c.id],
            )
          ).rowCount,
          409,
          "Encerre o vínculo antes de mudar a conta ou disponibilidade.",
        );
    }
    if (c.operator)
      await one(
        db,
        "select actor from service_lock_member($2,$3,$1,array['motorista'])",
        [c.operator, a.tenant, a.branch],
      );
    requireThat(old || c.license, 422, "Informe os 11 dígitos da CNH.");
    const basic=[c.name,c.operator,c.category,c.expires,c.availability];
    let row;
    if(c.license){
      const crypto=documentCrypto(),context={tenant:a.tenant,branch:a.branch,id:driverId};
      const candidates=crypto.fingerprints(c.license,context);
      // Never write if some index version in this branch is unavailable.
      // Anonymized entries are checked by their tombstone, not reidentified.
      const existing=(await db.query<{id:string;fingerprint:string}>("select id,fingerprint from fleet_drivers where tenant=$1 and branch=$2",[a.tenant,a.branch])).rows;
      requireThat(existing.every(r=>r.id===driverId||r.fingerprint==="anon:"+r.id||crypto.acceptsFingerprint(r.fingerprint)),
        503,"Índice documental exige reconciliação.","DOCUMENT_CRYPTO");
      requireThat(!existing.some(r=>r.id!==driverId&&candidates.includes(r.fingerprint)),409,"Documento já cadastrado.","DUPLICADO");
      const doc=crypto.seal(c.license,context);
      const fields=[...basic,doc.license,doc.suffix,doc.fingerprint,driverId];
      row=old?await one(db,"update fleet_drivers set name=$1,operator=$2,category=$3,expires=$4,availability=$5,license=$6,suffix=$7,fingerprint=$8,version=version+1 where id=$9 returning id,version",fields):
        await one(db,"insert into fleet_drivers(name,operator,category,expires,availability,license,suffix,fingerprint,id) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id,version",fields);
    }else{
      // The normal service never reads CNH ciphertext or changes it on a
      // non-document edit. The maintenance runner alone may decrypt it.
      row=await one(db,"update fleet_drivers set name=$1,operator=$2,category=$3,expires=$4,availability=$5,version=version+1 where id=$6 returning id,version",[...basic,driverId]);
    }
    return log(row.id, {
      version: row.version,
      availability: c.availability,
      category: c.category,
      documentChanged: !!c.license,
    });
  }
  if (c.kind === "assign") {
    const d = await one(
      db,
      "select id,operator,name,availability,expires >= (now() at time zone $2)::date valid from fleet_drivers where id=$1 for update",
      [c.driver, a.timezone],
    );
    requireThat(
      d.valid && d.availability === "disponivel",
      409,
      "Motorista indisponível ou CNH vencida.",
    );
    const v = await ownedVehicle(db, c.vehicle);
    await lockDispatch(v.id);
    requireThat(
      !(
        await db.query(
          "select id from maintenance_orders where vehicle=$1 and status<>'concluida' and (severity='critica' or status<>'aberta')",
          [v.id],
        )
      ).rowCount,
      409,
      "Veículo indisponível para uma nova escala.",
    );
    const { id } = await one(
      db,
      "insert into fleet_shifts(driver,operator,driver_name,vehicle,plate) values($1,$2,$3,$4,$5) returning id",
      [d.id, d.operator, d.name, v.id, v.plate],
    );
    return log(id, { driver: d.id, vehicle: v.id });
  }
  if (c.kind === "release") {
    const r = await db.query(
      "update fleet_shifts set ended=clock_timestamp() where id=$1 and ended is null returning driver,vehicle",
      [c.id],
    );
    requireThat(r.rowCount, 409, "Vínculo encerrado ou indisponível.");
    return log(c.id, r.rows[0]);
  }
  if (c.kind === "template") {
    const series = c.series ?? randomUUID();
    const prev = c.series
      ? await one(
          db,
          "select version,phase from check_templates where series=$1 order by version desc limit 1",
          [series],
        )
      : null;
    if (prev) {
      checkVersion(prev.version, c.version);
      requireThat(
        prev.phase === c.phase,
        422,
        "Crie outro modelo para mudar a fase.",
      );
    }
    const { id } = await one(
      db,
      "insert into check_templates(series,version,name,phase,questions) values($1,$2,$3,$4,$5) returning id",
      [
        series,
        (prev?.version ?? 0) + 1,
        c.name,
        c.phase,
        JSON.stringify(c.questions),
      ],
    );
    return log(id, { series });
  }
  if (c.kind === "check") {
    const s = await one(
      db,
      "select *, $2::timestamptz>=date_trunc('milliseconds',at) and $2::timestamptz<=clock_timestamp()+interval '5 minutes' valid from fleet_shifts where id=$1",
      [c.shift, c.observedAt],
    );
    requireThat(
      s.vehicle === c.target && s.valid,
      422,
      "Veículo ou horário incompatível com o vínculo.",
    );
    const t = await one(db, "select * from check_templates where id=$1", [
      c.template,
    ]);
    const time = Date.parse(c.observedAt);
    requireThat(
      time >= t.at.getTime() &&
        (t.phase === "pre"
          ? !s.ended || time <= s.ended.getTime()
          : s.ended && t.at <= s.ended && time >= s.ended.getTime()),
      422,
      "Horário incompatível com a fase da viagem.",
    );
    if (t.phase === "pos") {
      const later = await db.query(
        "select 1 from check_templates where series=$1 and version>$2 and at <= (select ended from fleet_shifts where id=$3)",
        [t.series, t.version, s.id],
      );
      requireThat(!later.rowCount, 409, "Use a versão vigente no retorno.");
    }
    const levels = ["ok", "baixa", "media", "critica"];
    let level = c.issue ? levels.indexOf(c.severity) : 0;
    const failures: string[] = [];
    requireThat(
      c.answers.length === t.questions.length,
      422,
      "Responda a todos os itens.",
    );
    t.questions.forEach((q: Question, i: number) => {
      const value = c.answers[i];
      requireThat(
        typeof value ===
          ({ sim: "boolean", texto: "string", numero: "number" } as const)[
            q.type
          ],
        422,
        "Resposta inválida para " + q.label,
      );
      if (
        value === false ||
        (typeof value === "number" &&
          ((q.min !== undefined && value < q.min) ||
            (q.max !== undefined && value > q.max)))
      ) {
        level = Math.max(level, levels.indexOf(q.severity));
        failures.push(q.label);
      }
    });
    const issue = [c.issue, ...failures].filter(Boolean).join(" · ");
    const { id } = await one(
      db,
      `insert into fleet_checks(shift,template,series,operator,observed,answers,issue,severity,photo)
  values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [
        s.id,
        t.id,
        t.series,
        s.operator ?? a.actor,
        c.observedAt,
        JSON.stringify(c.answers),
        issue,
        levels[level],
        c.photo ? await image(c.photo) : null,
      ],
    );
    if (level) {
      if (levels[level] === "critica") await lockDispatch(s.vehicle);
      const order = await one(
        db,
        `insert into maintenance_orders(vehicle,plate,title,severity,inspection,operator,scheduled)
    values($1,$2,$3,$4,$5,$6,(now() at time zone $7)::date) returning id`,
        [s.vehicle, s.plate, issue, levels[level], id, s.operator, a.timezone],
      );
      await audit(db, a, "operacao.ocorrencia", order.id, { inspection: id });
    }
    await log(id, { template: t.id, vehicle: s.vehicle, driver: s.driver });
    return { id, state: "registrada" };
  }
  if (c.kind === "review") {
    const r = await db.query(
      "update fleet_checks set decision=$2,note=$3,reviewer=$4,reviewed=now() where id=$1 and reviewer is null",
      [c.id, c.decision, c.note, a.actor],
    );
    requireThat(r.rowCount, 409, "Inspeção já revisada ou indisponível.");
    return log(c.id, { decision: c.decision });
  }
  if (c.kind === "service")
    return log(
      (
        await one(
          db,
          "insert into maintenance_services(name) values($1) returning id",
          [c.name],
        )
      ).id,
    );
  if (c.kind === "evaluate") {
    const created = await evaluate(db, a.timezone, a.actor, a.correlation);
    return log(c.mutationId, { created });
  }
  if (c.kind === "plan" || c.kind === "repair") {
    const v = await ownedVehicle(db, c.vehicle);
    if (c.kind === "repair")
      return log(
        (
          await one(
            db,
            "insert into maintenance_orders(vehicle,plate,title,severity,scheduled) values($1,$2,$3,$4,$5) returning id",
            [v.id, v.plate, c.title, c.severity, c.scheduled],
          )
        ).id,
        { vehicle: v.id },
      );
    requireThat(
      (c.km || c.days) && (!c.km || v.odometer_km !== null),
      422,
      "Defina um intervalo. Para uso por km, registre primeiro o hodômetro.",
    );
    const row = await one(
      db,
      `insert into maintenance_plans(vehicle,service,interval_km,interval_days,due_km,due_date)
   values($1,$2,$3,$4,$5::int+$3::int,(now() at time zone $6)::date+$4::int) returning id`,
      [v.id, c.service, c.km, c.days, v.odometer_km, a.timezone],
    );
    return log(row.id, { vehicle: v.id });
  }
  // A reserva física e o encerramento não podem se cruzar.
  await db.query("select pg_advisory_xact_lock(hashtextextended($1::uuid::text,7))",[c.id]);
  const o = await one(
    db,
    "select * from maintenance_orders where id=$1 for update",
    [c.id],
  );
  checkVersion(o.version, c.version);
  requireThat(o.status !== "concluida", 409, "Ordem já concluída.");
  if (c.kind === "delegate") {
    await one(
      db,
      "select actor from service_lock_member($2,$3,$1,array['admin','gestor_frota','tecnico_frota'])",
      [c.assignee, a.tenant, a.branch],
    );
    await db.query(
      "update maintenance_orders set assignee=$2,version=version+1 where id=$1",
      [o.id, c.assignee],
    );
    return log(o.id, { assignee: c.assignee });
  }
  if (c.kind === "line") {
    const { type, name, qty, cents } = c;
    requireThat(o.lines.length < 100, 422, "Limite de 100 lançamentos.");
    await db.query(
      "update maintenance_orders set lines=lines||$2::jsonb,cost=cost+$3,version=version+1 where id=$1",
      [o.id, JSON.stringify([{ type, name, qty, cents }]), qty * cents],
    );
    return log(o.id, { type, qty });
  }
  requireThat(
    o.assignee && nextStage[o.status] === c.next,
    409,
    "Atribua um responsável e respeite a sequência da ordem.",
  );
  if (c.next === "entrada") await lockDispatch(o.vehicle);
  if (c.next === "revisao")
    requireThat(c.report, 422, "Descreva o serviço executado.");
  if(c.next==="concluida")requireThat(!(await db.query("select 1 from stock_entries where work=$1 group by item,depot having sum(held)>0",[o.id])).rowCount,409,"Consuma ou libere as reservas antes de concluir.");
  if (c.next === "concluida" && o.plan) {
    const v = await ownedVehicle(db, o.vehicle);
    const r = await db.query(
      `update maintenance_plans set cycle=cycle+1,due_km=$2::int+interval_km,due_date=(now() at time zone $3)::date+interval_days where id=$1 and cycle=$4`,
      [o.plan, v.odometer_km, a.timezone, o.cycle],
    );
    requireThat(r.rowCount, 409, "Ciclo já encerrado.");
  }
  await db.query(
    `update maintenance_orders set status=$2,version=version+1,
 entered=case when $2='entrada' then now() else entered end,
 started=case when $2='execucao' then now() else started end,
 report=case when $2='revisao' then $3 else report end,
 finished=case when $2='concluida' then now() else finished end where id=$1`,
    [o.id, c.next, c.report],
  );
  return log(o.id, { stage: c.next, vehicle: o.vehicle });
}

@Controller("frota/operations")
export class OperationsController {
  @Post() post(@Req() req: Request, @Body() body: unknown) {
    const c = command.parse(body);
    return scoped(req, auditScope);
    async function auditScope(db: Db, a: Actor) {
      access(a);
      return once(db, a, c.mutationId, "operacao." + c.kind, c, () =>
        execute(db, a, c),
      );
    }
  }
  @Get("photo/:id") photo(@Req() req: Request, @Param("id") id: string) {
    return scoped(req, async (db, a) => {
      access(a);
      const row = await one(
        db,
        "select photo from fleet_checks where id=$1 and photo is not null",
        [z.uuid().parse(id)],
      );
      await audit(db, a, "operacao.foto", id);
      return { data: row.photo.toString("base64") };
    });
  }
  @Get() get(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      access(a);
      const admin = manager(a),
        field = admin || a.role === "motorista",
        money = admin || a.role === "financeiro";
      const query = async (sql: string, values: unknown[] = []) =>
        (await db.query(sql, values)).rows;
      const today = (
        await one(db, "select (now() at time zone $1)::date::text today", [
          a.timezone,
        ])
      ).today;
      return {
        today,
        people: admin
          ? await query(
              `select m.actor id,u.name,m.role from memberships m join accounts u on u.id=m.actor
     where m.active and u.active and m.tenant=$1 and m.branch=$2 and m.role in ('admin','gestor_frota','motorista','tecnico_frota') order by u.name`,
              [a.tenant, a.branch],
            )
          : [],
        vehicles: admin
          ? await query(
              "select id,plate,odometer_km from vehicles where ownership='propria' and active order by plate",
            )
          : [],
        drivers: admin
          ? await query(
              "select id,name,suffix,category,operator,expires::text,expires-$1::date days,availability,version from fleet_drivers order by name",
              [today],
            )
          : [],
        shifts: field
          ? await query(
              "select id,driver,driver_name,operator,vehicle,plate,at,ended from fleet_shifts order by at desc",
            )
          : [],
        templates: field
          ? await query(
              "select id,name,phase,version,series,questions,at from check_templates order by at desc",
            )
          : [],
        checks: field
          ? await query(
              "select id,shift,template,series,observed,answers,issue,severity,decision,reviewed,note,photo is not null photo from fleet_checks order by observed desc",
            )
          : [],
        orders:
          await query(`select id,plate,vehicle,title,severity,scheduled::text,inspection,plan,version,status,at,entered,started,finished
     ${money ? ",cost::float8,lines" : ""}${a.role !== "motorista" ? ",assignee,report" : ""} from maintenance_orders
     order by (status='concluida'),(severity='critica') desc,scheduled,at desc`),
        services: admin
          ? await query(
              "select id,name from maintenance_services order by name",
            )
          : [],
        plans: admin
          ? await query(
              plansQuery + " order by due desc,near desc,p.due_date",
              [a.timezone],
            )
          : [],
        history: admin
          ? await query(
              `select resource,action,at,u.name,detail->>'stage' stage from audit left join accounts u on u.id=audit.actor where action like 'operacao.%' order by at desc limit 500`,
            )
          : [],
      };
    });
  }
}
