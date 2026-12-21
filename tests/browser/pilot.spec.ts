import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import readBook from "read-excel-file/node";
import { readFixture } from "./reconcile";
async function signIn(page: Page) {
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "E-mail" })
    .fill("admin@aurora.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Visão geral" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Movimento de ordens" }),
  ).toBeVisible();
}
async function fillOrder(page: Page) {
  await page.getByLabel("Veículo e cliente").selectOption({ index: 1 });
  await page.getByLabel("Alinhador").selectOption({ label: "Caio Lima" });
  await page.getByRole("button", { name: "Adicionar serviço" }).click();
  await page
    .getByRole("combobox", { name: "Serviço", exact: true })
    .first()
    .selectOption({ label: "Alinhamento dianteiro" });
  await page.getByRole("button", { name: "Adicionar serviço" }).click();
  await page
    .getByRole("combobox", { name: "Serviço", exact: true })
    .last()
    .selectOption({ label: "Balanceamento" });
  await page.getByLabel("Quantidade").last().fill("2");
  await page.getByLabel("Desconto (R$)").fill("10");
}
test("jornada da oficina: login, OS, total, execução, PDF, XLSX e painel", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Nova OS" }).click();
  await fillOrder(page);
  await expect(page.locator(".total")).toContainText("230,00");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  for (const name of [
    "Aberta",
    "Atribuída",
    "Em execução",
    "Em revisão",
    "Concluída",
  ])
    await page.getByRole("button", { name, exact: true }).click();
  await expect(page.locator("h1 .badge")).toHaveText("Concluída");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "PDF v6" }).click();
  const pdf = await download;
  expect(pdf.suggestedFilename()).toMatch(/v6\.pdf$/);
  expect((await readFile(await pdf.path())).subarray(0, 5).toString()).toBe(
    "%PDF-",
  );
  await page.getByLabel("Valor recebido (R$)").fill("230");
  await page.getByRole("button", { name: "Registrar recebimento" }).click();
  await expect(page.getByRole("button", { name: "Estornar" })).toBeVisible();
  const id = new URL(page.url()).hash.split("/")[2];
  const [order] = await readFixture(
    `select number, plate, status, total,
      (select sum(amount)::int from payments where order_id=o.id) paid
     from orders o where id=$1`,
    id,
  );
  expect(order).toMatchObject({
    status: "concluida",
    total: 23000,
    paid: 23000,
  });
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Ordens de serviço" })
    .click();
  const search = page.getByLabel("Buscar ordens");
  const row = page.locator(`a[href="#/os/${id}"]`);
  await search.fill("sem-resultado-xyz");
  await expect(
    page.getByText("Nenhuma ordem encontrada para esta consulta."),
  ).toBeVisible();
  await search.fill(order.plate.toLowerCase());
  await expect(row).toBeVisible();
  await search.fill(`OS-${String(order.number).padStart(4, "0")}`);
  await page.getByLabel("Filtrar status").selectOption("rascunho");
  await expect(
    page.getByText("Nenhuma ordem encontrada para esta consulta."),
  ).toBeVisible();
  await page.getByLabel("Filtrar status").selectOption("concluida");
  await page.getByRole("button", { name: "Filtros", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Serviço", exact: true })
    .selectOption({ label: "Alinhamento dianteiro" });
  await expect(row).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  const file = page.waitForEvent("download");
  await page.getByRole("link", { name: "Exportar XLSX" }).click();
  const xlsx = await file;
  expect(xlsx.suggestedFilename()).toMatch(/xlsx$/);
  const sheet = (await readBook(await xlsx.path())).find(
    (s) => s.sheet === "OS",
  )!;
  expect(sheet.data.slice(1).map((r) => [r[0], r[15]])).toEqual([
    [id, order.total / 100],
  ]);
  await page.getByRole("link", { name: "Visão geral" }).click();
  await expect(page.locator(".financial")).toContainText("Recebido no período");
  await page.getByRole("button", { name: "Tema escuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
test("recusa foto grande antes de enviar ou enfileirar", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Nova OS" }).click();
  await fillOrder(page);
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  const limit = process.env.VERCEL === "1" ? 3 : 4;
  const input = page.getByLabel(`Adicionar foto (até ${limit} MiB)`);
  let sent = false;
  page.on("request", (req) => {
    if (req.url().endsWith("/photos")) sent = true;
  });
  await input.setInputFiles({
    name: "grande.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.alloc(limit * 1024 * 1024 + 1),
  });
  await expect(page.getByText(`A foto excede ${limit} MiB.`)).toBeVisible();
  expect(sent).toBe(false);
});
test("AC-09/13/20: mobile, rascunho offline, recarga e reautenticação preservam a fila", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.getByRole("link", { name: "Nova OS" }).click();
  await context.setOffline(true);
  await fillOrder(page);
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(
    page.getByRole("heading", { name: "Sincronização" }),
  ).toBeVisible();
  await expect(page.getByText("pendente", { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Revisar rascunho" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Revisar rascunho" }).click();
  await expect(page.locator(".total")).toContainText("230,00");
  await page.getByLabel("Motorista").fill("Motorista offline");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByText(/2 alteração/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await context.clearCookies();
  await context.setOffline(false);
  await expect(
    page.getByRole("heading", { name: "Entrar no Syswork" }),
  ).toBeVisible();
  await signIn(page);
  await page.getByRole("button", { name: "Abrir navegação" }).click();
  await page.getByRole("link", { name: "Sincronização" }).click();
  await expect(
    page.getByText(/Todas as alterações deste dispositivo/),
  ).toBeVisible();
  const d = await page.evaluate(async () => {
    const list = await (await fetch("/api/v1/orders")).json();
    return (await fetch("/api/v1/orders/" + list.rows[0].id)).json();
  });
  expect(d.driver).toBe("Motorista offline");
  expect(d.version).toBe(2);
});
test("AC-11: duas sessões editam a mesma versão e a segunda apresenta conflito", async ({
  page,
  browser,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Nova OS" }).click();
  await fillOrder(page);
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await page.getByRole("link", { name: "Editar rascunho" }).click();
  const route = page.url();
  const other = await browser.newContext({ baseURL: process.env.APP_ORIGIN });
  const p = await other.newPage();
  try {
    await signIn(p);
    await p.goto(route);
    await p.getByLabel("Motorista").fill("Edição B");
    await page.getByLabel("Motorista").fill("Edição A");
    await page.getByRole("button", { name: "Salvar rascunho" }).click();
    await expect(page.getByText("Edição A", { exact: true })).toBeVisible();
    await p.getByRole("button", { name: "Salvar rascunho" }).click();
    await expect(
      p.getByRole("heading", { name: "Sincronização" }),
    ).toBeVisible();
    await expect(p.getByText(/A OS mudou em outro dispositivo/)).toBeVisible();
    await p.getByRole("button", { name: "Revisar rascunho" }).click();
    await p.getByLabel(/Revisei a versão do servidor/).check();
    await p.getByLabel("Motorista", { exact: true }).fill("A e B conciliados");
    await p.getByRole("button", { name: "Salvar rascunho" }).click();
    await expect(
      p.getByText("A e B conciliados", { exact: true }),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});
test("cadastro, busca e inativação pelo atendimento da unidade", async ({
  page,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Clientes", exact: true }).click();
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  const name = "Sintético " + randomUUID().slice(0, 8);
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill(name);
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await page.getByLabel("Buscar cadastro").fill(name);
  const row = page.getByRole("row").filter({ hasText: name });
  await row.getByRole("button", { name: "Inativar" }).click();
  await expect(row).toContainText("Inativo");
});
