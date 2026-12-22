import { perimeterNetwork } from "./perimeter";
import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { type Db, servicePool, identityTransaction as transaction } from "../../../packages/db";
import { uuid, invite, email } from "../../../packages/contracts";
import { costDecision, costReversal } from "../../../packages/contracts/frota";
import { reversal } from "../../../packages/intelligence/contracts";
import { segmentRoles } from "../../../packages/domain";
import { acceptedStep, newFactor, newRecoveryCodes, openFactor, sealFactor } from "./mfa";

import { audit, digest, hashPassword, Fault, rate, requireThat, identityScoped as scoped, sessionHash, verifyPassword, type Actor } from "./security";

export const actions=z.enum(["cost.decision","cost.reverse","supply.reverse","team.invite","team.revoke","mfa.recover"]);
export type CriticalAction=z.infer<typeof actions>;
const reference=z.string().trim().min(6).max(100).regex(/^[A-Za-z0-9._:/-]+$/);
const recoveryEvidence=z.strictObject({caseReference:reference,noticeReceipt:reference});
const schemas={
  "cost.decision":costDecision,"cost.reverse":costReversal,"supply.reverse":reversal,
  "team.invite":invite,"team.revoke":z.strictObject({}),"mfa.recover":recoveryEvidence,
};
const proof={password:z.string().min(1).max(100),code:z.string().regex(/^\d{6}$/)};
export const approvalRequest=z.discriminatedUnion("action",[
 z.strictObject({action:z.literal("cost.decision"),resource:uuid,payload:costDecision,...proof}),
 z.strictObject({action:z.literal("cost.reverse"),resource:uuid,payload:costReversal,...proof}),
 z.strictObject({action:z.literal("supply.reverse"),resource:uuid,payload:reversal,...proof}),
 z.strictObject({action:z.literal("team.invite"),resource:uuid,payload:invite,...proof}),
 z.strictObject({action:z.literal("team.revoke"),resource:uuid,payload:z.strictObject({}),...proof}),
 z.strictObject({action:z.literal("mfa.recover"),resource:uuid,payload:recoveryEvidence,...proof}),
]);
export const approvalReview=z.strictObject({approved:z.boolean(),...proof});
export const recoveryIssue=z.strictObject({approval:uuid,resource:uuid,payload:recoveryEvidence,...proof});
const dummy=hashPassword(randomBytes(32).toString("hex"));
const recoveryInput={email,password:proof.password,token:z.string().regex(/^[a-f0-9]{64}$/)};
export const recoveryBegin=z.strictObject(recoveryInput);
export const recoveryConfirm=z.strictObject({...recoveryInput,version:uuid,code:proof.code});
function flag(name:string){
 const value=process.env[name]||"0";
 if(value!=="0"&&value!=="1")throw Error("Configuração inválida de autorização crítica.");
 return value==="1";
}
export const criticalApprovalRequired=()=>flag("SYSWORK_REQUIRE_CRITICAL_APPROVAL");
export const assistedRecoveryEnabled=()=>flag("SYSWORK_ASSISTED_MFA_RECOVERY");
export function roleAllowed(a:Actor,action:CriticalAction){
 if(action==="cost.decision"||action==="cost.reverse")return a.segment==="transportadora"&&["gestor_frota","financeiro"].includes(a.role);
 if(action==="supply.reverse")return a.segment==="transportadora"&&["admin","gestor_frota"].includes(a.role);
 return a.role==="admin";
}
const isFinancial=(action:CriticalAction)=>action.startsWith("cost.")||action==="supply.reverse";
async function snapshot(db:Db,a:Actor,token:string,action:CriticalAction,resource:string,payload:any,lock=false){
 requireThat(roleAllowed(a,action),403,"Sem acesso a esta autorização.","PERMISSAO");
 if(action==="mfa.recover"){
  requireThat(assistedRecoveryEnabled(),503,"Recuperação assistida indisponível.","RECOVERY_CONFIG");
  const r=(await db.query("select * from security_recovery_target($1,$2)",[token,resource])).rows[0];
  requireThat(r,404,"Conta indisponível para recuperação nesta filial.","RECOVERY_INELIGIBLE");
  return r;
 }
 if(action==="team.invite"){
  requireThat(resource===a.branch&&(segmentRoles[a.segment] as readonly string[]).includes(payload.role),422,"Convite inválido para esta filial.");
  return {branch:a.branch};
 }
 if(action==="team.revoke"){
  requireThat(a.member!==resource,422,"Não é permitido revogar o próprio vínculo.");
  const r=(await db.query("select m.id,m.actor,m.role,u.name from memberships m join accounts u on u.id=m.actor where m.id=$1 and m.tenant=$2 and m.branch=$3 and m.active"+(lock?" for update of m":""),[resource,a.tenant,a.branch])).rows[0];
  requireThat(r,404,"Vínculo indisponível.");
  return r;
 }
 if(action==="cost.decision"||action==="cost.reverse"){
  const r=(await db.query(`select m.id,m.actor author,m.tire,t.fire_number tire_fire,m.type movement_type,m.life,m.cost_cents,m.submitted_at,
 d.id active_decision,d.decision,d.adjusted from tire_movements m join tires t on t.id=m.tire and t.tenant=m.tenant left join tire_cost_current d on d.movement=m.id
 where m.id=$1 and m.cost_cents>0 and m.submitted_at is not null`,[resource])).rows[0];
  requireThat(r&&(action==="cost.decision"?!r.active_decision:!!r.active_decision),409,"Custo indisponível no estado atual.","CONFLITO");
  requireThat(r.author!==a.actor,403,"Autor do lançamento não pode solicitar a autorização.","AUTOAPROVACAO");
  return r;
 }
 requireThat(payload.entry.toLowerCase()===resource,422,"Identificador da operação inválido.");
 const sql=payload.fuel?
 "select f.id,f.author,f.plate,f.cents,f.ml,f.state,exists(select from fuel_reversals r where r.original=f.id) reversed from fuel_logs f where f.id=$1":
 "select e.id,e.author,e.item,e.depot,m.name item_name,d.name depot_name,e.kind,e.qty,e.held,e.cents,exists(select from stock_reversals r where r.original=e.id or r.correction=e.id) reversed from stock_entries e join materials m on m.id=e.item join depots d on d.id=e.depot where e.id=$1";
 const r=(await db.query(sql,[resource])).rows[0];
 requireThat(r&&!r.reversed&&(!payload.fuel||r.state==="conciliado"),409,"Lançamento indisponível no estado atual.","CONFLITO");
 requireThat(r.author!==a.actor,403,"Autor do lançamento não pode solicitar a autorização.","AUTOAPROVACAO");
 return r;
}
async function signal(db:Db,token:string,kind:string){
 await db.query("select security_signal($1,$2)",[token,kind]);
}
async function stepUp(req:Request,credentials:{password:string;code:string},fn:(db:Db,a:Actor,token:string)=>Promise<any>){
 const token=sessionHash(req);
 await rate("stepup/ip/"+perimeterNetwork(req),50);
 await rate("stepup/session/"+token,12);
 try{
  return await scoped(req,async(db,a)=>{
   const user=(await db.query("select password from web_actor_record()")).rows[0];
   requireThat(user&&await verifyPassword(credentials.password,user.password),403,"Confirmação adicional inválida.","STEP_UP_INVALID");
   const record=(await db.query("select * from web_mfa_record($1,$2)",[a.actor,user.password])).rows[0];
   requireThat(record,403,"Configure um autenticador antes de autorizar operações críticas.","STEP_UP_INVALID");
   const step=acceptedStep(await openFactor(record.secret_box,a.actor,record.version),credentials.code);
   requireThat(step!==null,403,"Confirmação adicional inválida.","STEP_UP_INVALID");
   const used=(await db.query("select web_mfa_use($1,$2,$3,$4,null) ok",[a.actor,user.password,record.version,step])).rows[0];
   requireThat(used?.ok,403,"Código expirado ou já utilizado. Aguarde um novo código.","STEP_UP_INVALID");
   return fn(db,a,token);
  });
 }catch(e){
  if(e instanceof Fault&&["STEP_UP_INVALID","APPROVAL_INVALID"].includes(e.code)){
   // The failed transaction has rolled back. Persist a restricted signal with
   // the independently revalidated session; never log password, code or token.
   await scoped(req,db=>signal(db,token,e.code==="STEP_UP_INVALID"?"stepup.denied":"approval.denied")).catch(()=>{});
  }
  throw e;
 }
}
/** Called inside the same business transaction, after the existing resource lock. */
export async function requireCriticalApproval(req:Request,db:Db,a:Actor,action:Exclude<CriticalAction,"mfa.recover">,resource:string,raw:unknown){
 if(!criticalApprovalRequired())return;
 const payload=schemas[action].parse(raw);
 const token=sessionHash(req),state=await snapshot(db,a,token,action,resource,payload,true);
 const approval=req.get("x-syswork-approval");
 if(!approval) throw new Fault(403,"CRITICAL_APPROVAL_REQUIRED","Solicite a autorização de outro usuário em Minha segurança.",{action,resource,payload,snapshot:state});
 requireThat(uuid.safeParse(approval).success,403,"Autorização inválida.","APPROVAL_INVALID");
 const r=(await db.query("select security_approval_consume($1,$2,$3,$4,$5::jsonb,$6::jsonb) ok",
 [token,approval,action,resource,JSON.stringify(payload),JSON.stringify(state)])).rows[0];
 requireThat(r?.ok,403,"Autorização inválida, expirada ou operação alterada.","APPROVAL_INVALID");
 await audit(db,a,"seguranca.autorizacao.executada",resource,{approval,action});
}
async function targetProof(value:{email:string;password:string;token:string},req:Request){
 requireThat(assistedRecoveryEnabled(),503,"Recuperação assistida indisponível.","RECOVERY_CONFIG");
 await rate("assisted-recovery/ip/"+perimeterNetwork(req),25);
 await rate("assisted-recovery/token/"+digest(value.token),8);
 const u=(await servicePool("identity").query("select * from web_login_record($1)",[value.email])).rows[0];
 const valid=await verifyPassword(value.password,u?.password||await dummy);
 requireThat(valid&&u?.active,403,"Recuperação indisponível ou expirada.","RECOVERY_INVALID");
 return u as {id:string;password:string;active:boolean};
}
@Controller("identity/security")
export class SecurityControls {
 @Get() list(@Req() req:Request){
  return scoped(req,async(db,a)=>({
   required:criticalApprovalRequired(),recovery:assistedRecoveryEnabled(),
   approvals:(await db.query("select * from security_approval_list($1)",[sessionHash(req)])).rows,
   alerts:a.role==="admin"?(await db.query("select * from security_signal_list($1)",[sessionHash(req)])).rows:[],
  }));
 }
 @Post("approvals") open(@Req() req:Request,@Body() raw:unknown){
  const v=approvalRequest.parse(raw),resource=v.resource.toLowerCase(),payload=schemas[v.action].parse(v.payload);
  requireThat(v.action==="mfa.recover"?assistedRecoveryEnabled():criticalApprovalRequired(),503,"Política indisponível neste ambiente.","APPROVAL_CONFIG");
  return stepUp(req,v,async(db,a,token)=>{
   const state=await snapshot(db,a,token,v.action,resource,payload);
   const id=randomUUID();
   const r=(await db.query("select security_approval_open($1,$2,$3,$4,$5::jsonb,$6::jsonb) ok",
    [token,id,v.action,resource,JSON.stringify(payload),JSON.stringify(state)])).rows[0];
   requireThat(r?.ok,403,"Autorização indisponível.","APPROVAL_INVALID");
   await audit(db,a,"seguranca.autorizacao.solicitada",resource,{id,action:v.action});
   if(v.action==="mfa.recover")await signal(db,token,"recovery.requested");
   return {id,expiresInSeconds:900};
  });
 }
 @Post("approvals/:id/review") review(@Req() req:Request,@Param("id") id:string,@Body() raw:unknown){
  uuid.parse(id);const v=approvalReview.parse(raw);
  return stepUp(req,v,async(db,a,token)=>{
   const r=(await db.query("select * from security_approval_list($1) where id=$2",[token,id])).rows[0];
   requireThat(r&&(r.action==="mfa.recover"?assistedRecoveryEnabled():criticalApprovalRequired())&&
    r.requested_by!==a.actor&&(!isFinancial(r.action)||r.snapshot.author!==a.actor)&&
    (r.action!=="mfa.recover"||r.snapshot.actor!==a.actor),403,"Autorização indisponível ou conflito de interesses.","APPROVAL_INVALID");
   const reviewed=(await db.query("select security_approval_review($1,$2,$3) ok",[token,id,v.approved])).rows[0];
   requireThat(reviewed?.ok,403,"Autorização indisponível.","APPROVAL_INVALID");
   await audit(db,a,v.approved?"seguranca.autorizacao.aprovada":"seguranca.autorizacao.rejeitada",r.resource,{id,action:r.action});
   if(v.approved&&r.action==="mfa.recover")await signal(db,token,"recovery.approved");
   return {ok:true};
  });
 }
 @Post("recovery/issue") issue(@Req() req:Request,@Body() raw:unknown){
  const v=recoveryIssue.parse(raw);
  requireThat(assistedRecoveryEnabled(),503,"Recuperação assistida indisponível.","RECOVERY_CONFIG");
  return stepUp(req,v,async(db,a,token)=>{
   const state=await snapshot(db,a,token,"mfa.recover",v.resource.toLowerCase(),v.payload);
   const rawToken=randomBytes(32).toString("hex");
   const r=(await db.query("select security_recovery_issue($1,$2,$3,$4::jsonb,$5::jsonb,$6) ok",
    [token,v.approval,v.resource,JSON.stringify(v.payload),JSON.stringify(state),digest(rawToken)])).rows[0];
   requireThat(r?.ok,403,"Recuperação não autorizada.","APPROVAL_INVALID");
   await audit(db,a,"mfa.recuperacao.emitida",v.resource,{approval:v.approval});
   await signal(db,token,"recovery.issued");
   return {token:rawToken,expiresInSeconds:600};
  });
 }
 @Post("recovery/begin") async begin(@Req() req:Request,@Body() raw:unknown){
  const v=recoveryBegin.parse(raw),u=await targetProof(v,req);
  const version=randomUUID(),secret=newFactor(),codes=newRecoveryCodes();
  const r=(await servicePool("identity").query("select security_recovery_begin($1,$2,$3,$4,$5,$6) ok",
   [digest(v.token),u.id,u.password,version,await sealFactor(secret,u.id,version),codes.map(digest)])).rows[0];
  requireThat(r?.ok,403,"Recuperação indisponível ou expirada.","RECOVERY_INVALID");
  return {version,secret,recoveryCodes:codes};
 }
 @Post("recovery/confirm") async confirm(@Req() req:Request,@Body() raw:unknown){
  const v=recoveryConfirm.parse(raw),u=await targetProof(v,req);
  return transaction(async db=>{
   const p=(await db.query("select * from security_recovery_pending($1,$2,$3)",[digest(v.token),u.id,u.password])).rows[0];
   requireThat(p?.version===v.version,403,"Recuperação indisponível ou expirada.","RECOVERY_INVALID");
   const step=acceptedStep(await openFactor(p.secret_box,u.id,v.version),v.code);
   requireThat(step!==null,403,"Confirme o novo autenticador.","RECOVERY_INVALID");
   const r=(await db.query("select security_recovery_finish($1,$2,$3,$4,$5,$6) ok",
    [digest(v.token),u.id,u.password,v.version,step,req.res?.getHeader("x-request-id")||randomUUID()])).rows[0];
   requireThat(r?.ok,403,"Recuperação indisponível ou expirada.","RECOVERY_INVALID");
   return {ok:true};
  });
 }
}
