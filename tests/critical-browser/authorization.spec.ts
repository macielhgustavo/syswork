import {test,expect,type Page} from "@playwright/test";
import {Client} from "pg";
import {randomUUID,createHash} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";
import {TOTP} from "otpauth";
import {newFactor,newRecoveryCodes,sealFactor} from "../../apps/api/src/mfa";
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
test("dupla autorização e recuperação assistida na interface web",async({page,browser})=>{
 const dbUrl=process.env.DATABASE_ADMIN_URL!;expect(new URL(dbUrl).pathname).toMatch(/^\/sw_test_[a-f0-9]{32}$/);
 const db=new Client({connectionString:dbUrl});await db.connect();
 const tenant=randomUUID(),branch=randomUUID(),pw=process.env.DEMO_PASSWORD!;
 async function account(name:string){
  const actor=randomUUID(),member=randomUUID(),email="ui-sec-"+actor+"@test.example",version=randomUUID(),secret=newFactor(),codes=newRecoveryCodes();
  await db.query("insert into accounts(id,email,name,password) select $1,$2,$3,password from accounts where email='admin@aurora.example'",[actor,email,name]);
  await db.query("insert into memberships(id,tenant,branch,actor,role) values($1,$2,$3,$4,'admin')",[member,tenant,branch,actor]);
  await db.query("insert into account_mfa(actor,version,secret_box,enabled_at,last_step,recovery_digests) values($1,$2,$3,now(),0,$4)",[actor,version,await sealFactor(secret,actor,version),codes.map(digest)]);
  return {member,email,secret,codes};
 }
 const members=await (async()=>{try{
  await db.query("insert into organizations(id,name,slug) values($1,'Critical UI',$2)",[tenant,"ui-sec-"+tenant]);
  await db.query("insert into branches(id,tenant,name) values($1,$2,'Principal')",[branch,tenant]);
  return [await account("Iniciador UI"),await account("Revisor UI"),await account("Titular UI")];
 }finally{await db.end()}})();
 const [maker,reviewer,target]=members;
 const other=await browser.newContext({baseURL:process.env.APP_ORIGIN}),reviewPage=await other.newPage();
 const targetContext=await browser.newContext({baseURL:process.env.APP_ORIGIN}),targetPage=await targetContext.newPage();
 const nav=(p:Page)=>p.getByRole("navigation",{name:"Navegação principal"});
 const passwordLogin=async(p:Page,u:typeof maker)=>{
  await p.goto("/");
  await p.getByLabel("E-mail",{exact:true}).fill(u.email);
  await p.getByLabel("Senha",{exact:true}).fill(pw);
  await p.getByRole("button",{name:"Entrar",exact:true}).click();
  await expect(p.getByLabel("Código do autenticador ou de recuperação")).toBeVisible();
 };
 const login=async(p:Page,u:typeof maker)=>{
  await passwordLogin(p,u);
  await p.getByLabel("Código do autenticador ou de recuperação").fill(u.codes[0]);
  await p.getByRole("button",{name:"Entrar",exact:true}).click();await expect(nav(p)).toBeVisible();
 };
 const proof=async(p:Page,u:typeof maker,offset:number)=>{
  await p.getByLabel("Confirmar senha",{exact:true}).fill(pw);
  // The previous accepted TOTP step expires at the next boundary. Generate
  // it with enough time for the UI, bcrypt, and a cold serverless request.
  // Do not relax the real API's acceptance window or replay protection.
  const remaining=30000-Date.now()%30000;
  if(offset===-1&&remaining<6000)await wait(remaining+100);
  await p.getByLabel("Novo código do autenticador",{exact:true}).fill(new TOTP({secret:u.secret}).generate({timestamp:(Math.floor(Date.now()/30000)+offset)*30000}));
 };
 try{
  await login(page,maker);await login(reviewPage,reviewer);
  await page.goto("/#/members");
  await page.getByRole("button",{name:"Convidar pessoa"}).click();
  await page.getByLabel("E-mail",{exact:true}).fill("permission-"+randomUUID()+"@test.example");
  await page.getByRole("combobox",{name:"Função",exact:true}).selectOption("tecnico");
  await page.getByRole("button",{name:"Gerar convite"}).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await proof(page,maker,-1);
  await page.getByRole("button",{name:"Enviar para aprovação"}).click();
  await expect(page.getByRole("heading",{name:"Autorizações críticas"})).toBeVisible();
  await expect(page.getByText("Aguardando revisão",{exact:false})).toBeVisible();
  await reviewPage.goto("/#/seguranca");
  await reviewPage.getByRole("button",{name:"Revisar e aprovar"}).click();
  await proof(reviewPage,reviewer,-1);
  await reviewPage.getByRole("button",{name:"Confirmar aprovação"}).click();
  await expect(reviewPage.getByText("Iniciador UI · Aprovada")).toBeVisible();
  await page.getByRole("button",{name:"Atualizar autorizações"}).click();
  await page.getByRole("button",{name:"Executar operação aprovada"}).click();
  await expect(page.getByLabel("Link de convite",{exact:true})).toBeVisible();
  await expect(page.getByLabel("Link de convite",{exact:true})).toHaveValue(/#\/convite\?token=/);
  await page.getByRole("button",{name:"Ocultar",exact:true}).click();

  await page.getByRole("button",{name:"Solicitar recuperação de autenticador"}).click();
  await page.getByRole("combobox",{name:"Titular",exact:true}).selectOption(target.member);
  await page.getByLabel("Protocolo da verificação").fill("CASE-UI-2026");
  await page.getByLabel("Comprovante da notificação").fill("NOTICE-UI-2026");
  await proof(page,maker,0);
  await page.getByRole("button",{name:"Solicitar recuperação",exact:true}).click();
  await expect(page.getByText("Iniciador UI · Aguardando revisão")).toBeVisible();
  await reviewPage.getByRole("button",{name:"Atualizar autorizações"}).click();
  await reviewPage.getByRole("button",{name:"Revisar e aprovar"}).click();
  await proof(reviewPage,reviewer,0);
  await reviewPage.getByRole("button",{name:"Confirmar aprovação"}).click();
  await expect(reviewPage.getByText("Iniciador UI · Aprovada",{exact:true})).toBeVisible();
  const recovery=page.getByRole("button",{name:"Emitir chave assistida"});
  await page.getByRole("button",{name:"Atualizar autorizações"}).click();
  await recovery.click();
  await proof(page,maker,1);await page.getByRole("button",{name:"Emitir chave de uso único"}).click();
  const key=await page.getByLabel(/Chave assistida \(10 minutos/).inputValue();
  expect(key).toMatch(/^[a-f0-9]{64}$/);
  await passwordLogin(targetPage,target);
  await targetPage.getByRole("button",{name:"Perdi meu autenticador"}).click();
  await targetPage.getByLabel("E-mail",{exact:true}).fill(target.email);
  await targetPage.getByLabel("Senha atual",{exact:true}).fill(pw);
  await targetPage.getByLabel("Chave assistida",{exact:true}).fill(key);
  await targetPage.getByRole("button",{name:"Preparar novo autenticador"}).click();
  const secret=await targetPage.getByLabel("Nova chave do autenticador").inputValue();
  const codes=(await targetPage.getByLabel("Novos códigos de recuperação").inputValue()).split("\n");
  expect(codes).toHaveLength(8);
  await targetPage.getByLabel("Guardei os novos códigos").check();
  await targetPage.getByLabel("E-mail",{exact:true}).fill(target.email);
  await targetPage.getByLabel("Senha atual",{exact:true}).fill(pw);
  await targetPage.getByLabel("Chave assistida",{exact:true}).fill(key);
  await targetPage.getByLabel("Código do novo autenticador").fill(new TOTP({secret}).generate());
  await targetPage.getByRole("button",{name:"Confirmar substituição"}).click();
  await expect(targetPage.getByRole("status")).toContainText("Autenticador substituído");
  await targetPage.getByRole("button",{name:"Voltar ao login"}).click();
  await passwordLogin(targetPage,target);
  await targetPage.getByLabel("Código do autenticador ou de recuperação").fill(codes[0]);
  await targetPage.getByRole("button",{name:"Entrar",exact:true}).click();
  await expect(nav(targetPage)).toBeVisible();
 }finally{await other.close();await targetContext.close()}
});
