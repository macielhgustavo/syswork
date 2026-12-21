// Run from an independent verifier, with a separately provisioned read-only
// connection. Stdout is metadata only; keep checkpoints in external WORM storage.
import {readFileSync} from "node:fs";
import {readAuditCheckpoint} from "../packages/db/audit-reader";
import {checkpointSchema,signCheckpoint,verifyCheckpoint} from "../packages/db/audit-checkpoint";
async function main(){
const url=process.env.SYSWORK_AUDIT_READER_URL;
const deployment=process.env.SYSWORK_AUDIT_DEPLOYMENT_ID;
const privateFile=process.env.SYSWORK_AUDIT_SIGNING_KEY_FILE,publicFile=process.env.SYSWORK_AUDIT_PUBLIC_KEY_FILE;
const signed=Boolean(deployment||privateFile||publicFile);
if(signed&&!(deployment&&privateFile&&publicFile))throw Error("Signed mode requires deployment and separately pinned keys.");
const publicPem=signed?readFileSync(publicFile!,"utf8"):"";

const path=process.argv[2];
const raw:unknown=path?JSON.parse(readFileSync(path,"utf8")):undefined;
const previous=path?(signed?verifyCheckpoint(raw,deployment!,publicPem):checkpointSchema.parse(raw)):undefined;
const checkpoint=await readAuditCheckpoint(url,previous);
if(signed){
  const envelope=signCheckpoint(checkpoint,deployment!,readFileSync(privateFile!,"utf8"));
  verifyCheckpoint(envelope,deployment!,publicPem);
  console.log(JSON.stringify(envelope,null,2));
}else console.log(JSON.stringify(checkpoint,null,2));
}
main().catch(()=>{console.error("Verificação independente falhou; confira configuração, permissões e integridade sem divulgar detalhes da conexão.");process.exitCode=1});
