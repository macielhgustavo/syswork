import {createHmac} from "node:crypto";
import {isIP} from "node:net";
export type TrafficClass="read"|"write"|"auth"|"heavy";
export type ProxyMode="direct"|"loopback-proxy"|"vercel-edge";
export type RequestPlan={traffic:TrafficClass;bodyLimit:number;path:string};
export const kinds=["ip_all","ip_auth","ip_heavy","ip_write","global","actor_all","actor_heavy","tenant_all","tenant_heavy","console"] as const;
export type Header=string|string[]|undefined;
export class PerimeterFault extends Error{
  constructor(public status:number,public code:string,public retry=0){super(code)}
}
function reject(status:number,code:string):never{throw new PerimeterFault(status,code)}
const MiB=1024*1024,KiB=1024;
export function requestPlan(method:string,target:string):RequestPlan{
  if(!["GET","HEAD","POST","PATCH","OPTIONS"].includes(method))reject(405,"METODO");
  if(Buffer.byteLength(target)>8192)reject(414,"URL_LIMITE");
  const raw=target.split("?")[0];
  // Public contracts use static ASCII segments and identifiers. Reject aliases
  // rather than allowing an encoded path to evade classification.
  if(!/^\/api\/v1(?:\/[A-Za-z0-9._~-]+)*\/?$/i.test(raw)||raw.split("/").some(p=>p==="."||p===".."))
    reject(400,"URL_INVALIDA");
  const path=raw.toLowerCase().replace(/\/$/,"").slice("/api/v1".length)||"/";
  const write=method==="POST"||method==="PATCH";
  let traffic:TrafficClass=write?"write":"read",bodyLimit=write?256*KiB:0;
  if(write&&(/^\/(login|platform\/login|invitations\/accept|activation\/(key|recover))$/.test(path)||
    path.startsWith("/identity/")||path==="/platform/demonstrations")){
    traffic="auth";bodyLimit=16*KiB;
    if(path.startsWith("/identity/passkeys/"))bodyLimit=128*KiB;
    if(path.startsWith("/identity/security/"))bodyLimit=32*KiB;
    if(path==="/platform/demonstrations")bodyLimit=4*KiB;
  }else if(write&&/^\/orders\/[^/]+\/photos$/.test(path)){
    traffic="heavy";bodyLimit=6*MiB;
  }else if(write&&(path.startsWith("/imports/")||path==="/frota/operations"||path==="/frota/supplies"||path==="/platform"||path==="/activation"||path==="/frota/adjustments/preview"||path==="/frota/signals")){
    traffic="heavy";bodyLimit=["/platform","/activation","/frota/adjustments/preview","/frota/signals"].includes(path)?256*KiB:2*MiB;
  }else if(!write&&(/^\/(dashboard|reports|platform|analytics|audit|integrations)(\/|$)/.test(path)||
    path.startsWith("/exports/")||path.startsWith("/frota/intelligence")||["/frota/summary","/frota/cpk-basis","/frota/signals","/excel/reconciliation"].includes(path)||
    /^\/orders\/[^/]+\/(documents|photos)(\/|$)/.test(path)||path.startsWith("/frota/operations/photo/")||path.startsWith("/frota/supplies/proof/"))){
    traffic="heavy";
  }
  return {traffic,bodyLimit,path};
}
export function validatePayload(plan:RequestPlan,headers:Record<string,Header>){
  const length=headers["content-length"],encoding=headers["content-encoding"],transfer=headers["transfer-encoding"];
  if(encoding!==undefined&&(typeof encoding!=="string"||encoding.toLowerCase()!=="identity"))reject(415,"CODIFICACAO");
  if(length!==undefined&&(typeof length!=="string"||!/^\d{1,10}$/.test(length)))reject(400,"TAMANHO_INVALIDO");
  if(length!==undefined&&transfer!==undefined)reject(400,"TAMANHO_INVALIDO");
  if(transfer!==undefined&&(typeof transfer!=="string"||transfer.toLowerCase()!=="chunked"))reject(400,"TAMANHO_INVALIDO");
  const size=Number(length??0),hasBody=size>0||transfer!==undefined;
  if(hasBody&&!plan.bodyLimit)reject(400,"CORPO_INVALIDO");
  if(size>plan.bodyLimit)reject(413,"CORPO_LIMITE");
  if(hasBody){
    const type=headers["content-type"];
    if(typeof type!=="string"||!/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?$/i.test(type))reject(415,"TIPO_INVALIDO");
  }
  return hasBody;
}
function normalizeIp(value:string):string{
  if(value.includes("%")||!isIP(value))reject(400,"ORIGEM_REDE");
  if(isIP(value)===4)return value;
  // WHATWG URL canonicalizes zero compression and IPv4 mapped addresses.
  const canonical=new URL("http://["+value+"]/").hostname.slice(1,-1).toLowerCase();
  const [left,right]=canonical.split("::");
  const l=left?left.split(":"):[],r=right?right.split(":"):[];
  const words=right===undefined?l:[...l,...Array(8-l.length-r.length).fill("0"),...r];
  const n=words.map(w=>parseInt(w,16));
  if(n.length!==8||n.some(v=>!Number.isInteger(v)||v<0||v>65535))reject(400,"ORIGEM_REDE");
  if(n.slice(0,5).every(v=>v===0)&&n[5]===65535)return [n[6]>>>8,n[6]&255,n[7]>>>8,n[7]&255].join(".");
  // Aggregate IPv6 clients by /64, preventing address churn within one subnet.
  return n.slice(0,4).map(v=>v.toString(16)).join(":")+"::/64";
}
function loopback(ip:string){
  return ip==="::1"||ip==="127.0.0.1"||ip==="::ffff:127.0.0.1";
}
export function clientNetwork(mode:ProxyMode,socket:string|undefined,forwarded:Header){
  if(mode==="direct")return normalizeIp(socket||"");
  if(mode==="loopback-proxy"&&!loopback(socket||""))reject(400,"ORIGEM_REDE");
  if(typeof forwarded!=="string"||forwarded.trim()!==forwarded||forwarded.includes(","))reject(400,"ORIGEM_REDE");
  return normalizeIp(forwarded);
}
export function admissionSlot(key:Buffer,deployment:string,scope:string,value:string,shards=65536){
  if(key.length!==32||![64,65536].includes(shards))throw Error("Invalid admission key");
  return createHmac("sha256",key).update(JSON.stringify(["syswork:perimeter:v1",deployment,scope,value])).digest().readUInt16BE(0)%shards;
}
export function concurrencyGate(maximum=48,limits:Record<TrafficClass,number>={read:32,write:16,auth:8,heavy:6}){
  let active=0;const classes={read:0,write:0,auth:0,heavy:0};
  return {acquire(kind:TrafficClass){
    if(active>=maximum||classes[kind]>=limits[kind])return undefined;
    active++;classes[kind]++;
    let released=false;
    return ()=>{if(!released){released=true;active--;classes[kind]--}};
  }};
}
