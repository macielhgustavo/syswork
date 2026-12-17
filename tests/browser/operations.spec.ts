import { test, expect, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
async function login(browser: Browser, user: string) {
  const page = await browser.newPage({
    baseURL: process.env.APP_ORIGIN,
    viewport: { width: 1400, height: 1000 },
  });
  await page.goto("/");
  await page.getByLabel("E-mail").fill(user + "@rotaazul.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await button(page, "Entrar");
  await expect(page.getByRole("navigation",{name:"Navegação principal"})).toBeVisible();
  return page;
}
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
const go = (p: Page, name: string) =>
  p.getByRole("navigation").getByRole("link", { name, exact: true }).click();
async function capture(p: Page, name: string) {
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  await p.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  if (process.env.SYSWORK_CAPTURE)
    await p.screenshot({
      path: "/tmp/" + name + ".png",
      fullPage: true,
      animations: "disabled",
    });
}
test("Viagem · equipe, pré-viagem offline, ocorrência e liberação com custo", async ({
  browser,
}) => {
  test.setTimeout(160000);
  const m = await login(browser, "gestor");
  await go(m, "Motoristas");
  await m.getByText("Novo motorista", { exact: true }).click();
  await m.getByLabel("Nome completo").fill("Davi Rocha");
  await m.getByLabel("Conta de acesso").selectOption({ label: "Davi Rocha" });
  await m.getByLabel("Número da CNH").fill("00000000012");
  await m.getByLabel("Vencimento da CNH").fill("2030-01-02");
  await button(m, "Salvar motorista");
  const selector = m.locator("select[name=vehicle]");
  const plate = await selector.locator("option").nth(1).innerText();
  await selector.selectOption({ index: 1 });
  await button(m, "Atribuir veículo");
  await expect(m.getByText("Encerrar vínculo")).toBeVisible();
  await capture(m, "motoristas");
  await go(m, "Inspeções");
  await button(m, "Novo modelo");
  await m.getByLabel("Nome do modelo").fill("Saída do pátio");
  await m.getByLabel("Pergunta").fill("Faróis em funcionamento?");
  await m.getByLabel("Criticidade da falha").selectOption("critica");
  await button(m, "Publicar versão");
  await expect(m.getByText("A realizar · 1")).toBeVisible();
  const driver = await login(browser, "motorista");
  await expect(driver.getByText("A realizar · 1")).toBeVisible();
  await driver.setViewportSize({ width: 375, height: 810 });
  await driver.context().setOffline(true);
  await driver.reload();
  await driver.getByRole("button", { name: /Saída do pátio/ }).click();
  await driver.getByLabel("Faróis em funcionamento?").selectOption("no");
  await driver
    .getByLabel("Problema mecânico adicional")
    .fill("Lâmpada direita apagada");
  await driver.context().setOffline(false);
  await expect(driver.getByText("Atualizar", { exact: true })).toBeEnabled();
  await driver.context().setOffline(true);
  await expect(driver.getByText("Sem rede", { exact: true })).toBeVisible();
  await expect(driver.getByLabel("Problema mecânico adicional")).toHaveValue(
    "Lâmpada direita apagada",
  );
  await driver.locator("input[type=file]").setInputFiles({
    name: "teste.png",
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 20, height: 20, channels: 3, background: "navy" },
    })
      .png()
      .toBuffer(),
  });
  await expect(driver.getByText(/As inspeções ficam na fila/)).toBeVisible();
  await capture(driver, "inspecao-mobile");
  await button(driver, "Registrar inspeção");
  await expect(driver.getByText("Fila local · 1")).toBeVisible();
  const protectedEntry = await driver.evaluate(async () => {
    const open = indexedDB.open("syswork-piloto-v1");
    const db = await new Promise<IDBDatabase>((ok, fail) => {
      open.onsuccess = () => ok(open.result);
      open.onerror = () => fail(open.error);
    });
    const request = db.transaction("queue").objectStore("queue").getAll();
    const rows = await new Promise<any[]>((ok, fail) => {
      request.onsuccess = () => ok(request.result);
      request.onerror = () => fail(request.error);
    });
    db.close();
    const entry = rows.find((x) => x.body.kind === "check");
    return (
      !!entry.sealed.bytes.byteLength &&
      !entry.sealed.key.extractable &&
      !entry.body.answers &&
      !entry.body.photo &&
      !entry.body.issue
    );
  });
  expect(protectedEntry).toBe(true);
  await driver.reload();
  await expect(driver.getByText("Fila local · 1")).toBeVisible();
  await driver.context().setOffline(false);
  await expect(driver.getByText("Fila local · 1")).toHaveCount(0);
  await expect(driver.locator("details.opRecord")).toHaveCount(1);
  await button(m, "Atualizar");
  await m.locator("summary").first().click();
  await button(m, "Ver foto privada");
  await expect(m.locator(".opPhoto")).toBeVisible();
  await m.getByLabel("Parecer").fill("Confirmado. Encaminhar para reparo.");
  await button(m, "Confirmar revisão");
  await expect(m.getByText(/· aprovada/)).toBeVisible();
  await go(m, "Manutenção");
  await m.getByLabel("Responsável").selectOption({ label: "Sara Freitas" });
  await button(m, "Atribuir responsável");
  await expect(m.getByText("Registrar entrada")).toBeVisible();
  await capture(m, "manutencao");
  const tech = await login(browser, "manutencao");
  await button(tech, "Registrar entrada");
  await button(tech, "Iniciar execução");
  await tech
    .getByLabel("Relato técnico")
    .fill("Lâmpada substituída e testada.");
  await button(tech, "Enviar para revisão");
  await expect(tech.getByText(/Serviço executado/)).toBeVisible();
  await expect(tech.locator("main")).not.toContainText("R$");
  await button(m, "Atualizar");
  await expect(m.getByText("Concluir manutenção")).toBeVisible();
  await m.getByText("Adicionar custo").click();
  await m.getByLabel("Descrição do custo").fill("Lâmpada");
  await m.getByLabel("Valor unitário").fill("55.25");
  await button(m, "Lançar custo");
  await expect(m.locator(".opDetail h3")).toContainText("55,25");
  await m.locator("button.theme").click();
  await m.setViewportSize({ width: 375, height: 810 });
  await capture(m, "ordem-mobile");
  await button(m, "Concluir manutenção");
  await expect(m.getByText(/Sem bloqueio de manutenção/)).toBeVisible();
  await m.setViewportSize({ width: 1400, height: 1000 });
  await m.getByText("Preventivas", { exact: true }).click();
  await m.getByLabel("Nome do serviço").fill("Revisão elétrica");
  await button(m, "Cadastrar serviço");
  await m.locator("select[name=vehicle]").selectOption({ label: plate });
  await m.getByLabel("Intervalo (dias)").fill("5");
  await button(m, "Criar plano");
  await expect(m.getByText("Próxima", { exact: true })).toBeVisible();
  await capture(m, "preventivas");
  await go(m, "Central");
  await expect(m.locator(".pulse")).toContainText("55,25");
  await m.getByText("Últimas manutenções concluídas").click();
  await expect(m.locator(".pulse details a")).toContainText(plate);
  await capture(m, "operacao");
  await m.locator(".pulse details a").click();
  await expect(m.getByText(/Sem bloqueio de manutenção/)).toBeVisible();
  await Promise.all([tech.close(), m.close(), driver.close()]);
});
