import { test, expect, type Page } from "@playwright/test";
async function enter(p: Page, role: string) {
  await p.goto("/");
  await p.getByLabel("E-mail").fill(role + "@rotaazul.example");
  await p.getByLabel("Senha", { exact: true }).fill(process.env.DEMO_PASSWORD!);
  await p.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(p.locator(".depthPlot")).toBeVisible();
}
test("Overdrive · da placa ao histórico, retorno, filtros e permissões", async ({
  page,
  browser,
}) => {
  await enter(page, "gestor");
  await page.getByRole("link", { name: /Pneus em atenção/ }).click();
  await expect(page.getByLabel("Condição do pneu")).toHaveValue("atencao");
  await expect(
    page.getByRole("button", { name: /Somente montados/ }),
  ).toBeVisible();
  await page.goBack();
  await page.locator(".locator a").filter({ hasText: "Ver mapa" }).click();
  await page.locator(".slot").filter({ hasText: "TX-0103" }).click();
  await page.getByLabel("Modo de diagnóstico").selectOption("Pressão");
  await page.getByRole("link", { name: "Abrir pneu", exact: true }).click();
  await expect(page.locator(".passport")).toContainText("Pressão");
  await page.goBack();
  await expect(page.locator("#slotDetail")).toContainText("TX-0103");
  await expect(page.getByLabel("Modo de diagnóstico")).toHaveValue("Pressão");
  await page.getByRole("link", { name: "Ordens da placa" }).click();
  await expect(page.getByLabel("Buscar placa ou serviço")).toHaveValue(
    "rta1b23",
  );
  const operator = await browser.newPage({ baseURL: process.env.APP_ORIGIN });
  await enter(operator, "borracheiro");
  await operator.locator(".locator a").filter({ hasText: "Ver mapa" }).click();
  await expect(operator.locator(".slot").first()).toBeVisible();
  await expect(operator.locator(".odFuel,.odMaintenance")).toHaveCount(0);
  await operator.close();
});
test("Overdrive · comparar sem movimentar, conferir leitura no servidor", async ({
  page,
}) => {
  await enter(page, "gestor");
  await page.locator(".odCompare").filter({ hasText: "2DI × 2EE" }).click();
  await expect(page.locator(".sigCompare")).toContainText("TX-0105");
  await expect(page.locator(".sigCompare")).toContainText("TX-0103");
  await page.getByRole("link", { name: /Aferir 2DI/ }).click();
  await expect(page.getByRole("heading", { name: "TX-0105" })).toBeVisible();
  for (const [name, value] of Object.entries({
    ext: "1.4",
    center: "1.6",
    int: "1.8",
    psi: "98",
  }))
    await page.locator('input[name="' + name + '"]').fill(value);
  await page.getByRole("button", { name: "Salvar aferição" }).click();
  const receipt = page.getByRole("region", { name: "Conferência do envio" });
  await expect(receipt).toContainText("Aferição localizada no histórico");
  await expect(receipt).toContainText("98 psi");
  await receipt.getByRole("link").click();
  await expect(page.locator(".assetLine")).toContainText("98 psi");
});
