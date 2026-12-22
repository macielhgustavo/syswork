import {setTimeout,clearTimeout} from "node:timers";
import type { Request, Response, NextFunction } from "express";
import { json } from "express";
import { attachDatabasePool } from "@vercel/functions";
import type { Pool } from "pg";
import { admit,assertPerimeterRole,perimeterConfig,perimeterPool } from "../../../packages/security/perimeter-db";
import { admissionSlot,clientNetwork,concurrencyGate,PerimeterFault,requestPlan,validatePayload,type RequestPlan } from "../../../packages/security/perimeter-policy";

type Enabled=Exclude<ReturnType<typeof perimeterConfig>,{mode:"off"}>;
type Context={plan:RequestPlan;network?:string;config?:Enabled;pool?:Pool;actor?:Promise<void>};
const contexts=new WeakMap<Request,Context>();
const events=new Map<string,{at:number;suppressed:number}>();
// Cardinality is limited to fixed event names; no request-derived labels or detail.
function report(event:string,stage:string,traffic:string,code:string){
  const k=event+"/"+stage+"/"+traffic+"/"+code,now=Date.now(),last=events.get(k);
  if(last&&now-last.at<10000){last.suppressed++;return}
  events.set(k,{at:now,suppressed:0});
  console.warn(JSON.stringify({event,stage,traffic,code,suppressed:last?.suppressed||0}));
}
export function respondPerimeter(res:Response,e:PerimeterFault){
  if(res.destroyed||res.headersSent)return;
  if(e.retry)res.setHeader("Retry-After",String(e.retry));
  if(e.status===405)res.setHeader("Allow","GET, HEAD, POST, PATCH, OPTIONS");
  res.status(e.status).json({code:e.code,message:e.status===429?"Limite de solicitações atingido. Tente novamente em instantes.":
    e.status===503?"Serviço temporariamente indisponível.":e.status===413?"Corpo da solicitação excede o limite.":"Solicitação inválida.",
    correlationId:res.getHeader("x-request-id")});
}
async function check(ctx:Context,stage:"edge"|"actor"|"console",first:number,second:number){
  if(!ctx.config||!ctx.pool)return;
  let retry:number;
  try{retry=await admit(ctx.pool,stage,ctx.plan.traffic,first,second)}catch{
    report("perimeter.store_unavailable",stage,ctx.plan.traffic,"STORE");
    if(ctx.config.mode==="enforce")throw new PerimeterFault(503,"PERIMETRO_INDISPONIVEL",2);
    return;
  }
  if(retry){
    report(ctx.config.mode==="enforce"?"perimeter.denied":"perimeter.observe_denied",stage,ctx.plan.traffic,"LIMIT");
    if(ctx.config.mode==="enforce")throw new PerimeterFault(429,"PERIMETRO_LIMITE",retry);
  }
}
export function perimeterNetwork(req:Request){return contexts.get(req)?.network??req.ip}
export async function authorizePerimeter(req:Request,actor:string,tenant?:string){
  const ctx=contexts.get(req);
  if(!ctx?.config)return;
  // Only auth-confirmed IDs supplied by scoped()/internal(); once per request,
  // including audit/error handling that re-enters the same authenticated scope.
  const {key,deployment}=ctx.config;
  ctx.actor??=tenant?check(ctx,"actor",admissionSlot(key,deployment,"actor",tenant+"/"+actor),admissionSlot(key,deployment,"tenant",tenant)):
    check(ctx,"console",admissionSlot(key,deployment,"console",actor),0);
  await ctx.actor;
}
export async function createPerimeter(){
  const config=perimeterConfig();
  let pool:Pool|undefined;
  if(config.mode!=="off"){
    pool=perimeterPool("perimeter");
    try{await assertPerimeterRole(pool,"perimeter")}catch{await pool.end();throw Error("Perímetro: conexão isolada inválida.")}
    if(process.env.VERCEL==="1")attachDatabasePool(pool);
  }
  const gate=concurrencyGate();
  return {trustProxy:config.mode==="off"?(process.env.VERCEL==="1"?1:"loopback"):config.proxy==="direct"?false:config.proxy==="loopback-proxy"?"loopback":1,
    middleware(req:Request,res:Response,next:NextFunction){
      void (async()=>{
        let plan:RequestPlan|undefined;
        try{
          plan=requestPlan(req.method,req.originalUrl||req.url);
          const hasBody=validatePayload(plan,req.headers);
          const ctx:Context={plan};
          if(config.mode!=="off"){
            ctx.config=config;ctx.pool=pool;
            ctx.network=clientNetwork(config.proxy,req.socket.remoteAddress,req.headers["x-forwarded-for"]);
          }
          const release=gate.acquire(plan.traffic);
          if(!release){
            report("perimeter.local_saturated","edge",plan.traffic,"CONCURRENCY");
            throw new PerimeterFault(503,"PERIMETRO_OCUPADO",1);
          }
          res.once("finish",release);
          res.once("close",()=>{if(res.writableFinished)release();else (setTimeout(release,30000) as unknown as NodeJS.Timeout).unref()});
          contexts.set(req,ctx);
          if(ctx.config){
            const {key,deployment}=ctx.config;
            await check(ctx,"edge",admissionSlot(key,deployment,"network",ctx.network!),admissionSlot(key,deployment,"global",ctx.network!,64));
          }
          if(res.destroyed||req.aborted)return;
          if(!hasBody)return next();
          // Limit chunked streams before parsing. Deadline also constrains slow uploads.
          const timer=setTimeout(()=>{req.destroy();report("perimeter.invalid_request","body",plan!.traffic,"TIMEOUT")},15000);
          (timer as unknown as NodeJS.Timeout).unref();
          const clear=()=>clearTimeout(timer);
          res.once("close",clear);
          json({limit:plan.bodyLimit,inflate:false,strict:true})(req,res,(err?:unknown)=>{
            clear();res.off("close",clear);
            if(res.destroyed||req.aborted)return;
            if(!err)return next();
            const type=(err as {type?:string}).type;
            const fault=type==="entity.too.large"?new PerimeterFault(413,"CORPO_LIMITE"):
              type==="encoding.unsupported"||type==="charset.unsupported"?new PerimeterFault(415,"CODIFICACAO"):new PerimeterFault(400,"CORPO_INVALIDO");
            report("perimeter.invalid_request","body",plan!.traffic,fault.code);
            respondPerimeter(res,fault);
          });
        }catch(e){
          const fault=e instanceof PerimeterFault?e:new PerimeterFault(503,"PERIMETRO_INDISPONIVEL",2);
          if(fault.status!==429&&fault.status!==503)report("perimeter.invalid_request","edge",plan?.traffic||"unknown",fault.code);
          respondPerimeter(res,fault);
        }
      })();
    },
  };
}
