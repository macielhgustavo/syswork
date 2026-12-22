import {kinds} from "./perimeter-policy";
type Kind=typeof kinds[number];
export type Counter={kind:Kind;accepted:string;rejected:string;slots:number};
export type Snapshot={version:1;deployment:string;database:string;capturedAt:string;counts:Counter[]};
const count=(s:unknown):s is string=>typeof s==="string"&&/^\d{1,26}$/.test(s);
const date=(s:unknown)=>typeof s==="string"&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
export function validateSnapshot(input:unknown,target:{deployment:string;database:string}):Snapshot{
  if(!input||typeof input!=="object")throw Error("Invalid snapshot");
  const s=input as Snapshot;
  if(s.version!==1||s.deployment!==target.deployment||s.database!==target.database||!date(s.capturedAt)||
    !Array.isArray(s.counts)||s.counts.length!==kinds.length)throw Error("Invalid snapshot");
  const seen=new Set<Kind>();
  const counts=s.counts.map(row=>{
    if(!row||!kinds.includes(row.kind)||seen.has(row.kind)||!count(row.accepted)||!count(row.rejected)||
      !Number.isInteger(row.slots)||row.slots<0||row.slots>(row.kind==="global"?64:65536))throw Error("Invalid counter");
    seen.add(row.kind);
    return {kind:row.kind,accepted:row.accepted,rejected:row.rejected,slots:row.slots};
  });
  return {version:1,deployment:s.deployment,database:s.database,capturedAt:s.capturedAt,counts};
}
export function evaluatePerimeter(previous:Snapshot,current:Snapshot,now=Date.now()){
  previous=validateSnapshot(previous,current);current=validateSnapshot(current,previous);
  const interval=Date.parse(current.capturedAt)-Date.parse(previous.capturedAt);
  if(interval<10000||interval>900000||Math.abs(now-Date.parse(current.capturedAt))>120000)throw Error("Stale or unordered snapshot");
  const alerts:{code:string;kind:Kind}[]=[];
  for(const c of current.counts){
    const p=previous.counts.find(row=>row.kind===c.kind)!;
    const accepted=BigInt(c.accepted)-BigInt(p.accepted),rejected=BigInt(c.rejected)-BigInt(p.rejected);
    if(accepted<0n||rejected<0n||c.slots<p.slots){alerts.push({code:"COUNTER_REGRESSION",kind:c.kind});continue}
    if(rejected>=100n||(rejected>=20n&&rejected*5n>=accepted+rejected)||(c.kind==="ip_auth"&&rejected>=10n))
      alerts.push({code:"ABUSE_THRESHOLD",kind:c.kind});
  }
  return alerts;
}
