"use client";
import {useEffect,useState,type FormEvent} from "react";
import {api,message} from "../lib/model";
import {useWork} from "../lib/context";
import {Dialog,DialogContent,DialogTitle,DialogDescription} from "../components/ui/dialog";

type Command={action:string;resource:string;payload:Record<string,unknown>;snapshot:Record<string,unknown>};
type Approval=Command&{id:string;requester:string;mine:boolean;approved:boolean|null;reviewed_by:string|null;expires_at:string;consumed_at:string|null};
type Alert={kind:string;occurrences:string;last_at:string};
const labels:Record<string,string>={
 "cost.decision":"Decisão de custo de pneu","cost.reverse":"Estorno de decisão de custo","supply.reverse":"Estorno de suprimentos",
 "team.invite":"Convite de acesso","team.revoke":"Revogação de acesso","mfa.recover":"Recuperação assistida do autenticador",
 "stepup.denied":"Falha na confirmação adicional","approval.denied":"Tentativa de autorização recusada",
 "recovery.requested":"Recuperação solicitada","recovery.approved":"Recuperação aprovada",
 "recovery.issued":"Chave de recuperação emitida","recovery.completed":"Autenticador recuperado",
};
const fields:Record<string,string>={resource:"Referência",email:"E-mail",role:"Perfil",name:"Nome",decision:"Decisão",note:"Observação",
 reason:"Motivo",tire_fire:"Pneu (fogo)",movement_type:"Movimentação",plate:"Placa",item_name:"Material",depot_name:"Depósito",cost_cents:"Custo",cents:"Valor unitário/total registrado",life:"Vida do pneu",qty:"Quantidade",ml:"Volume (ml)",state:"Estado",
 kind:"Tipo",caseReference:"Protocolo de verificação",noticeReceipt:"Comprovante de notificação",adjusted:"Valor ajustado",active_decision:"Decisão vigente"};
function Details({command}:{command:Command}){
 const data:Record<string,unknown>={...command.snapshot,...command.payload,resource:command.resource};
 return <dl className="biNotice" style={{display:"grid",gridTemplateColumns:"minmax(100px,1fr) minmax(0,2fr)",gap:8}}>
  {Object.entries(fields).filter(([k])=>data[k]!=null).map(([key,label])=><div key={key} style={{display:"contents"}}>
    <dt>{label}</dt><dd style={{overflowWrap:"anywhere",margin:0}}>{["cost_cents","cents","adjusted"].includes(key)&&typeof data[key]==="number"?(Number(data[key])/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"}):String(data[key])}</dd>
  </div>)}
 </dl>;
}
function ProofFields(){
 return <>
  <label>Confirmar senha<input name="password" type="password" required autoComplete="current-password"/></label>
  <label>Novo código do autenticador<input name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"/></label>
  <small>Use um código TOTP ainda não utilizado. Se acabou de entrar, aguarde a renovação do código.</small>
 </>;
}
function proof(f:FormData){return {password:f.get("password"),code:f.get("code")}}
export function CriticalApprovalPrompt({member}:{member:string}){
 const [command,setCommand]=useState<Command|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 useEffect(()=>{
  setCommand(null);setError("");
  const listen=(e:Event)=>{
   const event=e as CustomEvent<Command&{member?:string}>;
   if(event.detail&&(!event.detail.member||event.detail.member===member)&&labels[event.detail.action]){
    setCommand(event.detail);setError("");
   }
  };
  window.addEventListener("syswork-approval-required",listen);
  return ()=>window.removeEventListener("syswork-approval-required",listen);
 },[member]);
 return <Dialog open={!!command} onOpenChange={open=>{if(!open&&!busy)setCommand(null)}}>
  {command&&<DialogContent>
   <DialogTitle>Solicitar autorização independente</DialogTitle>
   <DialogDescription>{labels[command.action]}. A operação ainda não foi executada. Outra pessoa habilitada precisa confirmar o conteúdo abaixo.</DialogDescription>
   <Details command={command}/>
   <form className="biFilters" onSubmit={async e=>{
    e.preventDefault();if(busy)return;const form=e.currentTarget;setBusy(true);setError("");
    try{
     await api("identity/security/approvals","POST",{action:command.action,resource:command.resource,payload:command.payload,...proof(new FormData(form))},member);
     form.reset();setCommand(null);location.hash="#/seguranca";
    }catch(err){setError(message(err))}finally{setBusy(false)}
   }}>
    <ProofFields/>{error&&<p role="alert">{error}</p>}<button disabled={busy}>Enviar para aprovação</button>
   </form>
  </DialogContent>}
 </Dialog>;
}
function executeRequest(r:Approval){
 switch(r.action){
  case "cost.decision":return {path:"frota/costs/"+r.resource+"/decision",body:r.payload};
  case "cost.reverse":return {path:"frota/costs/"+r.resource+"/reversal",body:r.payload};
  case "supply.reverse":return {path:"frota/supplies/reversals",body:r.payload};
  case "team.invite":return {path:"invitations",body:r.payload};
  case "team.revoke":return {path:"members/"+r.resource+"/revoke",body:{}};
  default:throw Error("Operação indisponível.");
 }
}
export function CriticalSecurityPanel(){
 const {me,resources,reload}=useWork();
 const [data,show]=useState<{required:boolean;recovery:boolean;approvals:Approval[];alerts:Alert[]}>();
 const [refresh,again]=useState(0),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [review,setReview]=useState<{item:Approval;approved:boolean}|null>(null),[issue,setIssue]=useState<Approval|null>(null),[newRecovery,setNewRecovery]=useState(false),[result,setResult]=useState<{title:string;value:string}|null>(null);
 useEffect(()=>{
  let active=true;api<typeof data>("identity/security","GET",undefined,me.member).then(v=>{if(active)show(v)}).catch(e=>{if(active)setError(message(e))});
  return ()=>{active=false};
 },[me.member,refresh]);
 if(!data?.required&&!data?.recovery)return null;
 const run=async(fn:()=>Promise<void>)=>{
  if(busy)return;setBusy(true);setError("");
  try{await fn();again(n=>n+1)}catch(e){setError(message(e))}finally{setBusy(false)}
 };
 const status=(r:Approval)=>r.consumed_at?"Executada":new Date(r.expires_at).getTime()<=Date.now()?"Expirada":r.approved===true?"Aprovada":r.approved===false?"Recusada":"Aguardando revisão";
 return <section className="panel">
  <h2>Autorizações críticas</h2>
  <p>Solicitante e revisor distintos. A aprovação expira em 15 minutos, pertence à sessão inicial e autoriza somente o conteúdo aprovado.</p>
  <button disabled={busy} onClick={()=>again(n=>n+1)}>Atualizar autorizações</button>
  {error&&<p role="alert">{error}</p>}
  {result&&<div className="biNotice"><label>{result.title}<input readOnly value={result.value} onFocus={e=>e.target.select()}/></label><button onClick={()=>setResult(null)}>Ocultar</button></div>}
  {data.recovery&&me.role==="admin"&&<div className="biNotice">
   {!newRecovery?<button disabled={busy} onClick={()=>setNewRecovery(true)}>Solicitar recuperação de autenticador</button>:
   <form className="biFilters" onSubmit={(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();const f=e.currentTarget,values=new FormData(f);
    void run(async()=>{
     await api("identity/security/approvals","POST",{action:"mfa.recover",resource:values.get("member"),payload:{caseReference:values.get("caseReference"),noticeReceipt:values.get("noticeReceipt")},...proof(values)},me.member);
     f.reset();setNewRecovery(false);
    });
   }}>
    <p>Verifique presencialmente ou por procedimento externo aprovado a identidade do titular e notifique-o pelo canal previamente validado. Registre somente referências, nunca documentos ou dados pessoais.</p>
    <label>Titular<select name="member" required><option value="">Selecione</option>{resources.members.filter(m=>m.active&&m.member!==me.member).map(m=><option key={m.member} value={m.member}>{m.name}</option>)}</select></label>
    <label>Protocolo da verificação<input name="caseReference" required minLength={6} maxLength={100} pattern="[A-Za-z0-9._:/-]+"/></label>
    <label>Comprovante da notificação<input name="noticeReceipt" required minLength={6} maxLength={100} pattern="[A-Za-z0-9._:/-]+"/></label>
    <ProofFields/><button disabled={busy}>Solicitar recuperação</button><button type="button" disabled={busy} onClick={()=>setNewRecovery(false)}>Cancelar</button>
   </form>}
  </div>}
  {!data.approvals.length&&<p>Não há solicitações nesta filial.</p>}
  {data.approvals.map(r=><div key={r.id} className="biNotice" style={{display:"block"}}>
   <strong>{labels[r.action]||r.action}</strong><p>{r.requester} · {status(r)}</p>
   <Details command={r}/>
   {status(r)==="Aguardando revisão"&&!r.mine&&!review&&!issue&&<div>
    <button disabled={busy} onClick={()=>setReview({item:r,approved:true})}>Revisar e aprovar</button>
    <button disabled={busy} onClick={()=>setReview({item:r,approved:false})}>Revisar e recusar</button>
   </div>}
   {review?.item.id===r.id&&<form className="biFilters" onSubmit={e=>{
    e.preventDefault();const f=e.currentTarget,values=new FormData(f);
    void run(async()=>{await api("identity/security/approvals/"+r.id+"/review","POST",{approved:review.approved,...proof(values)},me.member);f.reset();setReview(null)});
   }}><ProofFields/><button disabled={busy}>{review.approved?"Confirmar aprovação":"Confirmar recusa"}</button><button type="button" disabled={busy} onClick={()=>setReview(null)}>Cancelar</button></form>}
   {status(r)==="Aprovada"&&r.mine&&!review&&!issue&&<button disabled={busy} onClick={()=>{
    if(r.action==="mfa.recover"){setIssue(r);return;}
    void run(async()=>{
     const {path,body}=executeRequest(r);const response=await api(path,"POST",body,me.member,r.id);
     if(r.action==="team.invite")setResult({title:"Link de convite",value:location.origin+"/#/convite?"+new URLSearchParams(response)});
     await reload();
    });
   }}>{r.action==="mfa.recover"?"Emitir chave assistida":"Executar operação aprovada"}</button>}
   {issue?.id===r.id&&<form className="biFilters" onSubmit={e=>{
    e.preventDefault();const f=e.currentTarget,values=new FormData(f);
    void run(async()=>{
     const response=await api<{token:string}>("identity/security/recovery/issue","POST",{approval:r.id,resource:r.resource,payload:r.payload,...proof(values)},me.member);
     setResult({title:"Chave assistida (10 minutos, entregue somente ao titular verificado)",value:response.token});f.reset();setIssue(null);
    });
   }}><ProofFields/><button disabled={busy}>Emitir chave de uso único</button><button type="button" disabled={busy} onClick={()=>setIssue(null)}>Cancelar</button></form>}
  </div>)}
  {me.role==="admin"&&<><h3>Sinais das últimas 24 horas</h3>{data.alerts.length?data.alerts.map(a=><p key={a.kind}>{labels[a.kind]||a.kind}: {a.occurrences}</p>):<p>Nenhum sinal registrado.</p>}</>}
 </section>;
}
type Setup={version:string;secret:string;recoveryCodes:string[]};
export function AssistedRecoveryForm({back}:{back:()=>void}){
 const [setup,setSetup]=useState<Setup>(),[saved,setSaved]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[complete,setComplete]=useState(false);
 return <>
  <h1>Recuperar autenticador</h1>
  <p>Use a chave emitida pelos dois administradores após a verificação de identidade. É necessário conhecer sua senha atual.</p>
  {complete?<p role="status">Autenticador substituído. As sessões e chaves anteriores foram revogadas. Entre usando o novo autenticador.</p>:<>
   {setup&&<><label>Nova chave do autenticador<input readOnly value={setup.secret}/></label>
    <label>Novos códigos de recuperação<textarea readOnly rows={8} value={setup.recoveryCodes.join("\n")}/></label>
    <label><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/> Guardei os novos códigos</label></>}
   <form key={setup?"confirm":"begin"} onSubmit={async e=>{
    e.preventDefault();if(busy||(setup&&!saved))return;const f=e.currentTarget,values=new FormData(f);setBusy(true);setError("");
    const credentials={email:values.get("email"),password:values.get("password"),token:values.get("token")};
    try{
     if(!setup){const result=await api<Setup>("identity/security/recovery/begin","POST",credentials);f.reset();setSetup(result);}
     else{await api("identity/security/recovery/confirm","POST",{...credentials,version:setup.version,code:values.get("code")});f.reset();setSetup(undefined);setComplete(true)}
    }catch(e){setError(message(e))}finally{setBusy(false)}
   }}>
    <label>E-mail<input name="email" type="email" required autoComplete="username"/></label>
    <label>Senha atual<input name="password" type="password" required autoComplete="current-password"/></label>
    <label>Chave assistida<input name="token" required type="password" autoComplete="off" minLength={64} maxLength={64}/></label>
    {setup&&<label>Código do novo autenticador<input name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"/></label>}
    {error&&<p role="alert">{error}</p>}<button className="primary" disabled={busy||!!setup&&!saved}>{setup?"Confirmar substituição":"Preparar novo autenticador"}</button>
   </form>
  </>}
  <button type="button" disabled={busy} onClick={back}>Voltar ao login</button>
 </>;
}
