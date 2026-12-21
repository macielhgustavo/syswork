import { test, expect } from "@playwright/test";

test("Revisão visual web · rotas autorizadas da filial e interação do mapa", async ({
  page,
}) => {
  test.setTimeout(130000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByLabel("E-mail").fill("gestor@rotaazul.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Resumo da filial" }),
  ).toBeVisible();
  const pages = await page
    .locator('nav a[href^="#/"]')
    .evaluateAll((links) => links.map((l) => l.getAttribute("href")!.slice(2)));
  expect(pages).toContain("veiculos");
  for (const key of new Set(["painel", ...pages])) {
    if (!/^[a-z]+$/.test(key)) continue;
    await page.evaluate((key) => {
      location.hash = "/" + key;
    }, key);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 960 });
      await page.evaluate(() => document.fonts.ready);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      if (overflow > 0) console.log("EXCESSO", key, width, overflow);
      if (process.env.CAPTURE_DOCS)
        await page.screenshot({
          path: "captures/web-" + key + "-" + width + ".png",
          animations: "disabled",
        });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/veiculos");
  await page.locator(".vehicleCard").filter({ hasText: "RTA1B23" }).click();
  await expect(page.locator(".slot").first()).toBeVisible();
  console.log(
    "MEDICAO",
    await page.evaluate(async () => {
      const slots = Array.from(document.querySelectorAll<SVGGElement>(".slot"));
      const samples: number[] = [];
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 30; i++) {
        await frame();
        const t = performance.now();
        slots[i % slots.length].dispatchEvent(
          new MouseEvent("click", { bubbles: true }),
        );
        await frame();
        samples.push(performance.now() - t);
      }
      samples.sort((a, b) => a - b);
      const resources = performance.getEntriesByType(
        "resource",
      ) as PerformanceResourceTiming[];
      return JSON.stringify({
        median: samples[15],
        p95: samples[28],
        js: resources
          .filter((r) => r.name.includes(".js?") || r.name.endsWith(".js"))
          .reduce((s, r) => s + r.decodedBodySize, 0),
        api: resources.filter((r) => r.name.includes("/api/v1/")).length,
      });
    }),
  );
  await page.getByRole("button", { name: "Expandir mapa" }).click();
  const rail = page.getByRole("group", { name: "Camadas de análise" });
  await rail.getByRole("button", { name: /Sulcos/ }).click();
  await expect(page.getByLabel("Modo de diagnóstico")).toHaveValue("Sulcos");
  await page.getByRole("button", { name: /Localizar crítico/ }).click();
  await expect(page.locator(".scan")).toContainText("TX-0105");
  await expect(page.locator(".scan")).toContainText("diferença máxima");
  await page.getByRole("button", { name: "Recolher mapa" }).click();
  await page.goto("/#/veiculos");
  await page.getByLabel("Buscar veículo", { exact: true }).fill("RTA1");
  await page.getByRole("button", { name: "Lista compacta" }).click();
  await page.locator(".plateList a").first().click();
  await expect(page.locator(".slot").first()).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Buscar veículo", { exact: true })).toHaveValue(
    "RTA1",
  );
  // Back navigation and responsive screenshots may leave the browser focus
  // outside the app. First confirm the launcher is mounted and interactive,
  // then focus it explicitly before testing the global keyboard shortcut.
  const launcher = page.getByRole("button", { name: "Buscar ferramentas", exact: true });
  const search = page.getByLabel("Buscar ferramenta", { exact: true });
  await launcher.click();
  await expect(search).toBeVisible();
  await search.press("Escape");
  await expect(search).toBeHidden();
  await launcher.press("Control+k");
  await expect(search).toBeVisible();
  await search.fill("TX-0105");
  await expect(page.locator(".quickTools a").first()).toContainText("TX-0105");
  await search.press("Enter");
  await expect(page.locator(".sigJourney")).toBeVisible();
  await expect(page.locator(".sectionCut svg")).toBeVisible();
  await page.getByRole("link", { name: "Consultar decisões" }).click();
  await expect(page.locator(".pageHead")).toContainText("Filtro por pneu");
  await page.goto("/#/intelligence");
  await page.getByRole("button", { name: /Detalhar RTA1B23/ }).click();
  await expect(page.locator(".rowLens")).toContainText(
    "Investigar eixos de RTA1B23",
  );
  await page.getByRole("button", { name: "Comparar período anterior" }).click();
  await expect(page.locator(".periodDiff")).toContainText("RTA1B23");
  await page.locator(".biData th button").first().click();
  await expect(page.locator(".biData th").first()).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(page.locator('select option[value="month"]')).toHaveCount(0);
  await page.getByRole("button", { name: "30 dias", exact: true }).click();
  await page.locator(".barLedger a").first().click();
  await expect(page.locator(".slot").first()).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("button", { name: "30 dias", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});
