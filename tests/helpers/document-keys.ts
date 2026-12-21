import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {randomBytes} from "node:crypto";
export function documentKeys(legacy=process.env.PHOTO_SIGNING_KEY||randomBytes(32).toString("hex")){
  const dir=mkdtempSync(join(tmpdir(),"syswork-doc-test-"));
  const purposes=["PHOTO","CNH_ENCRYPTION","CNH_INDEX"] as const;
  const keys=Object.fromEntries(purposes.map(p=>[p,{k1:randomBytes(32).toString("hex"),k2:randomBytes(32).toString("hex")}])) as Record<typeof purposes[number],{k1:string;k2:string}>;
  const env=(mode:"transition"|"strict",active:"k1"|"k2"="k1",retain=true)=>{
    const e:Partial<NodeJS.ProcessEnv>={SYSWORK_DOCUMENT_CRYPTO_MODE:mode,SYSWORK_DOCUMENT_DEPLOYMENT_ID:"synthetic-test",PHOTO_SIGNING_KEY:mode==="transition"?legacy:""};
    for(const p of purposes){
      const file=join(dir,p);
      writeFileSync(file,JSON.stringify({active,keys:retain?keys[p]:{[active]:keys[p][active]}}),{mode:0o600});
      e["SYSWORK_"+p+"_KEYS_FILE"]=file;
    }
    return e;
  };
  return {dir,legacy,keys,env,close:()=>rmSync(dir,{recursive:true,force:true})};
}
