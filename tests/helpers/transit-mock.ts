// TLS protocol simulator for tests, NOT a real Vault or production encryption
// implementation. It models context-bound AES-GCM, key versions and rewrap.
import {randomBytes,createCipheriv,createDecipheriv,createHmac} from "node:crypto";
import {createServer} from "node:https";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
export async function mockTransit(){
  const dir=mkdtempSync(join(tmpdir(),"sw-transit-"));
  const keyPath=join(dir,"tls.key"),caPath=join(dir,"tls.pem"),tokenPath=join(dir,"identity.token");
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-sha256","-nodes","-days","1",
    "-subj","/CN=localhost","-addext","subjectAltName=DNS:localhost,IP:127.0.0.1",
    "-keyout",keyPath,"-out",caPath],{stdio:"ignore"});
  let token=randomBytes(32).toString("hex"),version=1;
  writeFileSync(tokenPath,token,{mode:0o600});
  const keys=new Map<number,Buffer>([[1,randomBytes(32)]]);
  const calls:string[]=[];
  let fault:"redirect"|"unavailable"|"malformed"|"oversize"|null=null;
  const derive=(v:number,c:string)=>createHmac("sha256",keys.get(v)!).update(c).digest();
  function enc(plain:Buffer,c:string){
    const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",derive(version,c),iv);
    const body=Buffer.concat([iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
    return "vault:v"+version+":"+body.toString("base64");
  }
  function dec(box:string,c:string){
    const [,v,raw]=box.split(":"),body=Buffer.from(raw,"base64");
    const decipher=createDecipheriv("aes-256-gcm",derive(Number(v.slice(1)),c),body.subarray(0,12));
    decipher.setAuthTag(body.subarray(-16));
    return Buffer.concat([decipher.update(body.subarray(12,-16)),decipher.final()]);
  }
  const server=createServer({key:readFileSync(keyPath),cert:readFileSync(caPath)},async(req,res)=>{
    function response(status:number,data:unknown){
      res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(data));
    }
    try{
      if(req.headers["x-vault-token"]!==token){response(403,{});return}
      const operation=/^\/v1\/transit\/(encrypt|decrypt|rewrap)\/test-mfa$/.exec(req.url||"")?.[1];
      if(!operation||req.method!=="POST"){response(404,{});return}
      calls.push(operation);
      if(fault==="redirect"){res.writeHead(302,{location:"https://127.0.0.1:1/forbidden"});res.end();return}
      if(fault==="unavailable"){response(503,{});return}
      if(fault==="malformed"){response(200,{data:{ciphertext:"malformed",plaintext:"malformed"}});return}
      if(fault==="oversize"){response(200,{data:"x".repeat(10000)});return}
      const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
      const v=JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if(typeof v.context!=="string")throw Error("missing context");
      if(operation==="encrypt")response(200,{data:{ciphertext:enc(Buffer.from(v.plaintext,"base64"),v.context)}});
      else if(operation==="decrypt")response(200,{data:{plaintext:dec(v.ciphertext,v.context).toString("base64")}});
      else response(200,{data:{ciphertext:enc(dec(v.ciphertext,v.context),v.context)}});
    }catch{response(400,{errors:["test rejection"]})}
  });
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const env={
    SYSWORK_MFA_CRYPTO_MODE:"transit",
    SYSWORK_MFA_VAULT_URL:"https://127.0.0.1:"+(server.address() as AddressInfo).port,
    SYSWORK_MFA_VAULT_KEY:"test-mfa",SYSWORK_MFA_DEPLOYMENT_ID:"synthetic",
    SYSWORK_MFA_VAULT_TOKEN_FILE:tokenPath,SYSWORK_MFA_VAULT_CA_FILE:caPath,
    SYSWORK_MFA_KEY:"",
  };
  return {env,calls,rotate(){keys.set(++version,randomBytes(32));return version},
    rotateToken(){token=randomBytes(32).toString("hex");writeFileSync(tokenPath,token,{mode:0o600})},
    fault(value:typeof fault){fault=value},
    async close(){server.closeAllConnections();server.close();await once(server,"close");rmSync(dir,{recursive:true,force:true})}};
}
