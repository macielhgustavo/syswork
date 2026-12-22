import {readFileSync,statSync} from "node:fs";
import {isAbsolute} from "node:path";
import {assertPerimeterRole,deployment,perimeterPool} from "../packages/security/perimeter-db";
import {evaluatePerimeter,validateSnapshot} from "../packages/security/perimeter-monitor";
async function main(){
  const mode=process.argv[2],file=process.argv[3];
  if(!["snapshot","check"].includes(mode)||process.argv.length!==(mode==="check"?4:3))throw Error("Invalid mode");
  const env=process.env;
  if(env.SYSWORK_PERIMETER_DB_URL||env.SYSWORK_PERIMETER_KEY_FILE||["OPERATION","IDENTITY","CONSOLE","WORKER","LEAD"].some(s=>env["SYSWORK_"+s+"_DB_URL"]))throw Error("Mixed credentials");
  const target={deployment:deployment(env),database:env.SYSWORK_DB_NAME||""};
  const pool=perimeterPool("perimeter_monitor");
  try{
    await assertPerimeterRole(pool,"perimeter_monitor");
    const rows=(await pool.query("select * from perimeter_snapshot()")).rows;
    const stamp=rows[0]?.observed_at;
    if(!(stamp instanceof Date)||rows.some(r=>!(r.observed_at instanceof Date)||r.observed_at.getTime()!==stamp.getTime()))throw Error("Invalid snapshot timestamp");
    const snapshot=validateSnapshot({version:1,...target,capturedAt:stamp.toISOString(),counts:rows},target);
    if(mode==="snapshot"){console.log(JSON.stringify(snapshot));return}
    if(!file||!isAbsolute(file))throw Error("Invalid baseline");
    const stat=statSync(file);
    if(!stat.isFile()||stat.size>32768||(stat.mode&0o077)!==0)throw Error("Unsafe baseline");
    const previous=validateSnapshot(JSON.parse(readFileSync(file,"utf8")),target);
    const alerts=evaluatePerimeter(previous,snapshot);
    console.log(JSON.stringify({event:"perimeter.monitor",alerts,next:snapshot}));
    if(alerts.length)process.exitCode=2;
  }finally{await pool.end()}
}
main().catch(()=>{console.error(JSON.stringify({event:"perimeter.monitor_failure",severity:"critical"}));process.exitCode=1});
