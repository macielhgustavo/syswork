import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";
import { mkdir } from "node:fs/promises";
test("AC-12/20: foco, contraste e foto interrompida antes da confirmação", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "E-mail" }).focus();
  await page.keyboard.type("admin@aurora.example");
  await page.keyboard.press("Tab");
  await page.keyboard.type(process.env.DEMO_PASSWORD!);
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Movimento de ordens" }),
  ).toBeVisible();
  const scan = async () => {
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      result.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => n.target),
      })),
    ).toEqual([]);
  };
  await scan();
  if (process.env.CAPTURE_DOCS) {
    await mkdir("docs/images", { recursive: true });
    await page.screenshot({ path: "docs/images/painel.png" });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Tema escuro" }).click();
  await scan();
  await page.getByRole("link", { name: "Nova OS" }).click();
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(
    page.getByRole("heading", { name: "Fotos e comprovantes" }),
  ).toBeVisible();
  let lost = false;
  await page.route("**/api/v1/orders/*/photos", async (route) => {
    if (route.request().method() === "POST" && !lost) {
      lost = true;
      const committed = await route.fetch();
      expect(committed.status()).toBe(201);
      await route.abort("connectionreset");
    } else await route.continue();
  });
  const bytes = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#a18e56" },
  })
    .jpeg()
    .toBuffer();
  await page
    .getByLabel("Adicionar foto")
    .setInputFiles({
      name: "foto-sintetica.jpg",
      mimeType: "image/jpeg",
      buffer: bytes,
    });
  await expect.poll(() => lost).toBe(true);
  await page.waitForURL("**/#/os/**");
  const order = page.url().split("/").at(-1)!;
  await page.getByRole("button", { name: "Abrir navegação" }).click();
  await page.getByRole("link", { name: "Sincronização" }).click();
  await expect(page.getByText("Foto", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Foto", { exact: true })).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.getByText(/Todas as alterações deste dispositivo/),
  ).toBeVisible();
  const count = await page.evaluate(
    async (id) =>
      (await (await fetch("/api/v1/orders/" + id)).json()).attachments.length,
    order,
  );
  expect(count).toBe(1);
});
