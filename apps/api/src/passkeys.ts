import { perimeterNetwork } from "./perimeter";
import { Controller, Get, Post, Req, Res, Body } from "@nestjs/common";
import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
  type RegistrationResponseJSON, type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { servicePool, identityTransaction as transaction, type Db } from "../../../packages/db";
import { email, mfaCode, uuid } from "../../../packages/contracts";
import { dummy, openAccountSession } from "./auth";
import { disposableLogin } from "./local-demo";
import { configuredWebAuthn } from "./mfa-policy";
import { acceptedStep, openFactor } from "./mfa";
import { audit,clearCookie,digest,rate,requireThat,identityScoped as scoped,sessionHash,verifyPassword } from "./security";

const credentialID=z.string().regex(/^[A-Za-z0-9_-]{16,1400}$/);
const encoded=(max:number)=>z.string().min(1).max(max).regex(/^[A-Za-z0-9_-]+$/);
const credentialBase=z.object({
  id:credentialID,rawId:credentialID,type:z.literal("public-key"),
  clientExtensionResults:z.record(z.string(),z.unknown()).default({}),
  authenticatorAttachment:z.enum(["platform","cross-platform"]).optional(),
});
const registerResponse=credentialBase.extend({
  response:z.object({clientDataJSON:encoded(4096),attestationObject:encoded(96000),
    transports:z.array(z.string().max(40)).max(12).optional(),
    publicKeyAlgorithm:z.number().optional(),publicKey:encoded(8192).optional(),authenticatorData:encoded(12000).optional()}),
});
const loginResponse=credentialBase.extend({
  response:z.object({clientDataJSON:encoded(4096),authenticatorData:encoded(12000),signature:encoded(8192),userHandle:encoded(256).optional()}),
});
export const passkeyRegistrationStart=z.strictObject({password:z.string().min(1).max(100),factor:mfaCode,label:z.string().trim().min(1).max(80)});
export const passkeyRegistrationFinish=z.strictObject({id:uuid,response:registerResponse});
export const passkeyLoginStart=z.strictObject({email,password:z.string().min(1).max(100)});
export const passkeyLoginFinish=z.strictObject({id:uuid,response:loginResponse});
export const passkeyRevoke=z.strictObject({id:credentialID,password:z.string().min(1).max(100),factor:mfaCode});

const configFor=(req:Request)=>{
  const config=configuredWebAuthn();
  requireThat(config,503,"Chaves de acesso indisponíveis neste ambiente.","PASSKEY_CONFIG");
  requireThat(req.get("origin")===config.origin&&!req.get("authorization")&&req.get("x-syswork-native")!=="1",
    403,"Origem não autorizada para chaves de acesso.","PASSKEY_ORIGIN");
  return config;
};
function checkClientData(value:string,origin:string) {
  // Reject cross-origin/iframe ceremonies even if the signature itself verifies.
  try {
    const d=JSON.parse(Buffer.from(value,"base64url").toString("utf8"));
    if(d.origin!==origin || (d.crossOrigin!==undefined&&d.crossOrigin!==false) ||
      (d.topOrigin!==undefined&&d.topOrigin!==origin))return false;
    return true;
  } catch{return false;}
}
async function verifyCurrentFactor(db:Db,actor:string,password:string,factor:string){
  const user=(await db.query<{password:string}>("select password from web_actor_record()")).rows[0];
  requireThat(user&&await verifyPassword(password,user.password),403,"Confirme sua senha.");
  const record=(await db.query<{version:string;secret_box:string}>("select * from web_mfa_record($1,$2)",[actor,user.password])).rows[0];
  requireThat(record,403,"Ative o autenticador antes de cadastrar chaves de acesso.","MFA_REQUIRED");
  const recovery=factor.length===32;
  const step=recovery?null:acceptedStep(await openFactor(record.secret_box,actor,record.version),factor);
  requireThat(recovery||step!==null,403,"Código inválido ou expirado.","MFA_INVALID");
  const used=await db.query("select web_mfa_use($1,$2,$3,$4,$5) ok",[actor,user.password,record.version,step,recovery?digest(factor):null]);
  requireThat(used.rows[0]?.ok,403,"Código inválido, expirado ou já usado.","MFA_INVALID");
  return user.password;
}
type Pending={actor:string;challenge:string;origin:string;rp_id:string};
type Credential=Pending&{public_key:Buffer;counter:string;transports:string[]};
const generic="Chave de acesso inválida, indisponível ou expirada.";

@Controller("identity/passkeys")
export class Passkeys {
  @Get() list(@Req() req:Request) {
    return scoped(req,async db=>({
      configured:!!configuredWebAuthn(),
      credentials:(await db.query("select * from web_passkey_list($1)",[sessionHash(req)])).rows,
    }));
  }

  @Post("register/options") async register(@Req() req:Request,@Body() raw:unknown) {
    const config=configFor(req);
    const v=passkeyRegistrationStart.parse(raw);
    const token=sessionHash(req);
    await rate("passkey/register/ip/"+perimeterNetwork(req),20);
    await rate("passkey/register/session/"+token,8);
    return scoped(req,async(db,a)=>{
      const password=await verifyCurrentFactor(db,a.actor,v.password,v.factor);
      const credentials=(await db.query<{credential_id:string;transports:string[]}>("select * from web_passkey_credentials($1,$2)",[a.actor,password])).rows;
      requireThat(credentials.length<8,409,"Limite de chaves de acesso atingido.");
      const options=await generateRegistrationOptions({
        rpName:"Syswork",rpID:config.rpID,userID:Buffer.from(a.actor,"utf8"),
        userName:a.actor,userDisplayName:a.name,timeout:180000,attestationType:"none",
        authenticatorSelection:{residentKey:"preferred",userVerification:"required"},
        excludeCredentials:credentials.map(c=>({id:c.credential_id,transports:c.transports})),
        supportedAlgorithmIDs:[-7,-257],
      });
      const id=randomUUID();
      const r=await db.query("select web_passkey_challenge_begin($1,$2,$3,$4,'register',$5,$6,$7,$8) ok",
        [a.actor,token,password,id,options.challenge,config.origin,config.rpID,v.label]);
      requireThat(r.rows[0]?.ok,409,"Cadastro indisponível.");
      return {id,options};
    });
  }

  @Post("register/verify") async registerVerify(@Req() req:Request,@Body() raw:unknown) {
    const config=configFor(req);
    const v=passkeyRegistrationFinish.parse(raw);
    const token=sessionHash(req);
    await rate("passkey/register/verify/ip/"+perimeterNetwork(req),30);
    await rate("passkey/register/verify/session/"+token,10);
    return scoped(req,async(db,a)=>{
      const r=(await db.query<Pending>("select * from web_passkey_registration_pending($1,$2)",[token,v.id])).rows[0];
      requireThat(r&&r.actor===a.actor&&r.origin===config.origin&&r.rp_id===config.rpID&&
        v.response.id===v.response.rawId&&checkClientData(v.response.response.clientDataJSON,config.origin),403,generic,"PASSKEY_INVALID");
      const result=await verifyRegistrationResponse({response:v.response as RegistrationResponseJSON,
        expectedChallenge:r.challenge,expectedOrigin:config.origin,expectedRPID:config.rpID,
        requireUserPresence:true,requireUserVerification:true,supportedAlgorithmIDs:[-7,-257]}).catch(()=>null);
      requireThat(result?.verified&&result.registrationInfo.userVerified,403,generic,"PASSKEY_INVALID");
      const info=result.registrationInfo;
      requireThat(info.credential.id===v.response.id,403,generic,"PASSKEY_INVALID");
      const inserted=await db.query("select web_passkey_register_finish($1,$2,$3,$4,$5,$6,$7) ok",
        [token,v.id,info.credential.id,Buffer.from(info.credential.publicKey),info.credential.counter,info.credential.transports??[],info.credentialBackedUp]);
      requireThat(inserted.rows[0]?.ok,409,generic,"PASSKEY_INVALID");
      await audit(db,a,"passkey.cadastrada",a.actor);
      return {ok:true};
    });
  }

  @Post("login/options") async loginOptions(@Req() req:Request,@Body() raw:unknown) {
    const config=configFor(req);
    const v=passkeyLoginStart.parse(raw);
    // Share the password rate limit with the conventional login path.
    await rate("ip/"+perimeterNetwork(req),90);await rate("email/"+v.email,30);
    const user=(await servicePool("identity").query<{id:string;password:string;active:boolean}>("select * from web_login_record($1)",[v.email])).rows[0];
    const valid=await verifyPassword(v.password,user?.password||await dummy);
    requireThat(valid&&user?.active&&(v.password.length>=12||disposableLogin(process.env,req.get("origin"))),401,"E-mail ou senha inválidos.");
    await rate("passkey/login/account/"+user.id,10);
    return transaction(async db=>{
      const credentials=(await db.query<{credential_id:string;transports:string[]}>("select * from web_passkey_credentials($1,$2)",[user.id,user.password])).rows;
      requireThat(credentials.length,403,"Nenhuma chave de acesso cadastrada. Use o autenticador.","PASSKEY_UNAVAILABLE");
      const options=await generateAuthenticationOptions({
        rpID:config.rpID,timeout:180000,userVerification:"required",
        allowCredentials:credentials.map(c=>({id:c.credential_id,transports:c.transports})),
      });
      const id=randomUUID();
      const started=await db.query("select web_passkey_challenge_begin($1,null,$2,$3,'login',$4,$5,$6,'login') ok",
        [user.id,user.password,id,options.challenge,config.origin,config.rpID]);
      requireThat(started.rows[0]?.ok,403,generic,"PASSKEY_INVALID");
      return {id,options};
    });
  }

  @Post("login/verify") async loginVerify(@Req() req:Request,@Body() raw:unknown,@Res({passthrough:true}) res:Response) {
    const config=configFor(req);
    const v=passkeyLoginFinish.parse(raw);
    await rate("passkey/login/verify/ip/"+perimeterNetwork(req),30);
    await rate("passkey/login/verify/challenge/"+v.id,5);
    return transaction(async db=>{
      const r=(await db.query<Credential>("select * from web_passkey_login_record($1,$2)",[v.id,v.response.id])).rows[0];
      requireThat(r&&r.origin===config.origin&&r.rp_id===config.rpID&&v.response.id===v.response.rawId&&
        (!v.response.response.userHandle||v.response.response.userHandle===Buffer.from(r.actor,"utf8").toString("base64url"))&&
        checkClientData(v.response.response.clientDataJSON,config.origin),401,generic,"PASSKEY_INVALID");
      const result=await verifyAuthenticationResponse({
        response:v.response as AuthenticationResponseJSON,expectedChallenge:r.challenge,expectedOrigin:config.origin,
        expectedRPID:config.rpID,requireUserVerification:true,
        credential:{id:v.response.id,publicKey:new Uint8Array(r.public_key),counter:Number(r.counter),transports:r.transports as never},
      }).catch(()=>null);
      requireThat(result?.verified&&result.authenticationInfo.userVerified,401,generic,"PASSKEY_INVALID");
      const used=await db.query("select web_passkey_login_finish($1,$2,$3,$4,$5) actor",
        [v.id,v.response.id,r.counter,result.authenticationInfo.newCounter,result.authenticationInfo.credentialBackedUp]);
      requireThat(used.rows[0]?.actor===r.actor,401,generic,"PASSKEY_INVALID");
      return openAccountSession(db,req,res,r.actor,"passkey");
    });
  }

  @Post("revoke") async revoke(@Req() req:Request,@Body() raw:unknown,@Res({passthrough:true}) res:Response) {
    configFor(req);
    const v=passkeyRevoke.parse(raw),token=sessionHash(req);
    await rate("passkey/revoke/ip/"+perimeterNetwork(req),20);await rate("passkey/revoke/session/"+token,8);
    const result=await scoped(req,async(db,a)=>{
      await verifyCurrentFactor(db,a.actor,v.password,v.factor);
      const r=await db.query("select web_passkey_revoke($1,$2) ok",[token,v.id]);
      requireThat(r.rows[0]?.ok,404,"Chave de acesso indisponível.");
      await audit(db,a,"passkey.revogada",a.actor);
      return {ok:true};
    });
    clearCookie(res);
    return result;
  }
}
