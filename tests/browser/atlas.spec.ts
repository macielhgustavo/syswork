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
  await expect(page.getByRole("region", { name:"Resumo da filial" })).toBeVisible();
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
  expect(errors).toEqual([]);
});
