// Offline verification does not connect to PostgreSQL or require a private key.
import {readFileSync} from "node:fs";
import {verifyCheckpoint} from "../packages/db/audit-checkpoint";
try{
  const path=process.argv[2],deployment=process.env.SYSWORK_AUDIT_DEPLOYMENT_ID,key=process.env.SYSWORK_AUDIT_PUBLIC_KEY_FILE;
  if(!path||!deployment||!key)throw Error("Missing input");
  const c=verifyCheckpoint(JSON.parse(readFileSync(path,"utf8")),deployment,readFileSync(key,"utf8"));
  console.log(JSON.stringify(c,null,2));
}catch{
  console.error("Checkpoint recusado: assinatura, identidade do ambiente ou formato inválido.");
  process.exitCode=1;
}
