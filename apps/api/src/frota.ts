import { Controller, Get, Post, Body, Req, Param, Query } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import * as f from "../../../packages/contracts/frota";
import { adjustments, previewAdjustment, propose, review } from "./adjustments";
import { uuid } from "../../../packages/contracts";
import type { Db } from "../../../packages/db";
import { can, type Action } from "../../../packages/domain";
import {
  checkOdometer,
  closedKm,
  cpk,
  inspection,
  LEGAL_MIN_GROOVE,
  MAX_KM,
  nextStatus,
  positionOf,
  positionsOf,
  rotationKm,
  tireCpk,
  type TireStatus,
} from "../../../packages/domain/frota";
import {
  audit,
  Fault,
  once,
  permit,
  requireThat,
  scoped,
  type Actor,
} from "./security";

type Input<T extends z.ZodType> = z.infer<T>;
const MAX_LIFE_COST = 100_000_000;

// Regras de domínio lançam Error simples; na API viram 422 com a mensagem em português.
function rule<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw new Fault(422, "REGRA", (e as Error).message);
  }
}

function fleetOnly(a: Actor) {
  requireThat(
    a.segment === "transportadora",
    403,
    "Recurso disponível apenas para transportadoras.",
    "SEGMENTO",
  );
}

function fleet<T>(
  req: Request,
  action: Action,
  fn: (db: Db, a: Actor) => Promise<T>,
) {
  return scoped(req, async (db, a) => {
    fleetOnly(a);
    permit(a, action);
    return fn(db, a);
  });
}

type Tire = { id: string; version: number; life: number } & (
  | { status: "montado"; vehicle: string; position: string; mounted_km: number }
  | { status: Exclude<TireStatus, "montado">; vehicle: null; position: null; mounted_km: null }
);

// Um rodízio legado pode ter atravessado o estepe sem reiniciar mounted_km.
// Não inferir a fronteira pelo hodômetro atual, nem desempatar por UUID.
const confirmedPeriod = `exists (
  select 1 from (
    select type,vehicle,to_position,odometer_km,km_run from tire_movements
    where tire=t.id and life=t.life and (type in ('montagem','retirada') or
      (type='rodizio' and (from_position in ('E1','E2'))<>(to_position in ('E1','E2'))))
    order by at desc fetch first 1 row with ties
  ) start_event
  having count(*)=1 and bool_and(
    vehicle=t.vehicle and odometer_km=t.mounted_km
    and (to_position in ('E1','E2'))=(t.position in ('E1','E2'))
    and (type='montagem' or (type='rodizio' and km_run is not null))
  )
)`;

// A ordem da entrada só é usada depois de bloquear todos os pneus por UUID.
async function lockTires(db: Db, expected: { id: string; baseVersion?: number }[]) {
  const ids = expected.map((e) => e.id.toLowerCase());
  const { rows } = await db.query<Tire>(
    `select id,version,life,status,vehicle,position,mounted_km from tires
     where id=any($1::uuid[]) order by id for update`,
    [ids],
  );
  requireThat(rows.length === ids.length, 404, "Pneu não encontrado.");
  const tires = expected.map(({ baseVersion }, i) => {
    const t = rows.find((row) => row.id === ids[i])!;
    requireThat(
      baseVersion === undefined || t.version === baseVersion,
      409, "O pneu foi alterado por outra pessoa. Recarregue e tente de novo.", "CONFLITO",
    );
    requireThat(
      t.status === "montado" || (t.position === null && t.vehicle === null && t.mounted_km === null),
      422, "Vínculo de montagem inconsistente.",
    );
    return t;
  });
  // READ COMMITTED: consultar as vidas depois da espera por uma possível recapagem.
  const valid = await db.query(
    `select t.id from tires t join tire_lives l on l.tire=t.id
     where t.id=any($1::uuid[]) and (t.status<>'montado' or ${confirmedPeriod}) group by t.id
     having max(l.life)=t.life and count(*)=t.life-min(l.life)+1
       and bool_and((l.ended_at is null)=(l.life=t.life and t.status<>'descartado'))`,
    [ids],
  );
  requireThat(valid.rowCount === ids.length, 422, "Confira o histórico de vidas e o início da rodagem.");
  return tires;
}

async function lockVehicle(db: Db, id: string) {
  const v = (
    await db.query(
      "select id,plate,axle_layout,spares,odometer_km from vehicles where id=$1 and ownership='propria' and active for update",
      [id],
    )
  ).rows[0];
  requireThat(v, 422, "Veículo indisponível.");
  return v as {
    id: string;
    plate: string;
    axle_layout: string;
    spares: number;
    odometer_km: number | null;
  };
}

async function setOdometer(
  db: Db,
  a: Actor,
  vehicle: { id: string; odometer_km: number | null },
  next: number,
  source: "manual" | "afericao" | "movimentacao",
  observedAt?: string,
) {
  rule(() => checkOdometer(vehicle.odometer_km, next));
  // Estabiliza a base do histórico de CPK também contra decisões financeiras.
  await db.query(`select l.tire from tire_lives l join tires t on t.id=l.tire and t.life=l.life
    where t.vehicle=$1 order by l.tire for update of l`,[vehicle.id]);
  // O veículo serializa todos os inícios/fins de período. Não bloquear pneus
  // aqui: a leitura manual começa no veículo e nunca inverte a ordem de locks.
  const invalid = await db.query(
    `select 1 from tires t join tire_lives l on l.tire=t.id and l.life=t.life
     where t.vehicle=$1 and t.status='montado' and
       (t.mounted_km>$2 or (t.position not in ('E1','E2') and l.km+$2-t.mounted_km>$3)) limit 1`,
    [vehicle.id, next, MAX_KM],
  );
  requireThat(!invalid.rowCount, 422, "Hodômetro incompatível com o período ou o limite da vida.");
  await db.query("update vehicles set odometer_km=$2 where id=$1", [
    vehicle.id,
    next,
  ]);
  await db.query(
    "insert into odometer_readings(vehicle,km,source,actor,observed_at) values($1,$2,$3,$4,$5)",
    [vehicle.id, next, source, a.actor, observedAt ?? null],
  );
  vehicle.odometer_km = next;
}

export async function createVehicle(
  db: Db,
  a: Actor,
  v: Input<typeof f.fleetVehicle>,
) {
  const row = (
    await db.query(
      `insert into vehicles(plate,ownership,kind,axle_layout,spares,odometer_km,brand,model,year)
 values($1,'propria',$2,$3,$4,$5,$6,$7,$8) returning id`,
      [
        v.plate,
        v.kind,
        v.axleLayout,
        v.spares,
        v.odometerKm,
        v.brand,
        v.model,
        v.year,
      ],
    )
  ).rows[0];
  if (v.odometerKm !== null)
    await db.query(
      "insert into odometer_readings(vehicle,km,source,actor) values($1,$2,'manual',$3)",
      [row.id, v.odometerKm, a.actor],
    );
  await audit(db, a, "veiculo.criado", row.id, {
    plate: v.plate,
    layout: v.axleLayout,
  });
  return { id: row.id as string, version: 1 };
}

export async function registerTire(
  db: Db,
  a: Actor,
  v: Input<typeof f.tireCreate>,
) {
  const catalog = await db.query(
    "select (select count(*) from tire_models where id=$1)::int model,(select count(*) from tire_sizes where id=$2)::int size,(select count(*) from retreaders where id=$3)::int retreader",
    [v.model, v.size, v.retreader ?? null],
  );
  const c = catalog.rows[0];
  requireThat(c.model && c.size, 422, "Marca/modelo ou medida inexistente no catálogo.");
  requireThat(
    !v.retreader || c.retreader,
    422,
    "Recapadora inexistente no catálogo.",
  );
  const tire = (
    await db.query(
      "insert into tires(fire_number,model,size,dot,life) values($1,$2,$3,$4,$5) returning id",
      [v.fireNumber, v.model, v.size, v.dot, v.life],
    )
  ).rows[0];
  await db.query(
    "insert into tire_lives(tire,life,cost_cents,retreader) values($1,$2,$3,$4)",
    [tire.id, v.life, 0, v.retreader ?? null],
  );
  await db.query(
    "insert into tire_movements(tire,type,life,cost_cents,retreader,actor) values($1,'cadastro',$2,$3,$4,$5)",
    [tire.id, v.life, v.costCents, v.retreader ?? null, a.actor],
  );
  await audit(db, a, "pneu.criado", tire.id, { fire: v.fireNumber });
  return { id: tire.id as string, version: 1 };
}

type Mounted = Extract<Tire, { status: "montado" }>;
type Vehicle = Awaited<ReturnType<typeof lockVehicle>>;

async function freeSlot(db: Db, vehicle: Vehicle, position: string) {
  rule(() => positionOf(vehicle.axle_layout, vehicle.spares, position));
  const busy = await db.query(
    "select 1 from tires where vehicle=$1 and position=$2 and status='montado'",
    [vehicle.id, position],
  );
  requireThat(!busy.rowCount, 409, "Já existe um pneu nesta posição.", "OCUPADA");
}

async function rotate(
  db: Db,
  a: Actor,
  vehicle: Vehicle,
  v: { mutationId: string; odometerKm?: number; reason: string },
  tire: Mounted,
  destination: string,
  peer?: Mounted,
) {
  const boundary = v.odometerKm ?? vehicle.odometer_km;
  const plan = (t: Mounted, to: string) => ({
    tire: t,
    to,
    period: rule(() => rotationKm(
      positionOf(vehicle.axle_layout, vehicle.spares, t.position),
      positionOf(vehicle.axle_layout, vehicle.spares, to),
      t.mounted_km, boundary,
    )),
  });
  const first = plan(tire, destination);
  const second = peer && plan(peer, tire.position);
  if (!peer) await freeSlot(db, vehicle, destination);
  if (v.odometerKm !== undefined)
    await setOdometer(db, a, vehicle, v.odometerKm, "movimentacao");

  // tires_slot é imediato. Liberar a segunda vaga em estado válido, sem
  // publicar retirada, fechar vida ou consumir uma versão intermediária.
  if (peer)
    await db.query(
      "update tires set status='estoque',vehicle=null,position=null,mounted_km=null where id=$1",
      [peer.id],
    );

  async function apply({ tire: t, to, period }: ReturnType<typeof plan>, other?: string) {
    if (period.kmRun !== null)
      await db.query(
        "update tire_lives set km=km+$3 where tire=$1 and life=$2",
        [t.id, t.life, period.kmRun],
      );
    const updated = await db.query<{ id: string; version: number; position: string }>(
      `update tires set status='montado',vehicle=$2,position=$3,mounted_km=$4,version=version+1
       where id=$1 returning id,version,position`,
      [t.id, vehicle.id, to, period.mountedKm],
    );
    const movement = await db.query(
      `insert into tire_movements(tire,type,life,vehicle,from_position,to_position,odometer_km,km_run,reason,actor)
       values($1,'rodizio',$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [t.id, t.life, vehicle.id, t.position, to, period.kmRun === null ? v.odometerKm ?? null : boundary,
        period.kmRun, v.reason, a.actor],
    );
    await audit(db, a, "pneu.rodizio", t.id, {
      from: t.status, to: t.status, vehicle: vehicle.id, life: t.life,
      fromPosition: t.position, toPosition: to, version: updated.rows[0].version,
      mutationId: v.mutationId, movement: movement.rows[0].id, other,
    });
    return updated.rows[0];
  }
  const result = await apply(first, peer?.id);
  return {
    correlationId: a.correlation,
    first: result,
    second: second && await apply(second, tire.id),
  };
}

async function swapTires(db: Db, a: Actor, id: string, v: Input<typeof f.tireSwap>) {
  const [first, second] = await lockTires(db, [v.first, v.second]);
  requireThat(first.status === "montado" && second.status === "montado", 422, "Monte os dois pneus antes da troca.");
  requireThat(
    first.vehicle === id && second.vehicle === id,
    422, "Os dois pneus devem pertencer ao veículo informado.",
  );
  const vehicle = await lockVehicle(db, id);
  for (const occupant of [v.first, v.second])
    rule(() => positionOf(vehicle.axle_layout, vehicle.spares, occupant.position));
  requireThat(
    first.position === v.first.position && second.position === v.second.position,
    409, "As posições atuais divergem do mapa informado.", "CONFLITO",
  );
  return rotate(db, a, vehicle, v, first, second.position, second);
}

export async function moveTire(
  db: Db,
  a: Actor,
  id: string,
  v: Input<typeof f.tireMovement>,
) {
  const [tire] = await lockTires(db, [{ id, baseVersion: v.baseVersion }]);
  const status = rule(() => nextStatus(tire.status, v.type));
  if (v.type === "envio_recapagem" || v.type === "retorno_recapagem")
    requireThat(tire.life < 9, 422, "O pneu atingiu o limite de vidas.");
  const set: Record<string, unknown> = { status };
  const movement: Record<string, unknown> = {
    tire: id,
    type: v.type,
    life: tire.life,
    cost_cents: v.costCents,
    retreader: v.retreader ?? null,
    reason: v.reason,
    actor: a.actor,
  };
  if (v.type === "montagem") {
    const vehicle = await lockVehicle(db, v.vehicle!);
    await freeSlot(db, vehicle, v.position!);
    await setOdometer(db, a, vehicle, v.odometerKm!, "movimentacao");
    Object.assign(set, {
      vehicle: vehicle.id,
      position: v.position,
      mounted_km: v.odometerKm,
    });
    Object.assign(movement, {
      vehicle: vehicle.id,
      to_position: v.position,
      odometer_km: v.odometerKm,
    });
  } else if (v.type === "rodizio") {
    requireThat(tire.status === "montado", 422, "Pneu não montado.");
    const vehicle = await lockVehicle(db, tire.vehicle);
    requireThat(
      !v.vehicle || v.vehicle.toLowerCase() === tire.vehicle,
      422,
      "O rodízio acontece no mesmo veículo. Para trocar de veículo, retire e monte.",
    );
    const { first } = await rotate(db, a, vehicle, v, tire, v.position!);
    return { id, version: first.version, status };
  } else if (v.type === "retirada") {
    requireThat(tire.status === "montado", 422, "Pneu não montado.");
    const vehicle = await lockVehicle(db, tire.vehicle);
    requireThat(!v.vehicle || v.vehicle.toLowerCase() === vehicle.id, 422, "Veículo divergente.");
    requireThat(!v.position || v.position === tire.position, 422, "Posição divergente.");
    await setOdometer(db, a, vehicle, v.odometerKm!, "movimentacao");
    const run = rule(() => closedKm(
      positionOf(vehicle.axle_layout, vehicle.spares, tire.position),
      tire.mounted_km, v.odometerKm!,
    ));
    await db.query(
      "update tire_lives set km=km+$3 where tire=$1 and life=$2",
      [id, tire.life, run],
    );
    Object.assign(set, { vehicle: null, position: null, mounted_km: null });
    Object.assign(movement, {
      vehicle: vehicle.id,
      from_position: tire.position,
      odometer_km: v.odometerKm,
      km_run: run,
    });
  } else if (v.type === "retorno_recapagem") {
    await db.query(
      "update tire_lives set ended_at=clock_timestamp() where tire=$1 and life=$2",
      [id, tire.life],
    );
    await db.query(
      "insert into tire_lives(tire,life,cost_cents,retreader) values($1,$2,$3,$4)",
      [id, tire.life + 1, 0, v.retreader ?? null],
    );
    set.life = tire.life + 1;
    movement.life = tire.life + 1;
  } else if (v.type === "conserto") {
    if (tire.vehicle) movement.vehicle = tire.vehicle;
  } else if (v.type === "descarte") {
    await db.query(
      "update tire_lives set ended_at=clock_timestamp() where tire=$1 and life=$2",
      [id, tire.life],
    );
  }

  const keys = Object.keys(set);
  await db.query(
    `update tires set ${keys.map((k, i) => `${k}=$${i + 2}`).join(",")},version=version+1 where id=$1`,
    [id, ...keys.map((k) => set[k])],
  );
  const cols = Object.keys(movement);
  await db.query(
    `insert into tire_movements(${cols.join(",")}) values(${cols.map((_, i) => "$" + (i + 1)).join(",")})`,
    cols.map((c) => movement[c]),
  );
  await audit(db, a, "pneu." + v.type, id, { from: tire.status, to: status });
  return { id, version: tire.version + 1, status };
}

export async function inspectTire(
  db: Db,
  a: Actor,
  id: string,
  v: Input<typeof f.tireInspection>,
  observedAt?: string,
) {
  const [tire] = await lockTires(db, [{ id, baseVersion: v.baseVersion }]);
  requireThat(tire.status !== "descartado", 422, "Pneu descartado não recebe aferição.");
  const result = rule(() =>
    inspection([v.grooveExt, v.grooveCenter, v.grooveInt], v.pressurePsi),
  );
  if (tire.status === "montado") {
    const vehicle = await lockVehicle(db, tire.vehicle);
    rule(() => positionOf(vehicle.axle_layout, vehicle.spares, tire.position));
    if (v.odometerKm !== undefined)
      await setOdometer(db, a, vehicle, v.odometerKm, "afericao", observedAt);
  } else requireThat(v.odometerKm === undefined, 422, "Hodômetro só se aplica a pneu montado.");
  await db.query(
    `insert into tire_inspections(tire,life,vehicle,position,groove_ext,groove_center,groove_int,pressure_psi,odometer_km,actor,observed_at)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      id,
      tire.life,
      tire.vehicle,
      tire.position,
      v.grooveExt,
      v.grooveCenter,
      v.grooveInt,
      v.pressurePsi,
      v.odometerKm ?? null,
      a.actor,
      observedAt ?? null,
    ],
  );
  const warn = await warningGroove(db);
  await audit(db, a, "pneu.aferido", id, {
    min: result.minGroove, life: tire.life, version: tire.version, position: tire.position,
  });
  return {
    id,
    minGroove: result.minGroove,
    belowLegal: result.belowLegal,
    level: level(result.minGroove, warn),
  };
}

async function warningGroove(db: Db): Promise<number> {
  return (await db.query("select tire_warn_groove w from policies")).rows[0]?.w ?? 50;
}

const level = (min: number | null, warn: number) =>
  min === null ? null : min < LEGAL_MIN_GROOVE ? "critico" : min < warn ? "atencao" : "ok";

const tireSelect = `select t.id,t.fire_number,t.life,t.status,t.dot,t.version,t.position,t.vehicle,v.plate,
 b.name brand,m.name model,s.name size,l.cost,l.unverified,
 (run.km is null or l.partial_history) as km_incomplete,
 run.km is null as period_incomplete, (l.km+coalesce(run.km,0))::int km,
 i.min_groove,i.spread,i.vehicle inspected_vehicle,i.position inspected_position,i.pressure_psi,i.at inspected_at
 from tires t join tire_models m on m.id=t.model join tire_brands b on b.id=m.brand join tire_sizes s on s.id=t.size
 left join vehicles v on v.id=t.vehicle
 cross join lateral (select case
   when t.status<>'montado' then 0
   when not ${confirmedPeriod} then null
   when t.position in ('E1','E2') then 0
   when v.odometer_km>=t.mounted_km then v.odometer_km-t.mounted_km
   end km offset 0) run
 left join lateral (
   select coalesce(sum(approved),0)::int cost,bool_or(unverified) unverified,
     coalesce(sum(km),0)::int km,
     -- As vidas são únicas e não negativas. A carcaça exige toda a série de 0 até a atual.
     count(*)<>t.life+1 or max(life)<>t.life as partial_history
   from fleet_life_totals where tire=t.id
 ) l on true
 left join lateral (select greatest(groove_ext,groove_center,groove_int)-least(groove_ext,groove_center,groove_int) spread,vehicle,position,least(groove_ext,groove_center,groove_int) min_groove,pressure_psi,coalesce(observed_at,at) at from tire_inspections where tire=t.id and life=t.life order by coalesce(observed_at,at) desc,id desc limit 1) i on true`;

// Compartilhado entre o indicador e a memória de cálculo. Custo zero não invalida km.
const eligibleCpk = "not km_incomplete and not unverified and km>0";

function hideFinancialFields<T extends object, K extends keyof T>(
  row: T, visible: boolean, ...fields: K[]
): Omit<T, K> & Partial<Pick<T, K>> {
  if (visible) return row;
  const result: Partial<T> = { ...row };
  for (const field of fields) delete result[field];
  return result as Omit<T, K> & Partial<Pick<T, K>>;
}

function fleetTire(r: any, warn: number, showCosts: boolean) {
  const result = { ...r, level: level(r.min_groove, warn) };
  return showCosts
    ? { ...result, cpk: r.km_incomplete || r.unverified ? null : cpk(r.cost, r.km) }
    : hideFinancialFields(result, false, "cost", "unverified");
}

const costState = `case when m.cost_cents=0 then null when m.submitted_at is null
  then 'sem_evidencia' else coalesce(d.decision,'pendente') end`;

const costReversals = `coalesce((select json_agg(json_build_object(
 'id',rv.id,'decision',rd.decision,'note',rd.note,'reviewer',ru.name,'decided_at',rd.at,
 'reason',rv.reason,'actor',ra.name,'at',rv.at
) order by rv.at,rv.id)
 from tire_cost_reversals rv join tire_cost_decisions rd on rd.id=rv.decision
 join accounts ru on ru.id=rd.actor join accounts ra on ra.id=rv.actor
 where rv.movement=m.id),'[]'::json)`;

// O cursor é o próprio evento. O PostgreSQL compara os instantes sem perder
// microssegundos e desempata pelo ID, inclusive para lotes com o mesmo horário.
async function historyPage(db: Db, tire: string, kind: "movements"|"inspections", showCosts: boolean, before?: string) {
  const movement = kind === "movements";
  const limit = movement ? 100 : 20;
  const sql = movement ? `
    select m.id,m.type,m.life,m.from_position,m.to_position,m.odometer_km,m.km_run,
      coalesce(d.adjusted,m.cost_cents) cost_cents,${costState} as cost_state,
      ${costReversals} as reversals,m.reason,m.at,u.name actor,vh.plate
    from tire_movements m left join tire_cost_current d on d.movement=m.id
    join accounts u on u.id=m.actor left join vehicles vh on vh.id=m.vehicle
    where m.tire=$1 and ($2::uuid is null or (m.at,m.id) <
      (select at,id from tire_movements where tire=$1 and id=$2))
    order by m.at desc,m.id desc limit $3` : `
    select i.id,i.life,i.position,i.groove_ext,i.groove_center,i.groove_int,
      i.pressure_psi,i.odometer_km,i.at,i.observed_at,u.name actor
    from tire_inspections i join accounts u on u.id=i.actor
    where i.tire=$1 and ($2::uuid is null or (coalesce(i.observed_at,i.at),i.id) <
      (select coalesce(observed_at,at),id from tire_inspections where tire=$1 and id=$2))
    order by coalesce(i.observed_at,i.at) desc,i.id desc limit $3`;
  const { rows } = await db.query(sql,[tire,before ?? null,limit+1]);
  const next = rows.length > limit ? rows[limit-1].id : null;
  return {
    next,
    rows: rows.slice(0,limit).map(row => movement
      ? hideFinancialFields(row,showCosts,"cost_cents","cost_state","reversals")
      : row),
  };
}

function validClock(observedAt: string, receivedAt: Date) {
  return Date.parse(observedAt) <= receivedAt.getTime() + 5 * 60_000;
}

async function applyReading(db: Db, a: Actor, v: Input<typeof f.reading>) {
  if (v.kind === "afericao") {
    await inspectTire(db, a, v.target, v, v.observedAt);
  } else {
    const vehicle = await lockVehicle(db,v.target);
    await setOdometer(db,a,vehicle,v.km,"manual",v.observedAt);
    await audit(db,a,"veiculo.hodometro",v.target,{km:v.km,observedAt:v.observedAt});
  }
}

@Controller("frota")
export class Frota {
  @Get("summary") async summary(@Req() req: Request) {
    return fleet(req, "fleet_view", async (db, a) => {
      const warn = await warningGroove(db);
      // Um único snapshot para inventário, decisões e intervenções. Sem paginação.
      const { rows: [row] } = await db.query(`
        with inventory as materialized (${tireSelect}),
        totals as (
          select count(*)::int tires,
            count(*) filter(where status='montado')::int mounted,
            count(*) filter(where status='estoque')::int storage,
            count(*) filter(where status='recapagem')::int retreading,
            count(*) filter(where status='descartado')::int discarded,
            count(*) filter(where status='montado' and min_groove<$1)::int critical,
            count(*) filter(where status='montado' and min_groove>=$1 and min_groove<$2)::int attention,
            count(*) filter(where status='montado' and min_groove is null)::int unchecked
          from inventory
        )
        select totals.*,
          (select count(*)::int from vehicles where ownership='propria') vehicles,
          (select count(*)::int from vehicles where ownership='propria' and active) active,
          (select count(*)::int from vehicles where ownership='propria' and active and odometer_km is null) "missingKm",
          coalesce((select json_agg(p order by groove,fire) from (
            select id,fire_number fire,plate,min_groove groove from inventory
            where status='montado' and min_groove<$1 order by min_groove,fire_number limit 5
          ) p),'[]') priorities,
          case when $3 then (select count(*)::int from fleet_conflicts
            where resolved_at is null and (actor=$4 or $5)) end conflicts,
          case when $6 then (select json_build_object(
            'approved',coalesce(sum(coalesce(d.adjusted,m.cost_cents)) filter(where d.decision='aprovado'),0),
            'pending',count(*) filter(where m.submitted_at is not null and d.id is null),
            'current',(select coalesce(sum(cents),0) from fleet_postings where at>=now()-interval '30 days'),
            'previous',(select coalesce(sum(cents),0) from fleet_postings where at>=now()-interval '60 days' and at<now()-interval '30 days')
          ) from tire_movements m left join tire_cost_current d on d.movement=m.id where m.cost_cents>0)
          end finance,
          case when $6 then (select json_build_object('eligible',count(*),
            'unpaid',count(*) filter(where cost=0),'includedCost',coalesce(sum(cost),0),
            'cpk',round(sum(cost)::numeric*1000/nullif(sum(km),0)))
            from inventory where ${eligibleCpk})
          end efficiency
        from totals`, [LEGAL_MIN_GROOVE, warn, can(a.role,"inspect"), a.actor,
          ["admin","gestor_frota"].includes(a.role), can(a.role,"fleet_cost_view")]);
      const { efficiency, finance, conflicts, ...inventory } = row;
      return f.summary.parse({
        ...inventory,
        ...(conflicts !== null ? { conflicts } : {}),
        ...(finance ? { finance: { ...finance, ...efficiency } } : {}),
      });
    });
  }

  @Get("cpk-basis") async basis(@Req() req: Request, @Query() raw: unknown) {
    const { page, group } = z.strictObject({
      page: z.coerce.number().int().min(1).max(100000).default(1),
      group: z.enum(["todos","incluidos","sem_custo","excluidos"]).default("todos")
    }).parse(raw);
    return fleet(req, "fleet_cost_view", async (db, a) => {
      permit(a, "fleet_view");
      // Uma leitura MVCC por página. Não somar resultados de snapshots distintos no cliente.
      const { rows: [result] } = await db.query(`
        with inventory as materialized (
          select id,fire_number,brand,model,size,life,cost,km,case
            when ${eligibleCpk} then 'incluido'
            when km_incomplete then 'parcial'
            when unverified is distinct from false then 'evidencia'
            else 'distancia' end as basis
          from (${tireSelect}) t
        ), sample as (select * from inventory where basis='incluido'),
        filtered as (select *,case when basis='incluido' then 0 else 1 end as ord from inventory
          where $2='todos' or ($2='sem_custo' and basis='incluido' and cost=0)
            or ($2='incluidos' and basis='incluido') or ($2='excluidos' and basis<>'incluido'))
        select (select count(*)::int from filtered) matches,now() as updated, (select count(*)::int from inventory) total,
          (select count(*)::int from tire_movements m left join tire_cost_decisions d on d.movement=m.id
            where m.cost_cents>0 and m.submitted_at is not null and d.id is null) pending,
          count(*)::int eligible, count(*) filter(where cost=0)::int unpaid,
          coalesce(sum(cost),0)::float8 amount,coalesce(sum(km),0)::float8 distance,
          round(sum(cost)::numeric*1000/nullif(sum(km),0))::float8 cpk,
          coalesce((select json_agg(to_jsonb(r)-'ord' order by ord,cost desc,fire_number,id) from (
            select * from filtered order by ord,cost desc,fire_number,id limit 20 offset $1
          ) r),'[]') as rows
        from sample`, [(page-1)*20,group]);
      return result;
    });
  }

  @Post("readings") async record(@Req() req: Request, @Body() raw: unknown) {
    const v = f.reading.parse(raw);
    return fleet(req, "inspect", (db, a) =>
      once(db, a, v.mutationId, "frota.leitura", v, async () => {
        // O destino precisa existir nesta filial antes de aceitar ou criar conflito.
        const tire = v.kind === "afericao";
        const item = await db.query(tire
          ? "select now() received from tires where id=$1 for update"
          : "select now() received from vehicles where id=$1 and ownership='propria' for update", [v.target]);
        requireThat(item.rowCount, 404, "Registro indisponível nesta filial.");
        await db.query("savepoint leitura");
        try {
          requireThat(validClock(v.observedAt, item.rows[0].received), 422,
            "Horário futuro. Confira o relógio do dispositivo e repita a leitura.");
          await applyReading(db, a, v);
          return { id: v.target, state: "registrada" };
        } catch (err) {
          if (!(err instanceof Fault) || ![409,422].includes(err.status)) throw err;
          await db.query("rollback to savepoint leitura");
          const {id} = (await db.query(
            "insert into fleet_conflicts(actor,reading,issue) values($1,$2,$3) returning id",
            [a.actor,v,err.message],
          )).rows[0];
          await audit(db,a,"leitura.conflito",id,{mutationId:v.mutationId,target:v.target});
          return { id, state: "conflito" };
        }
      }),
    );
  }

  @Get("conflicts") async conflicts(@Req() req: Request) {
    return fleet(req,"inspect",async (db,a) => ({
      rows:(await db.query(
        `select c.id,c.reading,c.issue,c.at,u.name author,c.resolution,c.resolved_at,r.name reviewer,
          coalesce(t.fire_number,v.plate) label,coalesce(v.odometer_km,m.odometer_km) current_km,
          t.version,t.position,t.life
         from fleet_conflicts c join accounts u on u.id=c.actor left join accounts r on r.id=c.reviewer
         left join tires t on t.id=(c.reading->>'target')::uuid and c.reading->>'kind'='afericao'
         left join vehicles m on m.id=t.vehicle
         left join vehicles v on v.id=(c.reading->>'target')::uuid and c.reading->>'kind'='km'
         where c.actor=$1 or $2 order by c.resolved_at nulls first,c.at desc`,
        [a.actor,a.role==="gestor_frota" || a.role==="admin"],
      )).rows.map((c) => ({ ...c, valid_clock: validClock(c.reading.observedAt, c.at) })),
    }));
  }

  @Post("conflicts/:id/resolve") async resolve(
    @Req() req: Request, @Param("id") rawId: string, @Body() raw: unknown,
  ) {
    const id=uuid.parse(rawId);
    const v=f.resolution.parse(raw);
    return fleet(req,"inspect",(db,a)=>{
      requireThat(a.role==="gestor_frota",403,"Apenas o gestor de frota resolve conflitos.");
      return once(db,a,v.mutationId,"frota.resolver",[id,v],async()=>{
        const row=(await db.query("select reading,at,resolution from fleet_conflicts where id=$1 for update",[id])).rows[0];
        // RLS só permite FOR UPDATE em linhas não resolvidas.
        if (!row) {
          const done = await db.query("select 1 from fleet_conflicts where id=$1",[id]);
          requireThat(done.rowCount,404,"Conflito indisponível.");
          throw new Fault(409,"CONFLITO","Conflito já resolvido.");
        }
        const reading=f.reading.parse(row.reading);
        if(v.action==="corrigir"){
          requireThat(validClock(reading.observedAt, row.at), 409,
            "Horário inconsistente. Descarte e repita a leitura.");
          // Conservar a versão original. Nunca mover uma aferição para outra vida ou posição.
          await applyReading(db,a,reading.kind==="km"
            ? {...reading,km:v.km}
            : {...reading,odometerKm:v.km});
        }
        await db.query("update fleet_conflicts set resolution=$2,reviewer=$3,resolved_at=clock_timestamp() where id=$1",[id,v,a.actor]);
        await audit(db,a,"leitura."+v.action,id,{mutationId:v.mutationId,original:reading.mutationId});
        return {id};
      });
    });
  }

  @Get("adjustments") adjustments(@Req() req: Request) {
    return fleet(req,"fleet_cost_view",adjustments);
  }
  @Post("adjustments/preview") simulate(@Req() req: Request,@Body() raw: unknown) {
    return fleet(req,"fleet_cost_view",(db,a)=>previewAdjustment(db,a,f.adjustment.parse(raw)));
  }
  @Post("adjustments") propose(@Req() req: Request,@Body() raw: unknown) {
    return fleet(req,"fleet_cost_view",(db,a)=>propose(db,a,f.adjustmentSubmit.parse(raw)));
  }
  @Post("adjustments/:id/review") review(@Req() req: Request,@Param("id") id:string,@Body() raw: unknown) {
    return fleet(req,"fleet_decide",(db,a)=>review(db,a,uuid.parse(id),f.adjustmentReview.parse(raw)));
  }
  @Get("costs") async costs(@Req() req: Request) {
    return fleet(req, "fleet_cost_view", async (db, a) => ({
      rows: (await db.query(
        `select m.id,m.tire,m.life,t.fire_number,m.type,coalesce(d.adjusted,m.cost_cents) cost_cents,
        m.cost_cents original_cents,m.at,u.name author,${costState} state,d.at decided_at,d.note,r.name reviewer,
        origin.period,origin.period<>fleet_month(m.tenant,m.branch,now()) closed,
        ${costReversals} reversals,
        (m.actor<>$1 or not exists (select 1 from memberships o where o.tenant=m.tenant
          and o.branch=m.branch and o.active and o.role in ('gestor_frota','financeiro')
          and o.actor<>m.actor)) decidable
        from tire_movements m join tires t on t.id=m.tire join accounts u on u.id=m.actor
        left join tire_cost_current d on d.movement=m.id left join accounts r on r.id=d.actor
        left join tire_cost_decisions origin on origin.id=d.id
        where m.cost_cents>0 order by (m.submitted_at is not null and d.id is null) desc,m.at desc`,
        [a.actor],
      )).rows,
    }));
  }

  @Post("costs/:id/decision") async decide(
    @Req() req: Request, @Param("id") rawId: string, @Body() raw: unknown,
  ) {
    const id = uuid.parse(rawId).toLowerCase();
    const v = f.costDecision.parse(raw);
    return fleet(req, "fleet_decide", (db, a) =>
      once(db, a, v.mutationId, "frota.custo", [id, v], async () => {
        // A vida serializa aprovações distintas inclusive após recapagem.
        const m = (await db.query(
          `select m.tire,m.life,m.cost_cents,m.submitted_at,m.actor,m.tenant,m.branch from tire_movements m
           join tire_lives l on l.tire=m.tire and l.life=m.life
           where m.id=$1 and m.cost_cents>0 for update of l`, [id],
        )).rows[0];
        requireThat(m, 404, "Custo não encontrado.");
        requireThat(m.submitted_at, 409, "Reconcilie o histórico antes de decidir.");
        const previous = (await db.query("select decision from tire_cost_current where movement=$1", [id])).rows[0];
        requireThat(!previous, 409, "Este custo já tem uma decisão.", "CONFLITO");
        if (m.actor === a.actor) {
          // Só decide o próprio lançamento quando não há outro gestor ou financeiro ativo na filial.
          const other = (await db.query(
            `select 1 from memberships o where o.tenant=$1 and o.branch=$2 and o.active
             and o.role in ('gestor_frota','financeiro') and o.actor<>$3 limit 1`,
            [m.tenant, m.branch, a.actor],
          )).rowCount;
          requireThat(!other, 403,
            "Quem registrou o custo não pode decidi-lo. Peça a outro gestor ou ao financeiro.",
            "AUTOAPROVACAO");
        }
        if (v.decision === "aprovado") {
          const life = (await db.query("select approved from fleet_life_totals where tire=$1 and life=$2", [m.tire,m.life])).rows[0];
          requireThat(life.approved + m.cost_cents <= MAX_LIFE_COST, 422, "Custo acumulado acima do limite.");
        }
        await db.query(
          "insert into tire_cost_decisions(movement,decision,note,actor) values($1,$2,$3,$4)",
          [id, v.decision, v.note, a.actor],
        );
        await audit(db,a,"custo."+v.decision,id,{tire:m.tire,life:m.life,mutationId:v.mutationId});
        return {id, decision:v.decision};
      }),
    );
  }

  @Post("costs/:id/reversal") async reverseCost(
    @Req() req: Request, @Param("id") rawId: string, @Body() raw: unknown,
  ) {
    const id = uuid.parse(rawId).toLowerCase();
    const v = f.costReversal.parse(raw);
    return fleet(req, "fleet_decide", (db, a) =>
      once(db, a, v.mutationId, "frota.estorno_custo", [id, v], async () => {
        const m = (await db.query(
          `select m.tire,m.life,m.cost_cents,m.submitted_at,m.actor,m.tenant,m.branch from tire_movements m
           join tire_lives l on l.tire=m.tire and l.life=m.life
           where m.id=$1 and m.cost_cents>0 for update of l`, [id],
        )).rows[0];
        requireThat(m, 404, "Custo não encontrado.");
        const active = (await db.query(
          `select d.id,d.decision,d.note,d.actor,d.at,o.period=fleet_month(d.tenant,d.branch,now()) as open
           from tire_cost_current d join tire_cost_decisions o on o.id=d.id where d.movement=$1`, [id],
        )).rows[0];
        requireThat(active, 409, "Este custo não tem decisão ativa.", "CONFLITO");
        requireThat(active.open,409,"Mês encerrado. Solicite uma compensação no mês aberto.");
        if (m.actor === a.actor) {
          const other = (await db.query(
            `select 1 from memberships o where o.tenant=$1 and o.branch=$2 and o.active
             and o.role in ('gestor_frota','financeiro') and o.actor<>$3 limit 1`,
            [m.tenant, m.branch, a.actor],
          )).rowCount;
          requireThat(!other, 403,
            "Quem registrou o custo não pode estornar a decisão. Peça a outro gestor ou ao financeiro.",
            "AUTOAPROVACAO");
        }
        const reversal = (await db.query(
          "insert into tire_cost_reversals(movement,decision,reason,actor) values($1,$2,$3,$4) returning id",
          [id, active.id, v.reason, a.actor],
        )).rows[0];
        await audit(db, a, "custo.estorno", id, {
          tire: m.tire, life: m.life, decision: active.id,
          decision_value: active.decision, reason: v.reason, mutationId: v.mutationId,
        });
        return { id: reversal.id as string, movement: id };
      }),
    );
  }

  @Get("catalog") async catalog(@Req() req: Request) {
    return fleet(req, "fleet_view", async (db) => ({
      brands: (await db.query("select id,name from tire_brands order by name")).rows,
      models: (
        await db.query(
          "select m.id,m.name,m.brand,b.name brand_name from tire_models m join tire_brands b on b.id=m.brand order by b.name,m.name",
        )
      ).rows,
      sizes: (await db.query("select id,name from tire_sizes order by name")).rows,
      retreaders: (await db.query("select id,name from retreaders order by name")).rows,
    }));
  }

  @Post("catalog/:kind") async addCatalog(
    @Req() req: Request,
    @Param("kind") key: string,
    @Body() raw: unknown,
  ) {
    const kind = z.enum(f.catalogKinds).parse(key);
    return fleet(req, "fleet_admin", async (db, a) => {
      const v: any = f.catalogEntry[kind].parse(raw);
      if(kind==="models") requireThat((await db.query("select id from tire_brands where id=$1 union all select id from catalog_requests where kind='brands' and state='pendente' and id=$1",[v.brand])).rowCount,422,"Marca indisponível.");
      const row=(await db.query("insert into catalog_requests(tenant,kind,name,brand) values($1,$2,$3,$4) returning id",[a.tenant,kind,v.name,v.brand])).rows[0];
      await audit(db, a, "catalogo." + kind, row.id, { name: v.name });
      return { id: row.id as string };
    });
  }

  @Get("vehicles") async vehicles(@Req() req: Request) {
    return fleet(req, "fleet_view", async (db) => ({
      rows: (
        await db.query(
          `select v.id,v.plate,v.kind,v.axle_layout,v.spares,v.odometer_km,v.brand,v.model,v.year,v.active,
 (select count(*) from tires t where t.vehicle=v.id and t.status='montado')::int mounted
 from vehicles v where v.ownership='propria' order by v.plate`,
        )
      ).rows,
    }));
  }

  @Post("vehicles") async addVehicle(@Req() req: Request, @Body() raw: unknown) {
    const v = f.fleetVehicle.parse(raw);
    return fleet(req, "fleet_admin", (db, a) =>
      once(db, a, v.mutationId, "frota.veiculo", v, () => createVehicle(db, a, v)),
    );
  }

  @Get("vehicles/:id") async vehicle(@Req() req: Request, @Param("id") id: string) {
    uuid.parse(id);
    return fleet(req, "fleet_view", async (db, a) => {
      const showCosts = can(a.role, "fleet_cost_view");
      const vehicle = (
        await db.query(
          "select id,plate,kind,axle_layout,spares,odometer_km,brand,model,year,active from vehicles where id=$1 and ownership='propria' for share",
          [id],
        )
      ).rows[0];
      requireThat(vehicle, 404, "Veículo não encontrado.");
      const warn = await warningGroove(db);
      const tires = (
        await db.query("select q.*, (select count(*)::int from tire_movements h where h.tire=q.id) as movement_count from (" + tireSelect + " where t.vehicle=$1 and t.status='montado') q", [id])
      ).rows.map((r) => fleetTire(r, warn, showCosts));
      return {
        vehicle,
        positions: positionsOf(vehicle.axle_layout, vehicle.spares).map((p) => {
          const t = tires.find((x: any) => x.position === p.code);
          return {
            ...p,
            tire: t ?? null,
          };
        }),
      };
    });
  }

  @Post("vehicles/:id/odometer") async setKm(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    uuid.parse(id);
    const v = f.odometer.parse(raw);
    return fleet(req, "tire_move", (db, a) =>
      once(db, a, v.mutationId, "frota.hodometro", [id, v], async () => {
        const vehicle = await lockVehicle(db, id);
        await setOdometer(db, a, vehicle, v.km, "manual");
        await audit(db, a, "veiculo.hodometro", id, { km: v.km });
        return { id, km: v.km };
      }),
    );
  }

  @Post("vehicles/:id/tire-swaps") async swap(
    @Req() req: Request,
    @Param("id") rawId: string,
    @Body() raw: unknown,
  ) {
    const id = uuid.parse(rawId).toLowerCase();
    const v = f.tireSwap.parse(raw);
    return fleet(req, "tire_move", (db, a) =>
      once(db, a, v.mutationId, "frota.troca", [id, v], () => swapTires(db, a, id, v)),
    );
  }

  @Get("tires") async tires(@Req() req: Request, @Query() raw: unknown) {
    const q = f.tireList.parse(raw);
    return fleet(req, "fleet_view", async (db, a) => {
      const showCosts = can(a.role, "fleet_cost_view");
      const warn = await warningGroove(db);
      const like = "%" + (q.q ?? "").replace(/[\\%_]/g, "\\$&") + "%";
      const order = {fire_number:"fire_number",status:"status::text",km:"km",min_groove:"min_groove"}[q.sort];
      const size = 200;
      const {rows} = await db.query(`
        select inventory.*, count(*) over()::int matches from (${tireSelect}
          where ($1::text is null or t.status=$1)
          and ($2='%%' or t.fire_number ilike $2 or v.plate ilike $2 or m.name ilike $2 or b.name ilike $2)
          and ($3::text is null or $3=case
            when i.min_groove is null then 'none'
            when i.min_groove<$4 then 'critico'
            when i.min_groove<$5 then 'atencao' else 'ok' end)
        ) inventory
        order by ${order} ${q.direction} nulls last,fire_number,id limit $6 offset $7`,
        [q.status ?? null, like, q.risk ?? null, LEGAL_MIN_GROOVE, warn, size, (q.page-1)*size]);
      return {
        rows: rows.map(({matches: _matches,...r}) => fleetTire(r,warn,showCosts)),
        total: rows[0]?.matches ?? 0, page:q.page, pageSize:size,
      };
    });
  }

  @Post("tires") async addTire(@Req() req: Request, @Body() raw: unknown) {
    const v = f.tireCreate.parse(raw);
    return fleet(req, "fleet_admin", (db, a) =>
      once(db, a, v.mutationId, "frota.pneu", v, () => registerTire(db, a, v)),
    );
  }

  @Get("tires/:id/history") history(@Req() req: Request, @Param("id") id: string, @Query() raw: unknown) {
    uuid.parse(id);
    const {kind,before} = f.tireHistory.parse(raw);
    return fleet(req,"fleet_view",async (db,a)=>{
      requireThat((await db.query("select id from tires where id=$1",[id])).rowCount,404,"Pneu não encontrado.");
      return historyPage(db,id,kind,can(a.role,"fleet_cost_view"),before);
    });
  }

  @Get("tires/:id") async tire(@Req() req: Request, @Param("id") id: string) {
    uuid.parse(id);
    return fleet(req, "fleet_view", async (db, a) => {
      const showCosts = can(a.role, "fleet_cost_view");
      // Estabiliza a vida e os movimentos entre as consultas do detalhe.
      const locked = await db.query("select id from tires where id=$1 for share", [id]);
      requireThat(locked.rowCount, 404, "Pneu não encontrado.");
      // Uma aprovação bloqueia a vida sem editar o pneu. Mantenha a mesma
      // decisão na carcaça, nas vidas e no histórico desta resposta.
      if (showCosts)
        await db.query("select life from tire_lives where tire=$1 order by life for share", [id]);
      const tire = (await db.query(tireSelect + " where t.id=$1", [id])).rows[0];
      requireThat(tire, 404, "Pneu não encontrado.");
      const lives = (
        await db.query(
          "select l.life,(select b.eligible from bi_lives b where b.tire=l.tire and b.life=l.life) reconciled,l.approved cost_cents,l.unverified,l.cost_cents legacy,l.km,l.tread,r.name retreader,l.started_at,l.ended_at from fleet_life_totals l left join retreaders r on r.id=l.retreader where l.tire=$1 order by l.life",
          [id],
        )
      ).rows;
      const current = tire.km - lives.reduce((s: number, l: any) => s + l.km, 0);
      const result = tireCpk(
        lives.map((l: any) => ({
          life: l.life,
          costCents: l.cost_cents,
          km: l.km + (l.life === tire.life ? current : 0),
        })),
      );
      const movements = await historyPage(db,id,"movements",showCosts);
      const inspections = await historyPage(db,id,"inspections",showCosts);
      return {
        tire: fleetTire(tire, await warningGroove(db), showCosts),
        ...(showCosts ? {cpkHistory:(await db.query(`
          select h.id,h.life,h.at,h.kind,h.km_before,h.km_after,h.cost_before,h.cost_after,u.name actor,
            coalesce(d.note,x.reason,p.reason) reason,r.reason review
          from fleet_cpk_history h join accounts u on u.id=h.actor
          left join tire_cost_decisions d on d.id=h.event
          left join tire_cost_reversals x on x.id=h.event
          left join fleet_adjustment_reviews r on r.id=h.event
          left join fleet_adjustments p on p.id=r.adjustment
          where h.tire=$1 order by h.at desc,h.id desc`,[id])).rows.map(h=>({
            ...h,before:cpk(h.cost_before,h.km_before),after:cpk(h.cost_after,h.km_after)
          }))} : {}),
        lives: result.byLife.map((l, i) => {
          if (!showCosts) return { life: l.life, km: l.km };
          const { unverified, legacy } = lives[i];
          return { ...l, unverified, legacy, reconciled:lives[i].reconciled,
            cpk: unverified || (tire.period_incomplete && l.life === tire.life) ? null : l.cpk };
        }),
        // Os extremos por vida não dependem da janela dos 20 eventos recentes.
        endpoints: (await db.query(`
          select l.life, pair.* from tire_lives l
          cross join lateral (
            (select 'first' as boundary, id,at,observed_at,groove_ext,groove_center,groove_int,pressure_psi
             from tire_inspections where tire=l.tire and life=l.life
             order by coalesce(observed_at,at),id limit 1)
            union all
            (select 'last',id,at,observed_at,groove_ext,groove_center,groove_int,pressure_psi
             from tire_inspections where tire=l.tire and life=l.life
             order by coalesce(observed_at,at) desc,id desc limit 1)
          ) pair where l.tire=$1`,[id])).rows,
        movements: movements.rows,
        inspections: inspections.rows,
        nextMovement: movements.next,
        nextInspection: inspections.next,
      };
    });
  }

  @Post("tires/:id/movements") async movement(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    uuid.parse(id);
    const v = f.tireMovement.parse(raw);
    return fleet(req, "tire_move", (db, a) =>
      once(db, a, v.mutationId, "frota.movimento", [id, v], () => moveTire(db, a, id, v)),
    );
  }

  @Post("tires/:id/inspections") async inspect(
    @Req() req: Request,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    uuid.parse(id);
    const v = f.tireInspection.parse(raw);
    return fleet(req, "inspect", (db, a) =>
      once(db, a, v.mutationId, "frota.afericao", [id, v], () => inspectTire(db, a, id, v)),
    );
  }
}
