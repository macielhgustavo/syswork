import {
  Controller,
  Post,
  Get,
  Req,
  Body,
  Res,
  Param,
  Query,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { pool, transaction, setScope, type Db } from "../../../packages/db";
import {
  control,
  staffLogin,
  demoRequest,
  setup,
  recovery,
} from "../../../packages/contracts/platform";
import { catalogEntry, catalogKinds } from "../../../packages/contracts/frota";
import { createVehicle, registerTire } from "./frota";
import {
  digest,
  hashPassword,
  verifyPassword,
  rate,
  requireThat,
  scoped,
  audit,
  once,
  permit,
  sessionHash,
  type Actor,
} from "./security";

const secret = () => randomBytes(32).toString("hex");
const cookie = "sw_control";
const key = (req: Request) =>
  digest(
    req.headers.cookie?.match(
      /(?:^|;\s*)sw_control=([a-f0-9]{64})(?:;|$)/,
    )?.[1] || "",
  );
const settings = () => ({
  httpOnly: true,
  secure:
    process.env.VERCEL === "1" ||
    process.env.APP_ORIGIN?.startsWith("https://"),
  sameSite: "strict" as const,
  path: "/api/v1/platform",
});
async function internal<T>(
  req: Request,
  fn: (db: Db, owner: string) => Promise<T>,
) {
  return transaction(async (db) => {
    const token = key(req);
    const owner = (
      await db.query(
        "select s.owner_id from platform_sessions s join platform_users u on u.id=s.owner_id where s.digest=$1 and s.expires_at>now() and u.active",
        [token],
      )
    ).rows[0];
    requireThat(owner, 401, "Autenticação interna necessária.");
    await db.query("select set_config('app.platform',$1,true)", [token]);
    return fn(db, owner.owner_id);
  });
}
async function publish(
  db: Db,
  category: (typeof catalogKinds)[number],
  name: string,
  brand?: string,
  id?: string,
) {
  const input = catalogEntry[category].parse(
    category === "models" ? { name, brand } : { name },
  );
  if ("brand" in input)
    return (
      await db.query(
        "insert into tire_models(id,name,brand) values(coalesce($1,gen_random_uuid()),$2,$3) returning id",
        [id, input.name, input.brand],
      )
    ).rows[0];
  const table = {
    brands: "tire_brands",
    sizes: "tire_sizes",
    retreaders: "retreaders",
    models: "tire_models",
  }[category];
  return (
    await db.query(
      "insert into " +
        table +
        "(id,name) values(coalesce($1,gen_random_uuid()),$2) returning id",
      [id, input.name],
    )
  ).rows[0];
}
async function execute(db: Db, c: z.infer<typeof control>) {
  if (c.kind === "plan") {
    await db.query("select pg_advisory_xact_lock(hashtextextended($1,52))", [
      c.name,
    ]);
    return (
      await db.query(
        "insert into platform_plans(name,version,capacity,monthly_cents,trial_days,intelligence) select $1,coalesce(max(version),0)+1,$2,$3,$4,$5 from platform_plans where name=$1 returning id,version",
        [c.name, c.capacity, c.monthly, c.days, c.intelligence],
      )
    ).rows[0];
  }
  if (c.kind === "publish") return publish(db, c.category, c.name, c.brand);
  if (c.kind === "moderate") {
    const r = (
      await db.query(
        "update catalog_requests set state=$2 where id=$1 and state='pendente' returning *",
        [c.id, c.approve ? "aprovado" : "recusado"],
      )
    ).rows[0];
    requireThat(r, 409, "Sugestão já decidida ou indisponível.");
    if (c.approve) await publish(db, r.kind, r.name, r.brand, r.id);
    return { id: r.id };
  }
  const tenant =
    c.kind === "create"
      ? (
          await db.query(
            "insert into organizations(name,slug,segment) values($1,$2,'transportadora') returning id",
            [c.name, c.slug],
          )
        ).rows[0].id
      : c.tenant;
  const org = (
    await db.query(
      "select * from organizations where id=$1 and segment='transportadora' for update",
      [tenant],
    )
  ).rows[0];
  requireThat(org, 404, "Transportadora indisponível.");
  await db.query(
    "select pg_advisory_xact_lock(hashtextextended($1::uuid::text,51))",
    [tenant],
  );
  if (c.kind === "create") {
    const sub = await db.query(
      "insert into subscriptions(tenant,plan,status,trial_end) select $1,id,case when trial_days>0 then 'avaliacao' else 'ativa' end,case when trial_days>0 then now()+trial_days*interval '1 day' end from platform_plans where id=$2",
      [tenant, c.plan],
    );
    requireThat(sub.rowCount, 422, "Selecione um plano válido.");
  }
  if (c.kind === "contract") {
    if (c.revision === 0) {
      requireThat(
        org.active && c.status === "ativa",
        409,
        "A primeira associação exige contrato ativo.",
      );
      await db.query(
        "insert into subscriptions(tenant,plan,status,revision) values($1,$2,'ativa',0)",
        [tenant, c.plan],
      );
    }
    const prev = (
      await db.query(
        "select plan,status,revision,trial_end>now() valid from subscriptions where tenant=$1",
        [tenant],
      )
    ).rows[0];
    requireThat(
      prev && prev.revision === c.revision && prev.status !== "encerrada",
      409,
      "Contrato encerrado ou alterado. Atualize a consulta.",
    );
    requireThat(
      c.status !== "avaliacao" || (prev.status === "avaliacao" && prev.valid),
      409,
      "Não é possível renovar a avaliação.",
    );
    requireThat(
      (
        await db.query(
          "select from platform_plans where id=$1 and capacity>=coalesce((select total from fleet_usage where id=$2),0)",
          [c.plan, tenant],
        )
      ).rowCount,
      409,
      "Faixa inferior à frota ativa ou inexistente.",
    );
    await db.query(
      "update subscriptions set status=$2,plan=$3,revision=revision+1 where tenant=$1",
      [tenant, c.status, c.plan],
    );
    const active = ["ativa", "avaliacao"].includes(c.status);
    await db.query("update organizations set active=$2 where id=$1", [
      tenant,
      active,
    ]);
    if (!active)
      await db.query(
        "delete from sessions using memberships m where member=m.id and m.tenant=$1",
        [tenant],
      );
    return { tenant, previous: c.revision === 0 ? null : prev };
  }
  if (c.kind === "diagnosis") {
    await db.query(
      "select pg_advisory_xact_lock(hashtextextended($1::uuid::text,54))",
      [c.grant],
    );
    const grant = (
      await db.query(
        `select g.branch,g.actor from support_grants g join memberships m using(tenant,branch,actor) join branches b on b.id=g.branch join accounts u on u.id=m.actor where g.id=$1 and g.tenant=$2 and g.revoked_at is null and g.expires_at>clock_timestamp() and m.active and u.active and m.role='admin' and b.active and eligible(g.tenant)`,
        [c.grant, tenant],
      )
    ).rows[0];
    requireThat(
      org.active && grant,
      403,
      "Autorização ausente, revogada ou vencida.",
    );
    await setScope(db, { tenant, branch: grant.branch });
    await db.query("select set_config('app.actor',$1,true)", [grant.actor]);
    const counts = (
      await db.query(
        "select (select count(*) from fleet_conflicts where resolved_at is null) conflicts,(select count(*) from bi_jobs where failures>0) failures",
      )
    ).rows[0];
    await db.query(
      "insert into audit(action,resource,correlation,detail) values('suporte.consulta',$1,$2,$3)",
      [c.grant, c.mutationId, { reason: c.reason }],
    );
    return { tenant, counts };
  }
  requireThat(
    (
      await db.query(
        "select 1 from subscriptions where tenant=$1 and status<>'encerrada'",
        [tenant],
      )
    ).rowCount,
    409,
    "Sem contrato gerenciado.",
  );
  const branch =
    c.kind === "create" || c.kind === "unit"
      ? (
          await db.query(
            "insert into branches(tenant,name) values($1,$2) returning id",
            [tenant, c.kind === "create" ? c.unit : c.name],
          )
        ).rows[0].id
      : c.branch;
  const unit = (
    await db.query(
      "select active from branches where tenant=$1 and id=$2 for update",
      [tenant, branch],
    )
  ).rows[0];
  requireThat(unit, 404, "Filial incompatível.");
  await setScope(db, { tenant, branch });
  if (c.kind === "unitState") {
    requireThat(
      c.active ||
        (
          await db.query(
            "select from branches where tenant=$1 and id<>$2 and active",
            [tenant, branch],
          )
        ).rowCount,
      409,
      "Mantenha uma filial ativa.",
    );
    await db.query("update branches set active=$2 where id=$1", [
      branch,
      c.active,
    ]);
    if (!c.active)
      await db.query(
        "delete from sessions using memberships m where member=m.id and m.branch=$1",
        [branch],
      );
    return { tenant, branch };
  }
  if (c.kind === "cancel") {
    const r = await db.query(
      "update invitations set expires_at=now() where id=$1 and role='admin' and redeemed_at is null and expires_at>now() and exists(select from platform_events e where e.result->>'id'=invitations.id::text)",
      [c.id],
    );
    requireThat(r.rowCount, 409, "Convite indisponível.");
    return { tenant, branch };
  }
  requireThat(
    org.active && unit.active,
    409,
    "Organização ou filial suspensa.",
  );
  if (c.kind === "unit")
    requireThat(
      (
        await db.query(
          "select from memberships m join accounts u on u.id=m.actor where m.tenant=$1 and u.email=$2 and m.active and u.active and m.role='admin'",
          [tenant, c.email],
        )
      ).rowCount,
      403,
      "Indique um administrador ativo do próprio cliente.",
    );
  if (c.kind === "invite") {
    requireThat(
      !(await db.query("select from memberships where branch=$1", [branch]))
        .rowCount &&
        (
          await db.query(
            "select from invitations where email=$1 and role='admin'",
            [c.email],
          )
        ).rowCount,
      403,
      "Reenvio permitido apenas ao responsável original antes do aceite.",
    );
    await db.query(
      "update invitations set expires_at=now() where role='admin' and redeemed_at is null and expires_at>now()",
    );
  }
  const token = secret();
  const row = (
    await db.query(
      "insert into invitations(email,role,token_hash,expires_at) values($1,'admin',$2,now()+interval '24 hours') returning id",
      [c.email, digest(token)],
    )
  ).rows[0];
  return { tenant, branch, id: row.id, token };
}
const dummy = hashPassword(secret());
@Controller("platform")
export class Platform {
  @Post("demonstrations")
  async requestDemo(@Req() req: Request, @Body() raw: unknown) {
    await rate("demo/ip/" + req.ip, 12);
    const v = demoRequest.parse(raw);
    await rate("demo/email/" + v.email, 5);
    const fingerprint = digest(JSON.stringify([new Date().toISOString().slice(0,10),
      v.email, v.company.toLowerCase(), v.subject]));
    await pool.query(
      `insert into demo_requests(fingerprint,contact,company,email,fleet,subject,consent_version)
       values ($1,$2,$3,$4,$5,$6,'site-1') on conflict do nothing`,
      [fingerprint,v.contact,v.company,v.email,v.fleet,v.subject],
    );
    return { received: true };
  }

  @Get("demonstrations")
  requests(@Req() req: Request, @Query("page") raw?: string) {
    const page = z.coerce.number().int().min(0).max(10000).parse(raw ?? 0);
    return internal(req,async (db,owner)=>{
      const rows = (await db.query(
        "select id,contact,company,email,fleet,subject,received_at from demo_requests order by received_at desc,id desc limit 21 offset $1",
        [page*20],
      )).rows;
      await db.query(
        "insert into platform_events(id,owner_id,kind,detail,fingerprint,result) values(gen_random_uuid(),$1,'demoRead',$2,$3,'{}')",
        [owner,{page},digest(secret())],
      );
      return {rows:rows.slice(0,20), more:rows.length>20};
    });
  }

  @Post("login") async login(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() raw: unknown,
  ) {
    const v = staffLogin.parse(raw);
    await rate("staff/ip/" + req.ip, 25);
    await rate("staff/" + v.email, 10);
    const u = (
      await pool.query(
        "select id,password from platform_users where email=$1 and active",
        [v.email],
      )
    ).rows[0];
    requireThat(
      (await verifyPassword(v.password, u?.password ?? (await dummy))) && u,
      401,
      "Credenciais inválidas.",
    );
    const rawToken = secret();
    await transaction(async (db) => {
      const code = await db.query(
        "update platform_codes set used_at=clock_timestamp() where owner_id=$1 and digest=$2 and used_at is null",
        [u.id, digest(v.code)],
      );
      requireThat(code.rowCount, 401, "Credenciais inválidas.");
      await db.query(
        "delete from platform_sessions where owner_id=$1 and (digest=$2 or expires_at<=now())",
        [u.id, key(req)],
      );
      await db.query(
        "insert into platform_sessions(owner_id,digest,expires_at) values($1,$2,now()+interval '30 minutes')",
        [u.id, digest(rawToken)],
      );
    });
    res.cookie(cookie, rawToken, { ...settings(), maxAge: 1800000 });
    return { ok: true };
  }
  @Post("logout") async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await pool.query("delete from platform_sessions where digest=$1", [
      key(req),
    ]);
    res.clearCookie(cookie, settings());
    return { ok: true };
  }
  @Get() board(@Req() req: Request, @Query("page") raw?: string) {
    const page = z.coerce
      .number()
      .int()
      .min(0)
      .max(10000)
      .parse(raw ?? 0);
    return internal(req, async (db) => ({
      plans: (
        await db.query(
          "select * from platform_plans order by name,version desc",
        )
      ).rows,
      clients: (
        await db.query(
          `select o.id,o.name,o.slug,o.active,s.plan,s.status,s.trial_end,s.revision,coalesce(f.total,0) used,eligible(o.id) eligible from organizations o left join subscriptions s on s.tenant=o.id left join fleet_usage f on f.id=o.id where o.segment='transportadora' order by o.name,o.id`,
        )
      ).rows,
      units: (
        await db.query(
          "select b.id,b.tenant,b.active,b.name from branches b join organizations o on o.id=b.tenant where o.segment='transportadora' order by b.name",
        )
      ).rows,
      brands: (await db.query("select id,name from tire_brands order by name"))
        .rows,
      models: (
        await db.query(
          "select m.id,b.name||' · '||m.name name from tire_models m join tire_brands b on b.id=m.brand order by b.name,m.name",
        )
      ).rows,
      queue: (
        await db.query(
          "select r.id,r.name,r.kind,coalesce(b.name,p.name) brand from catalog_requests r left join tire_brands b on b.id=r.brand left join catalog_requests p on p.id=r.brand where r.state='pendente' order by r.at",
        )
      ).rows,
      grants: (
        await db.query(
          "select id,tenant,branch,reason,expires_at from support_grants where revoked_at is null and expires_at>now()",
        )
      ).rows,
      events: (
        await db.query(
          "select e.id,e.at,e.kind,e.detail,e.result,u.email,o.name from platform_events e join platform_users u on u.id=e.owner_id left join organizations o on o.id=e.tenant order by at desc,e.id desc limit 25 offset $1",
          [page * 25],
        )
      ).rows,
    }));
  }
  @Get("invitations/:tenant/:branch") invites(
    @Req() req: Request,
    @Param("tenant") t: string,
    @Param("branch") b: string,
  ) {
    return internal(req, async (db) => {
      await setScope(db, {
        tenant: z.uuid().parse(t),
        branch: z.uuid().parse(b),
      });
      return (
        await db.query(
          "select id,email,expires_at,redeemed_at from invitations where role='admin' and exists(select from platform_events e where e.result->>'id'=invitations.id::text) order by expires_at desc",
        )
      ).rows;
    });
  }
  @Post() act(@Req() req: Request, @Body() raw: unknown) {
    const c = control.parse(raw);
    return internal(req, async (db, owner) => {
      await db.query("select pg_advisory_xact_lock(hashtextextended($1,53))", [
        c.mutationId,
      ]);
      const fingerprint = digest(JSON.stringify(c));
      const old = (
        await db.query(
          "select owner_id,fingerprint,result from platform_events where id=$1",
          [c.mutationId],
        )
      ).rows[0];
      if (old) {
        requireThat(
          old.owner_id === owner &&
            old.fingerprint === fingerprint &&
            c.kind !== "diagnosis",
          409,
          "Operação já registrada.",
        );
        return old.result;
      }
      const result = await execute(db, c);
      const safe = { ...result };
      delete safe.token;
      delete safe.counts;
      await db.query(
        "insert into platform_events(id,owner_id,tenant,kind,detail,fingerprint,result) values($1,$2,$3,$4,$5,$6,$7)",
        [
          c.mutationId,
          owner,
          result.tenant ?? null,
          c.kind,
          c,
          fingerprint,
          safe,
        ],
      );
      return result;
    });
  }
}

function administrator(a: Actor) {
  permit(a, "team");
  requireThat(a.segment === "transportadora", 403, "Apenas transportadoras.");
}
@Controller("activation")
export class Activation {
  @Get("devices") devices(@Req() req: Request) {
    return scoped(
      req,
      async (db, a) =>
        (
          await db.query(
            "select s.id,s.device,s.issued,s.expires_at,s.token=$2 as current from sessions s join memberships m on m.id=s.member where m.actor=$1 and s.expires_at>now() order by s.issued desc",
            [a.actor, sessionHash(req)],
          )
        ).rows,
    );
  }
  @Get() status(@Req() req: Request) {
    return scoped(req, async (db, a) => {
      administrator(a);
      return {
        contract: (
          await db.query(
            "select s.status,s.trial_end,p.name,p.capacity,p.intelligence,coalesce(f.total,0) used from subscriptions s join platform_plans p on p.id=s.plan left join fleet_usage f on f.id=s.tenant where s.tenant=$1",
            [a.tenant],
          )
        ).rows[0],
        grants: (
          await db.query(
            "select id,reason,expires_at from support_grants where revoked_at is null and expires_at>now()",
          )
        ).rows,
        overview: (
          await db.query(
            "select (select count(*) from vehicles where active and ownership='propria') vehicles,(select count(*) from tires) tires,(select count(*) from memberships where branch=$1 and active) people,coalesce((select tire_warn_groove from policies),50) depth",
            [a.branch],
          )
        ).rows[0],
      };
    });
  }
  @Post() apply(@Req() req: Request, @Body() raw: unknown) {
    const c = setup.parse(raw);
    return scoped(req, async (db, a) => {
      administrator(a);
      return once(db, a, c.mutationId, "activation." + c.kind, c, async () => {
        if (c.kind === "support") {
          const r = await db.query(
            "insert into support_grants(tenant,branch,actor,reason,expires_at) values($1,$2,$3,$4,now()+make_interval(mins=>$5)) returning id",
            [a.tenant, a.branch, a.actor, c.reason, c.minutes],
          );
          await audit(db, a, "suporte.autorizado", r.rows[0].id, c);
        } else if (c.kind === "stop") {
          await db.query(
            "select pg_advisory_xact_lock(hashtextextended($1::uuid::text,54))",
            [c.id],
          );
          requireThat(
            (
              await db.query(
                "update support_grants set revoked_at=now() where id=$1 and revoked_at is null",
                [c.id],
              )
            ).rowCount,
            404,
            "Autorização indisponível.",
          );
          await audit(db, a, "suporte.revogado", c.id);
        } else if (c.kind === "threshold") {
          await db.query(
            "insert into policies(tire_warn_groove,timezone) values($1,$2) on conflict(tenant,branch) do update set tire_warn_groove=excluded.tire_warn_groove",
            [c.depth, a.timezone],
          );
          await audit(db, a, "filial.sulco", a.branch, { depth: c.depth });
        } else {
          if (c.kind === "vehicles")
            for (const row of c.rows) await createVehicle(db, a, row);
          else for (const row of c.rows) await registerTire(db, a, row);
          await audit(db, a, "importacao." + c.kind, a.branch, {
            count: c.rows.length,
          });
        }
        return { ok: true };
      });
    });
  }
  @Post("revoke") revoke(@Req() req: Request, @Body() raw: unknown) {
    const { id } = z.strictObject({ id: z.uuid() }).parse(raw);
    return scoped(req, async (db, a) => {
      const r = await db.query(
        "delete from sessions s using memberships m where s.member=m.id and m.actor=$1 and s.id=$2 and s.token<>$3",
        [a.actor, id, sessionHash(req)],
      );
      requireThat(r.rowCount, 404, "Sessão indisponível.");
      await audit(db, a, "sessao.revogada", id);
      return { ok: true };
    });
  }
  @Post("key") async backup(@Req() req: Request, @Body() raw: unknown) {
    const { password } = z
      .strictObject({ password: z.string().min(1).max(100) })
      .parse(raw);
    await rate("backup/" + req.ip, 10);
    return scoped(req, async (db, a) => {
      const user = (
        await db.query("select password from accounts where id=$1 and active for share", [
          a.actor,
        ])
      ).rows[0];
      requireThat(
        user && await verifyPassword(password, user.password),
        403,
        "Confirme sua senha.",
      );
      const token = secret();
      await db.query(
        "insert into recovery_keys(actor,digest,expires_at) values($1,$2,now()+interval '90 days') on conflict(actor) do update set digest=excluded.digest,expires_at=excluded.expires_at",
        [a.actor, digest(token)],
      );
      await audit(db, a, "conta.chave", a.actor);
      return { token };
    });
  }
  @Post("recover") async reset(@Req() req: Request, @Body() raw: unknown) {
    const c = recovery.parse(raw);
    await rate("recover/" + req.ip, 10);
    return transaction(async (db) => {
      // Mesmo sentido de bloqueio da emissão: conta antes de chave. A
      // segunda utilização volta a conferir o digest depois de obter o lock.
      const hash = digest(c.token);
      const invalid = "Chave inválida ou expirada.";
      const r = (await db.query(
        `select u.id actor from accounts u join recovery_keys k on k.actor=u.id
         where u.active and k.digest=$1 and k.expires_at>clock_timestamp()
         for update of u`, [hash],
      )).rows[0];
      requireThat(r, 403, invalid);
      const m = (await db.query(
        `select m.tenant,m.branch from memberships m
         join organizations o on o.id=m.tenant
         join branches b on b.id=m.branch and b.tenant=m.tenant
         where m.actor=$1 and m.active and b.active and o.active and eligible(o.id)
         order by m.id limit 1 for share of m,b,o`, [r.actor],
      )).rows[0];
      requireThat(m, 403, invalid);
      const consumed = await db.query(
        "delete from recovery_keys where actor=$1 and digest=$2 and expires_at>clock_timestamp()",
        [r.actor, hash],
      );
      requireThat(consumed.rowCount === 1, 403, invalid);
      await db.query("update accounts set password=$1 where id=$2", [
        await hashPassword(c.password), r.actor,
      ]);
      await db.query(
        "delete from sessions using memberships m where member=m.id and m.actor=$1",
        [r.actor],
      );
      await setScope(db, m);
      await db.query(
        "insert into audit(actor,action,correlation) values($1,'conta.recuperada',gen_random_uuid())",
        [r.actor],
      );
      return { ok: true };
    });
  }
}
