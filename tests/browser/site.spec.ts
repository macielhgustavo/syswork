import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { positionsOf, axleLayouts } from "../../packages/domain/frota";
async function check(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect
    .soft(
      violations.map((v) => [
        v.id,
        v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
      ]),
    )
    .toEqual([]);
}
test("Site · seis geometrias, navegação pública, teclado e acessibilidade", async ({
  page,
}) => {
  test.setTimeout(95000);
  const calls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/")) calls.push(req.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/site");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute(
    "content",
    /noindex/,
  );
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Cada quilômetro",
  );
  await expect(page.locator(".sw-sensor")).toContainText("4,2 mm");
  for (const width of [1440, 1024, 820, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 860 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((i) => {
          i.loading = "eager";
          return i.decode();
        }),
      );
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    if (process.env.CAPTURE_DOCS)
      await page.screenshot({
        path: "captures/site-" + width + ".png",
        fullPage: true,
      });
    if (width === 1440 || width === 390) await check(page);
  }
  await page.getByRole("button", { name: "Abrir menu" }).click();
  await expect(page.locator("#sw-links a").first()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#sw-links a").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Abrir menu" })).toBeFocused();
  await page.getByRole("link", { name: "Explorar plataforma" }).click();
  for (const layout of Object.keys(axleLayouts)) {
    await page.getByLabel("Configuração").selectOption(layout);
    await expect(page.locator(".sw-drawing button")).toHaveCount(
      positionsOf(layout, 1).length,
    );
    const buttons = page.locator(".sw-drawing button");
    const codes = await buttons.evaluateAll((nodes) =>
      nodes.map((n) => n.textContent?.trim()),
    );
    expect(codes).toEqual(positionsOf(layout, 1).map((p) => p.code));
    await buttons.last().press("Enter");
    await expect(buttons.last()).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.locator('.sw-drawing button[aria-pressed="true"]'),
    ).toHaveCount(1);
    await expect(page.locator(".sw-read")).toContainText("Estepe");
  }
  await page.getByLabel("Configuração").selectOption("cavalo_6x2");
  await page.getByRole("button", { name: /2DI/ }).click();
  await expect(page.locator(".sw-read")).toContainText("Crítico");
  await page.getByRole("button",{name:/Conferir a dianteira/}).click();
  await page.getByRole("button",{name:/Localizar menor sulco/}).click();
  await expect(page.locator(".sw-read")).toContainText("Crítico");
  const axle = page.locator(".sw-positions");
  await expect(axle.getByRole("button")).toHaveCount(4);
  await axle.getByRole("button", { name: /Analisar 2EE/ }).press("Enter");
  await expect(page.locator(".sw-read")).toContainText("2EE");
  await expect(page.locator('.sw-drawing button[aria-pressed="true"]')).toHaveText("2EE");
  await axle.getByRole("button", { name: /Analisar 2DI/ }).click();
  await expect(page.locator(".sw-read")).toContainText("Crítico");
  await page.locator(".sw-sensor").click();
  await expect(page.locator(".sw-read")).toContainText("1D");
  await page
    .getByRole("button", { name: "Ampliar Syswork Intelligence" })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(calls).toEqual([]);
  console.log(
    "site métricas",
    await page.evaluate(() => ({
      navigation: performance
        .getEntriesByType("navigation")
        .map((e) => Math.round(e.duration)),
      bytes: performance
        .getEntriesByType("resource")
        .reduce((s, r) => s + (r as PerformanceResourceTiming).transferSize, 0),
    })),
  );
});
test("Site · consentimento, indisponibilidade e confirmação", async ({
  page,
}) => {
  await page.goto("/site/contato");
  await page.setViewportSize({ width: 390, height: 844 });
  await check(page);
  if (process.env.CAPTURE_DOCS)
    await page.screenshot({ path: "captures/contato.png", fullPage: true });
  await page.getByLabel("Nome", { exact: true }).fill("Contato Teste");
  await page.getByLabel("E-mail profissional").fill("site@test.example");
  await page.getByLabel("Transportadora", { exact: true }).fill("Testes Site");
  await page.getByLabel("Veículos na frota").selectOption("11–50");
  const submit = page.getByRole("button", { name: "Enviar solicitação" });
  await submit.click();
  await expect(page.getByRole("checkbox")).toBeFocused();
  await page.getByRole("checkbox").check();
  await page.route(
    "**/api/v1/platform/demonstrations",
    (r) => r.fulfill({ status: 503, body: "" }),
    { times: 1 },
  );
  await submit.click();
  await expect(page.locator("form").getByRole("alert")).toContainText(
    "confirmar",
  );
  await expect(page.getByLabel("E-mail profissional")).toHaveValue(
    "site@test.example",
  );
  await submit.click();
  await expect(page.getByRole("status")).toContainText("Solicitação recebida");
});
