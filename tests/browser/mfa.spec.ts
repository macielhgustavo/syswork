import { test, expect } from "@playwright/test";
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { TOTP } from "otpauth";

test("MFA na web: cadastrar, salvar recuperação, sair e autenticar com segundo fator",async({page})=>{
  // Dedicated synthetic account; never activate MFA on a shared pilot account.
  const dbUrl=process.env.DATABASE_ADMIN_URL!;
  expect(new URL(dbUrl).pathname).toMatch(/^\/sw_test_[a-f0-9]{32}$/);
  const email="mfa-ui-"+randomUUID()+"@test.example", actor=randomUUID();
  const admin=new Client({connectionString:dbUrl});
  await admin.connect();
  try{
    await admin.query("insert into accounts(id,email,name,password) select $1,$2,'Teste MFA web',password from accounts where email='admin@rotaazul.example'",[actor,email]);
    await admin.query("insert into memberships(actor,tenant,branch,role) select $1,m.tenant,m.branch,'admin' from memberships m join accounts a on m.actor=a.id where a.email='admin@rotaazul.example' limit 1",[actor]);
  }finally{await admin.end()}
  const signIn=async()=>{
    await page.getByLabel("E-mail",{exact:true}).fill(email);
    await page.getByLabel("Senha",{exact:true}).fill(process.env.DEMO_PASSWORD!);
    await page.getByRole("button",{name:"Entrar",exact:true}).click();
  };
  await page.goto("/");
  await signIn();
  await expect(page.getByRole("navigation",{name:"Navegação principal"})).toBeVisible();
  await page.goto("/#/seguranca");
  const enroll=page.getByRole("button",{name:"Configurar autenticador",exact:true});
  await expect(enroll).toBeVisible();
  const mfaPanel=page.getByRole("heading",{name:"Autenticação em duas etapas",exact:true}).locator("..");
  await mfaPanel.getByLabel("Senha atual",{exact:true}).fill(process.env.DEMO_PASSWORD!);
  await enroll.click();
  const secret=await page.getByLabel("Chave do autenticador",{exact:true}).inputValue();
  const codes=(await page.getByLabel("Códigos de recuperação",{exact:true}).inputValue()).split("\n");
  expect(codes).toHaveLength(8);
  const activate=page.getByRole("button",{name:"Ativar e encerrar todas as sessões"});
  await expect(activate).toBeDisabled();
  await page.getByLabel("Guardei os códigos de recuperação").check();
  await page.getByLabel("Código atual do autenticador").fill(new TOTP({secret}).generate());
  await activate.click();
  await expect(page.getByRole("heading",{name:"Entrar no Syswork"})).toBeVisible();
  await signIn();
  await page.getByLabel("Código do autenticador ou de recuperação").fill(codes[0]);
  await page.getByRole("button",{name:"Entrar",exact:true}).click();
  await expect(page.getByRole("navigation",{name:"Navegação principal"})).toBeVisible();
});
