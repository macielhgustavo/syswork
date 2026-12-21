import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import type {
  adjustment,
  adjustmentSubmit,
  adjustmentReview,
} from "../../../packages/contracts/frota";
import type { Db } from "../../../packages/db";
import { cpk, MAX_KM } from "../../../packages/domain/frota";
import { audit, once, requireThat, type Actor } from "./security";

type Proposal = z.infer<typeof adjustment>;
const enabled = () => process.env.APP_MODE === "demo";
const month = `date_trunc('month',now() at time zone $1) at time zone $1`;
const period = `to_char(now() at time zone $1,'YYYY-MM')`;
const candidates = `
 select d.id target,'custo' kind,t.fire_number label,m.cost_cents original,m.at stamp,false historical,
   origin.period origin,${period} period
 from tire_cost_current d join tire_movements m on m.id=d.movement
 join tire_cost_decisions origin on origin.id=d.id
 join tires t on t.id=m.tire join tire_lives l on l.tire=m.tire and l.life=m.life
 where d.decision='aprovado' and d.adjusted is null and origin.period<=${period}
 and l.ended_at is null and t.life=m.life and m.submitted_at is not null
 union all
 select o.id,'km',v.plate,o.km,coalesce(o.observed_at,o.at),later.found,${period},${period}
 from odometer_readings o join vehicles v on v.id=o.vehicle
 cross join lateral (select exists(select from odometer_readings x
   where x.vehicle=o.vehicle and x.at>o.at) found) later
 where o.source='manual' and o.at>=${month} and coalesce(o.observed_at,o.at)>=${month}
 and to_char(coalesce(o.observed_at,o.at) at time zone $1,'YYYY-MM')=${period}
 and v.active and v.ownership='propria' and (later.found or v.odometer_km=o.km)
 and not exists(select from tire_movements m join tire_lives l on l.tire=m.tire and l.life=m.life
   where m.vehicle=o.vehicle and m.at>=o.at and l.ended_at is not null)
 and not exists(select from odometer_readings x where x.vehicle=o.vehicle and x.id<>o.id
   and (x.at=o.at or coalesce(x.observed_at,x.at)=coalesce(o.observed_at,o.at)
        or (x.at>o.at)<>(coalesce(x.observed_at,x.at)>coalesce(o.observed_at,o.at))))
 and not exists(select from fleet_adjusted x where x.reading=o.id)`;

export async function adjustments(db: Db, a: Actor) {
  if (!enabled()) return { enabled: false };
  const options = (
    await db.query(`${candidates} order by kind,label,stamp desc`, [a.timezone])
  ).rows;
  const rows = (
    await db.query(
      `select p.id,p.original,p.proposed,p.reason,p.impact,p.at,
    u.name author,r.accepted,r.reason review,w.name reviewer,r.at reviewed_at,
    exists(select from tire_cost_reversals x where x.decision=p.decision) reversed,
    p.actor<>$1 and (case when p.reading is null then 'financeiro' else 'gestor_frota' end)=$2 can_review
    from fleet_adjustments p join accounts u on u.id=p.actor
    left join fleet_adjustment_reviews r on r.adjustment=p.id left join accounts w on w.id=r.actor
    order by r.id is null desc,p.at desc`,
      [a.actor, a.role],
    )
  ).rows;
  const periods = (
    await db.query(
      `
    with ledger as (
      select period,kind,cents from fleet_postings
      union all select ${period},'abertura',0
    ) select period,period=${period} as open,
      coalesce(sum(cents) filter(where kind='aprovacao'),0)::float8 approved,
      coalesce(sum(cents) filter(where kind='compensacao'),0)::float8 adjustments,
      coalesce(sum(cents) filter(where kind='estorno'),0)::float8 reversals,
      sum(cents)::float8 total
    from ledger group by period order by period desc`,
      [a.timezone],
    )
  ).rows;
  return { enabled: true, options, rows, periods };
}

export async function previewAdjustment(db: Db, a: Actor, p: Proposal) {
  requireThat(enabled(), 403, "Correções disponíveis apenas em demonstração.");
  const km = p.kind === "km";
  requireThat(
    km ? p.proposed <= MAX_KM : p.proposed > 0,
    422,
    "Valor fora do limite.",
  );
  // Mesmas travas usadas por setOdometer e pelas decisões/estornos de custo.
  const lock = (
    await db.query(
      km
        ? `select v.id from vehicles v join odometer_readings o on o.vehicle=v.id where o.id=$1 for update of v`
        : `select l.tire id from tire_cost_decisions d join tire_movements m on m.id=d.movement
       join tire_lives l on l.tire=m.tire and l.life=m.life where d.id=$1 for update of l`,
      [p.target],
    )
  ).rows[0];
  requireThat(lock, 404, "Registro indisponível.");
  const item = (
    await db.query(
      `select * from (${candidates}) c where target=$2 and kind=$3`,
      [a.timezone, p.target, p.kind],
    )
  ).rows[0];
  requireThat(
    item,
    409,
    "Período encerrado ou registro já alterado. Confira a origem.",
  );
  requireThat(
    item.original !== p.proposed,
    422,
    "Informe um valor diferente do original.",
  );
  let limits: { minimum: number; maximum: number } | undefined;
  if (km) {
    // Decisões financeiras e ajustes de km leem a mesma base de CPK.
    await db.query(
      `select l.tire from tire_lives l join tires t on t.id=l.tire and t.life=l.life
      where t.vehicle=$1 order by l.tire for update of l`,
      [lock.id],
    );
    const bounds = await db.query<{ minimum: number; maximum: number }>(
      `with origin as (select at,coalesce(observed_at,at) stamp from odometer_readings where id=$2),
      marks as (
        select x.km,x.at<=o.at earlier,x.at>=o.at later from effective_readings x,origin o
          where x.vehicle=$1 and x.id<>$2
        union all select f.km,f.observed<=o.stamp,f.observed>=o.stamp from fuel_logs f,origin o
          where f.vehicle=$1 and f.state not in ('rejeitado','estornado')
        union all select m.odometer_km,m.at<=o.at,m.at>=o.at from tire_movements m,origin o where m.vehicle=$1
      ) select coalesce(max(km) filter(where earlier),0) minimum,
        coalesce(min(km) filter(where later),$3::int) maximum from marks`,
      [lock.id, p.target, MAX_KM],
    );
    limits = bounds.rows[0];
    requireThat(
      p.proposed >= limits.minimum && p.proposed <= limits.maximum,
      409,
      limits.minimum > limits.maximum
        ? "Histórico inconsistente. Confira as marcas do veículo."
        : `Respeite as leituras, movimentações e abastecimentos: ${limits.minimum} a ${limits.maximum} km.`,
    );
  }
  const lives = (
    await db.query(
      `select t.id,t.fire_number,l.life,l.approved,l.km,l.unverified,
      case when t.life=l.life and t.position not in ('E1','E2') then v.odometer_km-t.mounted_km else 0 end running,
      t.mounted_km,t.position from tires t join fleet_life_totals l on l.tire=t.id and t.life=l.life
      left join vehicles v on v.id=t.vehicle where ${km ? "t.vehicle=$1" : "t.id=$1"} order by t.id`,
      [lock.id],
    )
  ).rows;
  // Uma marca intermediária não desloca as extremidades dos segmentos.
  const delta = item.historical ? 0 : p.proposed - item.original;
  const effects = lives.map((l) => {
    requireThat(!l.unverified, 409, "Vida com custo não conciliado.");
    const distance = l.km + l.running;
    const nextKm =
      distance + (km && !["E1", "E2"].includes(l.position) ? delta : 0);
    const nextCost = l.approved + (km ? 0 : delta);
    requireThat(
      (!km || item.historical || p.proposed >= l.mounted_km) &&
        nextKm >= 0 &&
        nextKm <= MAX_KM &&
        nextCost <= 100_000_000 &&
        nextCost >= 0,
      422,
      "Correção incompatível com a montagem ou o limite da vida.",
    );
    return {
      tire: l.id,
      fire: l.fire_number,
      life: l.life,
      distance,
      nextKm,
      cost: l.approved,
      nextCost,
      before: cpk(l.approved, distance),
      after: cpk(nextCost, nextKm),
    };
  });
  requireThat(km || effects.length === 1, 409, "Vida indisponível.");
  const impact = {
    ...item,
    ...(limits && { limits }),
    stamp: item.stamp.toISOString(),
    proposed: p.proposed,
    effects,
  };
  return {
    impact,
    preview: createHash("sha256")
      .update(JSON.stringify([impact, p.reason]))
      .digest("hex"),
  };
}

export function propose(db: Db, a: Actor, p: z.infer<typeof adjustmentSubmit>) {
  requireThat(enabled(), 403, "Somente demonstração.");
  return once(db, a, p.mutationId, "frota.propor", p, async () => {
    const { impact, preview } = await previewAdjustment(db, a, p);
    requireThat(
      preview === p.preview,
      409,
      "Impacto alterado. Simule novamente.",
    );
    const pending = await db.query(
      `select from fleet_adjustments a where target=$1
      and not exists(select from fleet_adjustment_reviews r where r.adjustment=a.id)`,
      [p.target],
    );
    requireThat(!pending.rowCount, 409, "Já existe uma proposta pendente.");
    const reviewer = await db.query(
      `select 1 from memberships m join accounts u on u.id=m.actor
       where m.tenant=$1 and m.branch=$2 and m.active and u.active
         and m.actor<>$3 and m.role=$4 limit 1`,
      [
        a.tenant,
        a.branch,
        a.actor,
        p.kind === "km" ? "gestor_frota" : "financeiro",
      ],
    );
    requireThat(
      reviewer.rowCount,
      409,
      "Não há outra pessoa habilitada para conferir. Peça a outro perfil para propor a correção.",
    );
    const { id } = (
      await db.query(
        `insert into fleet_adjustments(reading,decision,original,proposed,reason,impact)
      values($1,$2,$3,$4,$5,$6) returning id`,
        [
          p.kind === "km" ? p.target : null,
          p.kind === "custo" ? p.target : null,
          impact.original,
          p.proposed,
          p.reason,
          impact,
        ],
      )
    ).rows[0];
    await audit(db, a, "correcao.proposta", id, {
      target: p.target,
      mutationId: p.mutationId,
    });
    return { id };
  });
}

export function review(
  db: Db,
  a: Actor,
  id: string,
  v: z.infer<typeof adjustmentReview>,
) {
  requireThat(enabled(), 403, "Somente demonstração.");
  return once(db, a, v.mutationId, "frota.conferir", [id, v], async () => {
    await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
      "review/" + id,
    ]);
    const p = (
      await db.query(`select * from fleet_adjustments where id=$1`, [id])
    ).rows[0];
    requireThat(p, 404, "Proposta indisponível.");
    requireThat(
      p.actor !== a.actor &&
        a.role === (p.reading ? "gestor_frota" : "financeiro"),
      403,
      "Exige outro responsável autorizado.",
    );
    requireThat(
      !(
        await db.query(
          "select from fleet_adjustment_reviews where adjustment=$1",
          [id],
        )
      ).rowCount,
      409,
      "Proposta já decidida.",
    );
    if (v.accepted) {
      const { impact } = await previewAdjustment(db, a, {
        target: p.target,
        kind: p.reading ? "km" : "custo",
        proposed: p.proposed,
        reason: p.reason,
      });
      requireThat(
        isDeepStrictEqual(impact, p.impact),
        409,
        "Impacto alterado. Recuse a proposta e simule novamente.",
      );
      if (p.reading && !impact.historical)
        await db.query(
          `update vehicles set odometer_km=$1 where id=(select vehicle from odometer_readings where id=$2)`,
          [p.proposed, p.reading],
        );
    }
    await db.query(
      "insert into fleet_adjustment_reviews(adjustment,target,accepted,reason) values($1,$2,$3,$4)",
      [id, p.target, v.accepted, v.reason],
    );
    await audit(
      db,
      a,
      v.accepted ? "correcao.aprovada" : "correcao.recusada",
      id,
      { target: p.target, mutationId: v.mutationId },
    );
    return { id };
  });
}
