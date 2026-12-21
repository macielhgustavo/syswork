import { test, expect } from "@playwright/test";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { TOTP } from "otpauth";

test("Passkeys web: cadastro e login com autenticador virtual Chromium",async({page})=>{
  const dbUrl=process.env.DATABASE_ADMIN_URL!;
  expect(new URL(dbUrl).pathname).toMatch(/^\/sw_test_[a-f0-9]{32}$/);
  const email="pk-ui-"+randomUUID()+"@test.example",actor=randomUUID(),tenant=randomUUID(),branch=randomUUID();
  const admin=new Client({connectionString:dbUrl});
  await admin.connect();
  try{
    await admin.query("insert into accounts(id,email,name,password) select $1,$2,'Teste passkey web',password from accounts where email='admin@aurora.example'",[actor,email]);
    await admin.query("insert into organizations(id,name,slug) values($1,'Isolated PK browser',$2)",[tenant,"pk-ui-"+tenant]);
    await admin.query("insert into branches(id,tenant,name) values($1,$2,'Isolated')",[branch,tenant]);
    await admin.query("insert into memberships(actor,tenant,branch,role) values($1,$2,$3,'admin')",[actor,tenant,branch]);
  }finally{await admin.end()}
  const origin=process.env.SYSWORK_WEBAUTHN_ORIGIN!;
  const signIn=async()=>{
    await page.getByLabel("E-mail",{exact:true}).fill(email);
    await page.getByLabel("Senha",{exact:true}).fill(process.env.DEMO_PASSWORD!);
    await page.getByRole("button",{name:"Entrar",exact:true}).click();
  };
  const nav=page.getByRole("navigation",{name:"Navegação principal"});
  await page.goto(origin);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator",{options:{
    protocol:"ctap2",transport:"internal",hasResidentKey:true,hasUserVerification:true,
    isUserVerified:true,automaticPresenceSimulation:true,
  }});
  await signIn();
  await expect(nav).toBeVisible();
  await page.goto(origin+"/#/seguranca");
  const mfaPanel=page.getByRole("heading",{name:"Autenticação em duas etapas",exact:true}).locator("..");
  await mfaPanel.getByLabel("Senha atual",{exact:true}).fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button",{name:"Configurar autenticador",exact:true}).click();
  const secret=await page.getByLabel("Chave do autenticador",{exact:true}).inputValue();
  const codes=(await page.getByLabel("Códigos de recuperação",{exact:true}).inputValue()).split("\n");
  expect(codes).toHaveLength(8);
  await page.getByLabel("Guardei os códigos de recuperação").check();
  await page.getByLabel("Código atual do autenticador").fill(new TOTP({secret}).generate());
  await page.getByRole("button",{name:"Ativar e encerrar todas as sessões"}).click();
  await expect(page.getByRole("heading",{name:"Entrar no Syswork"})).toBeVisible();
  await signIn();
  await page.getByLabel("Código do autenticador ou de recuperação").fill(codes[0]);
  await page.getByRole("button",{name:"Entrar",exact:true}).click();
  await expect(nav).toBeVisible();
  await page.goto(origin+"/#/seguranca");
  await page.getByRole("button",{name:"Adicionar chave de acesso"}).click();
  await page.getByLabel("Nome da chave").fill("Chave virtual");
  await page.getByLabel("Senha atual da conta").fill(process.env.DEMO_PASSWORD!);
  await page.getByLabel("Código novo ou de recuperação").fill(codes[1]);
  await page.getByRole("button",{name:"Cadastrar chave"}).click();
  await expect(page.getByText(/Chave virtual/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Revogar chave"})).toBeVisible();
  // Logout by clearing the browser session locally; the authenticator stays registered.
  await page.context().clearCookies();
  await page.goto(origin);
  await expect(page.getByRole("heading",{name:"Entrar no Syswork"})).toBeVisible();
  await signIn();
  await page.getByRole("button",{name:"Entrar com chave de acesso"}).click();
  await expect(nav).toBeVisible();
});
