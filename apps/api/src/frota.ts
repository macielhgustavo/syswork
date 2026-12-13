import { Controller, Get, Post, Body, Req, Param, Query } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import * as f from "../../../packages/contracts/frota";
import { uuid } from "../../../packages/contracts";
import type { Db } from "../../../packages/db";
import type { Action } from "../../../packages/domain";
import {
  checkOdometer,
  cpk,
  inspection,
  LEGAL_MIN_GROOVE,
  nextStatus,
  positionsOf,
  stintKm,
  tireCpk,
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
) {
  rule(() => checkOdometer(vehicle.odometer_km, next));
  await db.query("update vehicles set odometer_km=$2 where id=$1", [
    vehicle.id,
    next,
  ]);
  await db.query(
    "insert into odometer_readings(vehicle,km,source,actor) values($1,$2,$3,$4)",
    [vehicle.id, next, source, a.actor],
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
    [tire.id, v.life, v.costCents, v.retreader ?? null],
  );
  await db.query(
    "insert into tire_movements(tire,type,life,cost_cents,retreader,actor) values($1,'cadastro',$2,$3,$4,$5)",
    [tire.id, v.life, v.costCents, v.retreader ?? null, a.actor],
  );
  await audit(db, a, "pneu.criado", tire.id, { fire: v.fireNumber });
  return { id: tire.id as string, version: 1 };
}

export async function moveTire(
  db: Db,
  a: Actor,
  id: string,
  v: Input<typeof f.tireMovement>,
) {
  const tire = (
    await db.query("select * from tires where id=$1 for update", [id])
  ).rows[0];
  requireThat(tire, 404, "Pneu não encontrado.");
  requireThat(
    tire.version === v.baseVersion,
    409,
    "O pneu foi alterado por outra pessoa. Recarregue e tente de novo.",
    "CONFLITO",
  );
  const status = rule(() => nextStatus(tire.status, v.type));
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
  const freeSlot = async (vehicle: { id: string; axle_layout: string; spares: number }, position: string) => {
    requireThat(
      rule(() => positionsOf(vehicle.axle_layout, vehicle.spares)).some(
        (p) => p.code === position,
      ),
      422,
      "Posição inexistente neste veículo.",
    );
    const busy = await db.query(
      "select 1 from tires where vehicle=$1 and position=$2 and status='montado'",
      [vehicle.id, position],
    );
    requireThat(!busy.rowCount, 409, "Já existe um pneu nesta posição.", "OCUPADA");
  };

  if (v.type === "montagem") {
    const vehicle = await lockVehicle(db, v.vehicle!);
    await freeSlot(vehicle, v.position!);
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
    const vehicle = await lockVehicle(db, tire.vehicle);
    requireThat(
      !v.vehicle || v.vehicle === tire.vehicle,
      422,
      "O rodízio acontece no mesmo veículo. Para trocar de veículo, retire e monte.",
    );
    requireThat(v.position !== tire.position, 422, "O pneu já está nesta posição.");
    await freeSlot(vehicle, v.position!);
    if (v.odometerKm !== undefined)
      await setOdometer(db, a, vehicle, v.odometerKm, "movimentacao");
    const fromSpare = /^E[1-2]$/.test(tire.position);
    const toSpare = /^E[1-2]$/.test(v.position!);
    if (fromSpare !== toSpare) {
      const boundary = vehicle.odometer_km;
      requireThat(boundary !== null, 422, "Informe o hodômetro para mudar entre estepe e rodagem.");
      const run = fromSpare ? 0 : rule(() => stintKm(tire.mounted_km, boundary!));
      await db.query(
        "update tire_lives set km=km+$3 where tire=$1 and life=$2",
        [id, tire.life, run],
      );
      set.mounted_km = boundary;
      movement.km_run = run;
    }
    set.position = v.position;
    Object.assign(movement, {
      vehicle: vehicle.id,
      from_position: tire.position,
      to_position: v.position,
      odometer_km: fromSpare !== toSpare ? vehicle.odometer_km : v.odometerKm ?? null,
    });
  } else if (v.type === "retirada") {
    const vehicle = await lockVehicle(db, tire.vehicle);
    await setOdometer(db, a, vehicle, v.odometerKm!, "movimentacao");
    const run = /^E[1-2]$/.test(tire.position) ? 0 : rule(() => stintKm(tire.mounted_km, v.odometerKm!));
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
    requireThat(tire.life < 9, 422, "O pneu atingiu o limite de vidas.");
    await db.query(
      "update tire_lives set ended_at=now() where tire=$1 and life=$2",
      [id, tire.life],
    );
    await db.query(
      "insert into tire_lives(tire,life,cost_cents,retreader) values($1,$2,$3,$4)",
      [id, tire.life + 1, v.costCents, v.retreader ?? null],
    );
    set.life = tire.life + 1;
    movement.life = tire.life + 1;
  } else if (v.type === "conserto") {
    const sum = (
      await db.query(
        "select cost_cents from tire_lives where tire=$1 and life=$2 for update",
        [id, tire.life],
      )
    ).rows[0].cost_cents;
    requireThat(sum + v.costCents <= MAX_LIFE_COST, 422, "Custo acumulado acima do limite.");
    await db.query(
      "update tire_lives set cost_cents=cost_cents+$3 where tire=$1 and life=$2",
      [id, tire.life, v.costCents],
    );
    if (tire.vehicle) movement.vehicle = tire.vehicle;
  } else if (v.type === "descarte") {
    await db.query(
      "update tire_lives set ended_at=now() where tire=$1 and life=$2",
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
) {
  const tire = (await db.query("select * from tires where id=$1", [id])).rows[0];
  requireThat(tire, 404, "Pneu não encontrado.");
  requireThat(tire.status !== "descartado", 422, "Pneu descartado não recebe aferição.");
  const result = rule(() =>
    inspection([v.grooveExt, v.grooveCenter, v.grooveInt], v.pressurePsi),
  );
  if (v.odometerKm !== undefined) {
    requireThat(tire.vehicle, 422, "Hodômetro só se aplica a pneu montado.");
    await setOdometer(db, a, await lockVehicle(db, tire.vehicle), v.odometerKm, "afericao");
  }
  await db.query(
    `insert into tire_inspections(tire,life,vehicle,position,groove_ext,groove_center,groove_int,pressure_psi,odometer_km,actor)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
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
    ],
  );
  const warn =
    (await db.query("select tire_warn_groove w from policies")).rows[0]?.w ?? 50;
  await audit(db, a, "pneu.aferido", id, { min: result.minGroove });
  return {
    id,
    minGroove: result.minGroove,
    belowLegal: result.belowLegal,
    level: result.belowLegal ? "critico" : result.minGroove < warn ? "atencao" : "ok",
  };
}

const level = (min: number | null, warn = 50) =>
  min === null ? null : min < LEGAL_MIN_GROOVE ? "critico" : min < warn ? "atencao" : "ok";

const tireSelect = `select t.id,t.fire_number,t.life,t.status,t.dot,t.version,t.position,t.vehicle,v.plate,
 b.name brand,m.name model,s.name size,l.cost,
 (l.km+case when t.status='montado' and t.position !~ '^E[1-2](coalesce(v.odometer_km,0)-t.mounted_km,0) else 0 end)::int km,
 i.min_groove,i.pressure_psi,i.at inspected_at
 from tires t join tire_models m on m.id=t.model join tire_brands b on b.id=m.brand join tire_sizes s on s.id=t.size
 left join vehicles v on v.id=t.vehicle
 left join lateral (select coalesce(sum(cost_cents),0)::int cost,coalesce(sum(km),0)::int km from tire_lives where tire=t.id) l on true
 left join lateral (select least(groove_ext,groove_center,groove_int) min_groove,pressure_psi,at from tire_inspections where tire=t.id and life=t.life order by at desc,id desc limit 1) i on true`;

function withCpk(r: any) {
  return {
    ...r,
    cpk: cpk(r.cost, r.km),
    level: level(r.min_groove),
  };
}

@Controller("frota")
export class Frota {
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
      const row = (
        kind === "models"
          ? await db.query(
              "insert into tire_models(brand,name) values($1,$2) returning id",
              [v.brand, v.name],
            )
          : await db.query(
              `insert into ${{ brands: "tire_brands", sizes: "tire_sizes", retreaders: "retreaders" }[kind]}(name) values($1) returning id`,
              [v.name],
            )
      ).rows[0];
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
    return fleet(req, "fleet_view", async (db) => {
      const vehicle = (
        await db.query(
          "select id,plate,kind,axle_layout,spares,odometer_km,brand,model,year,active from vehicles where id=$1 and ownership='propria'",
          [id],
        )
      ).rows[0];
      requireThat(vehicle, 404, "Veículo não encontrado.");
      const tires = (
        await db.query(tireSelect + " where t.vehicle=$1 and t.status='montado'", [id])
      ).rows.map(withCpk);
      const warn =
        (await db.query("select tire_warn_groove w from policies")).rows[0]?.w ?? 50;
      return {
        vehicle,
        positions: positionsOf(vehicle.axle_layout, vehicle.spares).map((p) => {
          const t = tires.find((x: any) => x.position === p.code);
          return {
            ...p,
            tire: t ? { ...t, level: level(t.min_groove, warn) } : null,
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

  @Get("tires") async tires(@Req() req: Request, @Query() raw: unknown) {
    const q = f.tireList.parse(raw);
    return fleet(req, "fleet_view", async (db) => {
      const like = "%" + (q.q ?? "").replace(/[\\%_]/g, "\\$&") + "%";
      const rows = (
        await db.query(
          tireSelect +
            ` where ($1::text is null or t.status=$1) and ($2='%%' or t.fire_number ilike $2 or v.plate ilike $2 or m.name ilike $2 or b.name ilike $2)
 order by t.fire_number limit 200`,
          [q.status ?? null, like],
        )
      ).rows.map(withCpk);
      return { rows };
    });
  }

  @Post("tires") async addTire(@Req() req: Request, @Body() raw: unknown) {
    const v = f.tireCreate.parse(raw);
    return fleet(req, "fleet_admin", (db, a) =>
      once(db, a, v.mutationId, "frota.pneu", v, () => registerTire(db, a, v)),
    );
  }

  @Get("tires/:id") async tire(@Req() req: Request, @Param("id") id: string) {
    uuid.parse(id);
    return fleet(req, "fleet_view", async (db) => {
      const tire = (await db.query(tireSelect + " where t.id=$1", [id])).rows[0];
      requireThat(tire, 404, "Pneu não encontrado.");
      const lives = (
        await db.query(
          "select l.life,l.cost_cents,l.km,l.tread,r.name retreader,l.started_at,l.ended_at from tire_lives l left join retreaders r on r.id=l.retreader where l.tire=$1 order by l.life",
          [id],
        )
      ).rows;
      const current = tire.km - lives.reduce((s: number, l: any) => s + l.km, 0);
      const result = tireCpk(
        lives.map((l: any, i: number) => ({
          life: l.life,
          costCents: l.cost_cents,
          km: l.km + (i === lives.length - 1 ? current : 0),
        })),
      );
      return {
        tire: withCpk(tire),
        lives: result.byLife,
        movements: (
          await db.query(
            "select m.id,m.type,m.life,m.from_position,m.to_position,m.odometer_km,m.km_run,m.cost_cents,m.reason,m.at,u.name actor,vh.plate from tire_movements m join accounts u on u.id=m.actor left join vehicles vh on vh.id=m.vehicle where m.tire=$1 order by m.at desc limit 100",
            [id],
          )
        ).rows,
        inspections: (
          await db.query(
            "select i.id,i.life,i.position,i.groove_ext,i.groove_center,i.groove_int,i.pressure_psi,i.odometer_km,i.at,u.name actor from tire_inspections i join accounts u on u.id=i.actor where i.tire=$1 order by i.at desc limit 20",
            [id],
          )
        ).rows,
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
 then greatest(coalesce(v.odometer_km,0)-t.mounted_km,0) else 0 end)::int km,
 i.min_groove,i.pressure_psi,i.at inspected_at
 from tires t join tire_models m on m.id=t.model join tire_brands b on b.id=m.brand join tire_sizes s on s.id=t.size
 left join vehicles v on v.id=t.vehicle
 left join lateral (select coalesce(sum(cost_cents),0)::int cost,coalesce(sum(km),0)::int km from tire_lives where tire=t.id) l on true
 left join lateral (select least(groove_ext,groove_center,groove_int) min_groove,pressure_psi,at from tire_inspections where tire=t.id and life=t.life order by at desc,id desc limit 1) i on true`;

function withCpk(r: any) {
  return {
    ...r,
    cpk: cpk(r.cost, r.km),
    level: level(r.min_groove),
  };
}

@Controller("frota")
export class Frota {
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
      const row = (
        kind === "models"
          ? await db.query(
              "insert into tire_models(brand,name) values($1,$2) returning id",
              [v.brand, v.name],
            )
          : await db.query(
              `insert into ${{ brands: "tire_brands", sizes: "tire_sizes", retreaders: "retreaders" }[kind]}(name) values($1) returning id`,
              [v.name],
            )
      ).rows[0];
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
    return fleet(req, "fleet_view", async (db) => {
      const vehicle = (
        await db.query(
          "select id,plate,kind,axle_layout,spares,odometer_km,brand,model,year,active from vehicles where id=$1 and ownership='propria'",
          [id],
        )
      ).rows[0];
      requireThat(vehicle, 404, "Veículo não encontrado.");
      const tires = (
        await db.query(tireSelect + " where t.vehicle=$1 and t.status='montado'", [id])
      ).rows.map(withCpk);
      const warn =
        (await db.query("select tire_warn_groove w from policies")).rows[0]?.w ?? 50;
      return {
        vehicle,
        positions: positionsOf(vehicle.axle_layout, vehicle.spares).map((p) => {
          const t = tires.find((x: any) => x.position === p.code);
          return {
            ...p,
            tire: t ? { ...t, level: level(t.min_groove, warn) } : null,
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

  @Get("tires") async tires(@Req() req: Request, @Query() raw: unknown) {
    const q = f.tireList.parse(raw);
    return fleet(req, "fleet_view", async (db) => {
      const like = "%" + (q.q ?? "").replace(/[\\%_]/g, "\\$&") + "%";
      const rows = (
        await db.query(
          tireSelect +
            ` where ($1::text is null or t.status=$1) and ($2='%%' or t.fire_number ilike $2 or v.plate ilike $2 or m.name ilike $2 or b.name ilike $2)
 order by t.fire_number limit 200`,
          [q.status ?? null, like],
        )
      ).rows.map(withCpk);
      return { rows };
    });
  }

  @Post("tires") async addTire(@Req() req: Request, @Body() raw: unknown) {
    const v = f.tireCreate.parse(raw);
    return fleet(req, "fleet_admin", (db, a) =>
      once(db, a, v.mutationId, "frota.pneu", v, () => registerTire(db, a, v)),
    );
  }

  @Get("tires/:id") async tire(@Req() req: Request, @Param("id") id: string) {
    uuid.parse(id);
    return fleet(req, "fleet_view", async (db) => {
      const tire = (await db.query(tireSelect + " where t.id=$1", [id])).rows[0];
      requireThat(tire, 404, "Pneu não encontrado.");
      const lives = (
        await db.query(
          "select l.life,l.cost_cents,l.km,l.tread,r.name retreader,l.started_at,l.ended_at from tire_lives l left join retreaders r on r.id=l.retreader where l.tire=$1 order by l.life",
          [id],
        )
      ).rows;
      const current = tire.km - lives.reduce((s: number, l: any) => s + l.km, 0);
      const result = tireCpk(
        lives.map((l: any, i: number) => ({
          life: l.life,
          costCents: l.cost_cents,
          km: l.km + (i === lives.length - 1 ? current : 0),
        })),
      );
      return {
        tire: withCpk(tire),
        lives: result.byLife,
        movements: (
          await db.query(
            "select m.id,m.type,m.life,m.from_position,m.to_position,m.odometer_km,m.km_run,m.cost_cents,m.reason,m.at,u.name actor,vh.plate from tire_movements m join accounts u on u.id=m.actor left join vehicles vh on vh.id=m.vehicle where m.tire=$1 order by m.at desc limit 100",
            [id],
          )
        ).rows,
        inspections: (
          await db.query(
            "select i.id,i.life,i.position,i.groove_ext,i.groove_center,i.groove_int,i.pressure_psi,i.odometer_km,i.at,u.name actor from tire_inspections i join accounts u on u.id=i.actor where i.tire=$1 order by i.at desc limit 20",
            [id],
          )
        ).rows,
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
