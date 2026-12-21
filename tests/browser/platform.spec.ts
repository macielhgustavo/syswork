import { test, expect } from "@playwright/test";
import { checkViewports } from "./viewport";
import AxeBuilder from "@axe-core/playwright";

test("Console · cadastrar faixa, convidar e importar em uma nova transportadora", async ({
  page,
  browser,
}) => {
  const lead = await page.request.post("/api/v1/platform/demonstrations", {
    headers: { "x-syswork-request": "1" },
    data: {
      subject: "Contato comercial",
      contact: "Operação",
      company: "Validação Comercial",
      email: "piloto@test.example",
      fleet: "1–10",
      website: "",
      consent: true,
    },
  });
  expect(lead.status()).toBe(201);
  await page.goto("/plataforma");
  await page.getByLabel("E-mail interno").fill("owner@test.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await page
    .getByLabel("Código de uso único")
    .fill(process.env.TEST_OPERATOR_CODE!);
  await page.getByRole("button", { name: "Acessar console" }).click();
  await page.getByRole("button",{name:"Operação",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Saúde da operação"})).toBeVisible();
  await expect(page.getByText(/sem política aprovada · expurgo inativo/)).toBeVisible();
  await page.getByRole("button", { name: "Comercial", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "Validação Comercial" }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "Planos" })
    .click();
  await page.getByLabel("Nome da faixa").fill("Piloto");
  await page.getByLabel("Veículos ativos").fill("50");
  await page.getByLabel("Avaliação em dias").fill("30");
  await page.getByRole("button", { name: "Salvar versão" }).click();
  await expect(page.getByText("Piloto · v1")).toBeVisible();
  await page.getByRole("button", { name: "Transportadoras" }).click();
  await page.getByLabel("Razão social").fill("Transportes Serra Norte");
  await page.getByLabel("Identificador").fill("serra-norte");
  await page.getByLabel("Primeira filial").fill("Ponta Grossa");
  const email = "serra@piloto.example";
  await page.getByLabel("E-mail do responsável").fill(email);
  await page.getByRole("button", { name: "Criar e gerar convite" }).click();
  const url = await page.getByLabel(/Convite pessoal/).inputValue();
  await page.getByRole("button", { name: "Ocultar" }).click();
  await page.getByText("Alterar contrato").click();
  await page.evaluate(() => document.fonts.ready);
  const capture = async (name: string, p = page) => {
    if (process.env.SYSWORK_SHOTS)
      await p.screenshot({
        path: process.env.SYSWORK_SHOTS + "/" + name + ".png",
        fullPage: true,
      });
  };
  await capture("console");
  await checkViewports(page, "console");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await capture("console-mobile");
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    axe.violations.map((x) => [
      x.id,
      x.nodes[0].html,
      x.nodes[0].failureSummary,
    ]),
  ).toEqual([]);
  const customer = await browser.newPage({ baseURL: process.env.APP_ORIGIN });
  await customer.goto(url);
  await customer.getByLabel("Seu nome").fill("Equipe Serra Norte");
  await customer
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await customer.getByRole("button", { name: "Aceitar convite" }).click();
  await customer.getByLabel("E-mail").fill(email);
  await customer
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await customer.getByRole("button", { name: "Entrar", exact: true }).click();
  await customer.getByRole("link", { name: "Primeiros passos" }).click();
  await customer
    .locator("textarea")
    .fill("SRN1A04;cavalo_6x2;100000;Marca;Série 04");
  await customer.getByRole("button", { name: "Validar lote" }).click();
  await customer.getByRole("button", { name: "Confirmar importação" }).click();
  await expect(customer.getByText(/1 de 50 veículos/)).toBeVisible();
  await customer.getByLabel("Tipo de lote").selectOption("tires");
  await customer
    .locator("textarea")
    .fill("SR-101;Michelin;X Multi Z;295/80 R22.5;2000,00");
  await customer.getByRole("button", { name: "Validar lote" }).click();
  await customer.getByRole("button", { name: "Confirmar importação" }).click();
  await expect(customer.getByText(/Pneus \(1\)/)).toBeVisible();
  await capture("ativacao", customer);
  await customer.close();
});
