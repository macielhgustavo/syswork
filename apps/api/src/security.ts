import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { compare, hash } from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import {
  pool,
  setScope,
  transaction,
  type Db,
  type Scope,
} from "../../../packages/db";
import { criticalMfaRequired } from "./mfa-policy";
import { can, type Action, type Segment } from "../../../packages/domain";
export class Fault extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public detail?: unknown,
  ) {
    super(message);
  }
}
export function requireThat(
  condition: unknown,
  status: number,
  message: string,
  code = "REGRA",
): asserts condition {
  if (!condition) throw new Fault(status, code, message);
}
export const digest = (text: string | Buffer) =>
  createHash("sha256").update(text).digest("hex");
export const hashPassword = (password: string) => hash(digest(password), 12);
export const verifyPassword = (password: string, encoded: string) =>
  compare(digest(password), encoded);
export const prisma = new PrismaClient({
  adapter: new PrismaPg(pool, {
    schema: process.env.SYSWORK_DB_SCHEMA || "public",
  }),
});
export type Actor = Scope & {
  member: string;
  name: string;
  org: string;
  unit: string;
  timezone: string;
  segment: Segment;
  expires_at: Date;
  correlation: string;
};
export const nativeToken = (req: Request) =>
  /^Bearer ([a-f0-9]{64})$/.exec(req.get("authorization") || "")?.[1];
export const sessionHash = (req: Request) =>
  req.get("authorization") || req.get("x-syswork-native") === "1"
    ? digest("native:" + (nativeToken(req) || "invalid"))
    :
  digest(
    (req.headers.cookie || "").match(
      /(?:^|;\s*)sw_session=([a-f0-9]{64})(?:;|$)/,
    )?.[1] || "",
  );
const cookieOptions = () => ({
  httpOnly: true,
  secure:
    process.env.VERCEL === "1" ||
    process.env.APP_ORIGIN?.startsWith("https://"),
  sameSite: "strict" as const,
  path: "/",
});
export function clearCookie(res: Response) {
  res.clearCookie("sw_session", cookieOptions());
}
export async function issueSession(
  db: Db, member: string, res: Response, native = false, previous?: string, mfaVerified = false,
) {
  const raw = randomBytes(32).toString("hex");
  const token = digest(native ? "native:" + raw : raw);
  // Uma troca invalida o segredo anterior sem recriar o dispositivo. Assim
  // uma revogação concorrente ainda encontra o mesmo ID após a rotação.
  const result = previous
    ? await db.query(
        `update sessions set token=$1, member=$2, expires_at=case when $3
          then least(now()+interval '5 hours', issued+interval '8 hours')
          else least(expires_at, issued+interval '8 hours') end
         where token=$4 and expires_at>clock_timestamp()
           and issued+interval '8 hours'>clock_timestamp()
         returning expires_at`,
        [token,member,native,previous])
    : await db.query(
        `insert into sessions(token,member,expires_at,device,mfa_verified_at)
         values($1,$2,now()+case when $3 then interval '5 hours' else interval '8 hours' end,$4,case when $5 then now() end)
         returning expires_at`,
        [token,member,native,((native?"App · ":"")+(res.req.get("user-agent")||"Não identificado")).slice(0,140),mfaVerified]);
  requireThat(result.rowCount,401,"Entre novamente.");
  if(native){
    res.setHeader("Cache-Control","no-store");
    return {ok:true,accessToken:raw};
  }
  res.cookie("sw_session",raw,{...cookieOptions(),expires:result.rows[0].expires_at});
  return {ok:true};
}
export async function scoped<T>(
  req: Request,
  fn: (db: Db, a: Actor) => Promise<T>,
) {
  return transaction(async (db) => {
    const a = (
      await db.query<Actor>(
        `select m.id member,m.tenant,m.branch,m.actor,m.role,u.name,o.name org,b.name unit,o.timezone,o.segment,least(s.expires_at,(select trial_end from subscriptions where tenant=o.id and status='avaliacao')) expires_at
 from sessions s join memberships m on m.id=s.member join accounts u on u.id=m.actor join branches b on b.id=m.branch and b.tenant=m.tenant join organizations o on o.id=m.tenant
 where token=$1 and s.expires_at>now() and web_mfa_session_valid(s.token) and (not $2::boolean or s.mfa_verified_at is not null or not web_mfa_actor_critical(m.actor)) and m.active and u.active and b.active and o.active and eligible(o.id) for share of m,o,b`,
        [sessionHash(req),criticalMfaRequired()],
      )
    ).rows[0];
    requireThat(a, 401, "Entre novamente para continuar.", "SESSAO");
    if (req.get("x-syswork-member"))
      requireThat(
        req.get("x-syswork-member") === a.member,
        403,
        "A sessão pertence a outra unidade.",
        "CONTEXTO",
      );
    a.correlation = String(req.res?.getHeader("x-request-id") || randomUUID());
    await setScope(db, a);
    await db.query("select set_config('app.actor',$1,true)", [a.actor]);
    const local = (await db.query("select timezone from policies")).rows[0];
    if (local) a.timezone = local.timezone;
    return fn(db, a);
  });
}
export function permit(a: Actor, action: Action) {
  requireThat(
    can(a.role, action),
    403,
    "Seu perfil não permite esta ação.",
    "PERMISSAO",
  );
}
export async function audit(
  db: Db,
  a: Actor,
  action: string,
  resource: string | null,
  detail: object = {},
) {
  await db.query(
    "insert into audit(actor,action,resource,detail,correlation) values($1,$2,$3,$4,$5)",
    [a.actor, action, resource, detail, a.correlation],
  );
}
export async function rate(key: string, limit: number) {
  const { rows } = await pool.query(
    `insert into login_limits(key,started_at,hits) values($1,now(),1)
 on conflict(key) do update set hits=case when login_limits.started_at<now()-interval '10 minutes' then 1 else login_limits.hits+1 end,
 started_at=case when login_limits.started_at<now()-interval '10 minutes' then now() else login_limits.started_at end returning hits`,
    [digest(key)],
  );
  requireThat(
    rows[0].hits <= limit,
    429,
    "Muitas tentativas. Tente novamente em dez minutos.",
    "LIMITE",
  );
}
export async function once<T>(
  db: Db,
  a: Actor,
  mutationId: string,
  operation: string,
  payload: unknown,
  fn: () => Promise<T>,
) {
  const key = [a.member, mutationId].join("/");
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
  const hash = digest(JSON.stringify([operation, payload]));
  const receipt = (
    await db.query(
      "select digest,result from receipts where actor=$1 and id=$2",
      [a.actor, mutationId],
    )
  ).rows[0];
  if (receipt) {
    requireThat(
      receipt.digest === hash,
      409,
      "Este identificador já foi usado para outra alteração.",
      "CONFLITO",
    );
    return receipt.result as T;
  }
  const result = await fn();
  await db.query(
    "insert into receipts(actor,id,digest,result) values($1,$2,$3,$4)",
    [a.actor, mutationId, hash, result],
  );
  return result;
}
