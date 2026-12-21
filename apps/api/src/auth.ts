import { disposableLogin } from "./local-demo";
import { requireCriticalApproval } from "./critical-controls";
import openapi from "../../../docs/openapi.json";
import { Controller, Get, Post, Body, Req, Res, Param } from "@nestjs/common";
import type { Request, Response } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { acceptedStep, openFactor, sealFactor, newFactor, newRecoveryCodes, mfaConfigured } from "./mfa";
import { z } from "zod";
import * as c from "../../../packages/contracts";
import { pool, setScope, transaction, type Db } from "../../../packages/db";
import { criticalMfaRequired, criticalRoles } from "./mfa-policy";
import { segmentRoles } from "../../../packages/domain";
import {
  audit,
  clearCookie,
  digest,
  hashPassword,
  issueSession,
  nativeToken,
  permit,
  prisma,
  rate,
  requireThat,
  scoped,
  sessionHash,
  verifyPassword,
} from "./security";
export const dummy = hashPassword(randomBytes(32).toString("hex"));
export async function openAccountSession(db:Db,req:Request,res:Response,actor:string,method:"none"|"totp"|"recovery"|"passkey"){
      const member = (
        await db.query(
          "select m.id,m.actor,m.tenant,m.branch from memberships m join organizations o on o.id=m.tenant join branches b on b.id=m.branch and b.tenant=m.tenant where actor=$1 and m.active and o.active and eligible(o.id) and b.active order by m.id limit 1 for share of m,o,b",
          [actor],
        )
      ).rows[0];
      requireThat(member, 403, "Nenhuma unidade disponível.");
      await db.query("select security_session_end($1)", [sessionHash(req)]);
      await setScope(db, member);
      await db.query(
        "insert into audit(actor,action,resource,correlation,detail) values($1,'sessao.aberta',$2,$3,$4)",
        [member.actor, member.id, res.getHeader("x-request-id"),JSON.stringify({factor:method})],
      );
      return issueSession(db,member.id,res,req.get("x-syswork-native")==="1",undefined,method!=="none");
}
@Controller()
export class Auth {
  @Get("openapi.json") spec() {
    return openapi;
  }
  @Get("health") async health() {
    await pool.query("select 1");
    return { status: "ok" };
  }
  @Post("login") async login(
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = c.login.parse(raw);
    await rate("ip/" + req.ip, 90);
    await rate("email/" + input.email, 30);
    const [user] = await prisma.$queryRaw<
      {id:string;password:string;active:boolean}[]
    >`select * from web_login_record(${input.email})`;
    const valid = await verifyPassword(
      input.password,
      user?.password || (await dummy),
    );
    requireThat(
      valid &&
        user?.active &&
        (input.password.length >= 12 ||
          disposableLogin(process.env, req.get("origin"))),
      401,
      "E-mail ou senha inválidos.",
    );
    if (input.factor) await rate("mfa/account/"+user.id, 10);
    return transaction(async (db) => {
      requireThat((await db.query("select 1 from web_login_record($1) where id=$2 and active and password=$3",[input.email,user.id,user.password])).rowCount,401,"Entre novamente.");
      const factor = (await db.query<{version:string;secret_box:string}>(
        "select * from web_mfa_record($1,$2)", [user.id,user.password])).rows[0];
      if(factor){
        requireThat(input.factor,401,"Informe o código do autenticador ou um código de recuperação.","MFA_REQUIRED");
        const isRecovery=input.factor.length===32;
        const step=isRecovery?null:acceptedStep(openFactor(factor.secret_box,user.id,factor.version),input.factor);
        requireThat(isRecovery||step!==null,401,"Código inválido ou expirado.","MFA_INVALID");
        const used=await db.query("select web_mfa_use($1,$2,$3,$4,$5) ok",[
          user.id,user.password,factor.version,step,isRecovery?digest(input.factor):null]);
        requireThat(used.rows[0]?.ok,401,"Código inválido, expirado ou já usado.","MFA_INVALID");
      }
      if (!factor && criticalMfaRequired()) {
        const critical=(await db.query("select web_mfa_actor_critical($1) required",[user.id])).rows[0]?.required;
        requireThat(!critical,403,"Este perfil exige MFA cadastrado. Contate a equipe de segurança.","MFA_ENROLL_REQUIRED");
      }
      return openAccountSession(db,req,res,user.id,factor?(input.factor?.length===32?"recovery":"totp"):"none");
    });
  }
  @Get("identity/mfa") async mfaStatus(@Req() req:Request) {
    return scoped(req,async db=>({
      enabled:(await db.query("select web_mfa_status($1) enabled",[sessionHash(req)])).rows[0].enabled as boolean,
      configured:mfaConfigured(),
    }));
  }
  @Post("identity/mfa/enroll") async mfaEnroll(@Req() req:Request,@Body() raw:unknown) {
    const {password}=z.strictObject({password:z.string().min(1).max(100)}).parse(raw);
    const token=sessionHash(req);
    await rate("mfa/enroll/ip/"+req.ip,20);
    await rate("mfa/enroll/session/"+token,5);
    return scoped(req,async(db,a)=>{
      const user=(await db.query("select password from web_actor_record()")).rows[0];
      requireThat(user&&await verifyPassword(password,user.password),403,"Confirme sua senha.");
      const version=randomUUID(),secret=newFactor(),codes=newRecoveryCodes();
      const result=await db.query("select web_mfa_begin($1,$2,$3,$4,$5) ok",[
        token,user.password,version,sealFactor(secret,a.actor,version),codes.map(digest)]);
      requireThat(result.rows[0]?.ok,409,"Autenticador já ativo ou sessão alterada.");
      await audit(db,a,"mfa.enrollment.iniciada",a.actor);
      return {version,secret,recoveryCodes:codes,expiresInSeconds:600};
    });
  }
  @Post("identity/mfa/confirm") async mfaConfirm(
    @Req() req:Request,@Body() raw:unknown,@Res({passthrough:true}) res:Response,
  ) {
    const {version,code}=z.strictObject({version:c.uuid,code:z.string().regex(/^\d{6}$/)}).parse(raw);
    const token=sessionHash(req);
    await rate("mfa/confirm/ip/"+req.ip,30);
    await rate("mfa/confirm/session/"+token,10);
    const result=await scoped(req,async(db,a)=>{
      const pending=(await db.query<{version:string;secret_box:string}>("select * from web_mfa_pending($1)",[token])).rows[0];
      requireThat(pending?.version===version,409,"Cadastro indisponível ou expirado. Inicie novamente.");
      const step=acceptedStep(openFactor(pending.secret_box,a.actor,version),code);
      requireThat(step!==null,403,"Código inválido ou expirado.","MFA_INVALID");
      const enabled=await db.query("select web_mfa_enable($1,$2,$3) ok",[token,version,step]);
      requireThat(enabled.rows[0]?.ok,409,"Cadastro indisponível ou expirado. Inicie novamente.");
      await audit(db,a,"mfa.ativada",a.actor);
      return {ok:true};
    });
    if(!nativeToken(req))clearCookie(res);
    return result;
  }

  @Get("me") async me(@Req() req: Request) {
    return scoped(req, async (db, a) => ({
      ...a,
      intelligence: (await db.query("select p.intelligence from subscriptions s join platform_plans p on p.id=s.plan where s.tenant=$1",[a.tenant])).rows[0]?.intelligence??true,
      demo: process.env.APP_MODE === "demo",
      // A foto em base64 e o envelope JSON precisam caber em 4,5 MB na Vercel.
      photoLimitMiB: process.env.VERCEL === "1" ? 3 : 4,
      memberships: (
        await db.query(
          "select m.id,o.name org,b.name unit from memberships m join organizations o on o.id=m.tenant join branches b on b.id=m.branch and b.tenant=m.tenant where m.actor=$1 and m.active and o.active and eligible(o.id) and b.active order by o.name,b.name",
          [a.actor],
        )
      ).rows,
    }));
  }
  @Post("logout") async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await pool.query("select security_session_end($1)", [sessionHash(req)]);
    if(!nativeToken(req)) clearCookie(res);
    return { ok: true };
  }
  @Post("switch") async select(
    @Req() req: Request,
    @Body() raw: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { member } = z.strictObject({ member: c.uuid }).parse(raw);
    return scoped(req, async (db, a) => {
      const m = await db.query(
        "select m.id from memberships m join organizations o on o.id=m.tenant join branches b on b.id=m.branch and b.tenant=m.tenant where m.id=$1 and m.actor=$2 and m.active and b.active and o.active and eligible(o.id) for share of m,o,b",
        [member, a.actor],
      );
      requireThat(m.rowCount, 403, "Unidade indisponível.");
      const native = !!nativeToken(req);
      await audit(db, a, native && member===a.member ? "sessao.renovada" : "unidade.trocada", a.member);
      return issueSession(db, member, res, native, sessionHash(req));
    });
  }
  @Post("invitations") async invite(@Req() req: Request, @Body() raw: unknown) {
    const v = c.invite.parse(raw);
    return scoped(req, async (db, a) => {
      permit(a, "team");
      requireThat(
        (segmentRoles[a.segment] as readonly string[]).includes(v.role),
        422,
        "Perfil indisponível para este tipo de empresa.",
      );
      await requireCriticalApproval(req,db,a,"team.invite",a.branch,v);
      const token = randomBytes(32).toString("hex");
      await db.query(
        "insert into invitations(email,role,token_hash,expires_at) values($1,$2,$3,now()+interval '24 hours')",
        [v.email, v.role, digest(token)],
      );
      await audit(db, a, "convite.criado", null, { role: v.role });
      return { token, tenant: a.tenant, branch: a.branch };
    });
  }
  @Post("invitations/accept") async accept(
    @Req() req: Request,
    @Body() raw: unknown,
  ) {
    const v = c.redeem.parse(raw);
    await rate("invite/" + req.ip, 60);
    return transaction(async (db) => {
      await setScope(db, v);
      requireThat((await db.query("select 1 from branches b join organizations o on o.id=b.tenant where b.tenant=$1 and b.id=$2 and o.active and b.active and eligible(o.id) for share of b,o",[v.tenant,v.branch])).rowCount,403,"Convite indisponível.");
      const invite = (
        await db.query(
          "select * from invitations where token_hash=$1 and redeemed_at is null and expires_at>now() for update",
          [digest(v.token)],
        )
      ).rows[0];
      requireThat(invite, 403, "Convite inválido ou expirado.");
      let u = (
        await db.query(
          "select id,password,active from web_login_record($1)",
          [invite.email],
        )
      ).rows[0];
      if (u) {
        requireThat(
          u.active && (await verifyPassword(v.password, u.password)),
          403,
          "Verifique a senha da conta.",
        );
      } else {
        u = (
          await db.query(
            "insert into accounts(email,name,password) values($1,$2,$3) returning id",
            [invite.email, v.name, await hashPassword(v.password)],
          )
        ).rows[0];
      }
      if(criticalMfaRequired() && criticalRoles.has(invite.role)){
        const enrolled=(await db.query("select web_mfa_actor_enrolled($1) enrolled",[u.id])).rows[0]?.enrolled;
        requireThat(enrolled,403,"O perfil exige cadastro prévio de MFA. Contate a equipe de segurança.","MFA_ENROLL_REQUIRED");
      }
      await db.query(
        "insert into memberships(tenant,branch,actor,role) values($1,$2,$3,$4)",
        [v.tenant, v.branch, u.id, invite.role],
      );
      await db.query(
        "insert into audit(actor,action,resource,correlation) values($1,'convite.aceito',$2,$3)",
        [u.id, invite.id, req.res?.getHeader("x-request-id")],
      );
      await db.query("update invitations set redeemed_at=now() where id=$1", [
        invite.id,
      ]);
      return { ok: true };
    });
  }
  @Post("members/:id/revoke") async revoke(
    @Req() req: Request,
    @Param("id") id: string,
  ) {
    c.uuid.parse(id);
    return scoped(req, async (db, a) => {
      permit(a, "team");
      requireThat(
        id !== a.member,
        422,
        "Use outra conta administradora para revogar seu acesso.",
      );
      await requireCriticalApproval(req,db,a,"team.revoke",id.toLowerCase(),{});
      const m = await db.query(
        "update memberships set active=false where tenant=$1 and branch=$2 and id=$3 returning id",
        [a.tenant, a.branch, id],
      );
      requireThat(m.rowCount, 404, "Pessoa não encontrada.");
      requireThat((await db.query("select security_session_revoke_member($1,$2) ok",[sessionHash(req),id])).rows[0]?.ok,409,"Revogação indisponível.");
      await audit(db, a, "acesso.revogado", id);
      return { ok: true };
    });
  }
}
