import { test, expect, type Page } from "@playwright/test";
import { checkViewports } from "./viewport";
import AxeBuilder from "@axe-core/playwright";
async function login(page: Page, role = "gestor") {
  await page.goto("/");
  await page.getByLabel("E-mail").fill(role + "@rotaazul.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: ["compras", "deposito"].includes(role)
        ? "Compras"
        : "Central de operações",
    }),
  ).toBeVisible();
}
test("Mapa · dez leituras, geometria, teclado, zoom, prévia e acessibilidade", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("button",{name:"CPK dos pneus"}).click();
  await expect(page.locator(".sigBasis")).toContainText("Sem rateio");
  await checkViewports(page,"cpk");
  await page.getByLabel("Conferir pneus").selectOption("sem_custo");
  await expect(page.locator(".sigList a").first()).toContainText("Sem custo aprovado");
  await page.locator(".sigList a").first().click();
  await expect(page.locator(".sigJourney")).toBeVisible();
  await page.locator(".sigJourney summary").click();
  await checkViewports(page,"perfil");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Veículos", exact: true })
    .click();
  await page.locator(".vehicleCard").filter({ hasText: "RTA1B23" }).click();
  const slots = page.locator(".slot"),
    mode = page.getByLabel("Modo de diagnóstico");
  await expect(mode.locator("option")).toHaveCount(10);
  await slots.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(slots.nth(1)).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(400);
  const coords = () =>
    slots.evaluateAll((nodes) =>
      nodes.map((n) => {
        const { x, y } = n.getBoundingClientRect();
        return [x, y];
      }),
    );
  const initial = await coords();
  const frame = page.locator(".blueprint .frame").first();
  const reference = await frame.screenshot({ animations: "disabled" });
  for (let index = 1; index < 10; index++) {
    await mode.selectOption({ index });
    expect(await coords()).toEqual(initial);
  }
  await page.waitForTimeout(350);
  expect(
    (await frame.screenshot({ animations: "disabled" })).equals(reference),
  ).toBe(true);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Ampliar").click();
  await expect(page.locator(".zoomRack")).toContainText("125%");
  await button("Centralizar").click();
  for (let step = 0; step < 8; step++) await button("Ampliar").click();
  const rack = page.locator(".zoomRack");
  await expect(rack).toContainText("300%");
  // O teclado precisa alcançar uma roda acima do recorte ampliado.
  await expect
    .poll(() =>
      slots
        .first()
        .evaluate(
          (slot) =>
            slot.getBoundingClientRect().top <
            slot.closest(".chartWell")!.getBoundingClientRect().top,
        ),
    )
    .toBe(true);
  await button("Expandir mapa").focus();
  await page.keyboard.press("Tab");
  await expect(slots.first()).toBeFocused();
  await expect(rack).toContainText("100%");
  await button("Expandir mapa").click();
  await button("Recolher mapa").click();
  await slots.filter({ hasText: "TX-0105" }).click();
  await button("Rodízio").click();
  await slots.filter({ hasText: "TX-0103" }).click();
  await expect(page.locator(".preview")).toBeVisible();
  await expect(button("Confirmar rodízio")).toBeVisible();
  if(process.env.CAPTURE_DOCS) await page.screenshot({path:"captures/rodizio.png",animations:"disabled",fullPage:true});
  await button("Cancelar").click();
  await expect(page.locator(".preview")).toHaveCount(0);
  await expect(slots.filter({ hasText: "TX-0105" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await mode.selectOption("Sulcos");
  await expect(page.locator("#slotDetail")).toContainText("TX-0105");
  await expect(page.locator("#slotDetail")).toContainText("Sem custo aprovado");
  await checkViewports(page, "mapa");
  await button("Comparar").click();
  await expect(slots.filter({hasText:"TX-0105"})).toBeFocused();
  await slots.filter({hasText:"TX-0103"}).press("Enter");
  await expect(page.locator(".sigCompare")).toContainText("TX-0105");
  await expect(page.locator(".sigCompare")).toContainText("TX-0103");
  await expect(page.locator('.slot[aria-pressed="true"]')).toHaveCount(2);
  await checkViewports(page,"comparacao");
  await page.locator("button.theme").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await checkViewports(page,"comparacao-escura");
  const axe = await new AxeBuilder({ page })
    .include(".blueprint")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    axe.violations.map((v) => [
      v.id,
      v.nodes[0].html,
      v.nodes[0].failureSummary,
    ]),
  ).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".blueprint")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await button("Encerrar comparação").click();
  await slots.filter({hasText:"TX-0105"}).press("Enter");
  await page.getByRole("link",{name:/Iniciar aferição/}).click();
  await expect(button("Salvar aferição")).toBeVisible();
});
test("Paleta e suprimentos · depósito, item, aprovação e recebimento parcial", async ({
  page,
  browser,
}) => {
  await login(page);
  await expect(
    page.getByRole("region", { name: "Indicadores de suprimentos" }),
  ).toBeVisible();
  await page.keyboard.press("Control+k");
  const search = page.getByLabel("Buscar ferramenta", { exact: true });
  await search.fill("estoque");
  await search.press("Enter");
  const click = async (name: string) => {
    const result = page.waitForResponse(
      (r) =>
        r.request().method() === "GET" && r.url().endsWith("/frota/supplies"),
    );
    await page.getByRole("button", { name, exact: true }).click();
    await result;
  };
  await page.getByLabel("Nome do depósito").fill("Oficina Sul");
  await click("Adicionar depósito");
  await page.getByLabel("Nome do material").fill("Filtro diesel");
  await page.getByLabel("Categoria").selectOption("peca");
  await page.getByLabel("Mínimo por depósito").fill("3");
  await click("Adicionar material");
  await expect(page.locator(".supplies article")).toContainText(
    "Abaixo do mínimo",
  );
  await page.goto("/#/compras");
  await page.getByLabel("Nome do fornecedor").fill("Fornecedor Sul");
  await click("Adicionar fornecedor");
  for (const name of ["Material", "Depósito", "Fornecedor"])
    await page
      .getByRole("combobox", { name, exact: true })
      .selectOption({ index: 1 });
  await page.getByLabel("Quantidade").fill("4");
  await page.getByLabel("Valor unitário (R$)").fill("35.90");
  await click("Solicitar compra");
  await expect(
    page.getByText("Aguardando aprovação de outro responsável."),
  ).toBeVisible();
  const approver = await browser.newPage({ baseURL: process.env.APP_ORIGIN });
  await login(approver, "financeiro");
  await approver
    .getByRole("navigation")
    .getByRole("link", { name: "Compras", exact: true })
    .click();
  await approver.getByRole("button", { name: "Aprovar compra" }).click();
  await expect(approver.getByText("A receber", { exact: true })).toBeVisible();
  await approver.close();
  await page.reload();
  await page.getByLabel("Unidades recebidas").fill("2");
  await click("Receber");
  await expect(page.locator("progress")).toHaveAttribute("value", "2");
  await page.goto("/#/estoque");
  await expect(page.locator(".supplies article")).toContainText(
    "2 disponíveis",
  );
  await page.getByText("Movimentações e custos").click();
  await page.getByText("Estornar recebimento").click();
  await page.getByLabel("Motivo do estorno").fill("Devolução ao fornecedor");
  await click("Confirmar estorno integral");
  await expect(page.locator(".supplies article")).toContainText(
    "0 disponíveis",
  );
});

test("Combustível · registro, aprovação e conciliação na escala", async ({
  page,
}) => {
  await login(page);
  const nav = (name: string) =>
    page
      .getByRole("navigation")
      .getByRole("link", { name, exact: true })
      .click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await nav("Motoristas");
  await page.getByText("Novo motorista", { exact: true }).click();
  await page.getByLabel("Nome completo").fill("Pessoa de teste");
  await page.getByLabel("Número da CNH").fill("00000000068");
  await page.getByLabel("Vencimento da CNH").fill("2099-01-10");
  await button("Salvar motorista");
  await page.locator("select[name=vehicle]").last().selectOption({ index: 1 });
  await page
    .getByRole("button", { name: "Atribuir veículo", exact: true })
    .last()
    .click();
  await expect(page.getByText("Encerrar vínculo").first()).toBeVisible();
  await nav("Abastecimentos");
  await page.locator("select[name=shift]").selectOption({ index: 1 });
  await page.getByLabel("Litros", { exact: true }).fill("53.728");
  await page.getByLabel("Total (R$)").fill("315.87");
  await page.getByLabel("Fornecedor", { exact: true }).fill("Posto teste");
  await page.getByLabel("Comprovante", { exact: true }).fill("R-899");
  await page.getByLabel("Hodômetro (km)").fill("600000");
  await page.waitForTimeout(1100);
  await page
    .locator("input[name=time]")
    .fill(
      await page.evaluate(() =>
        new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 19),
      ),
    );
  await button("Registrar abastecimento");
  await button("Aprovar");
  await button("Conciliar");
  await expect(page.locator(".supplies article").first()).toContainText(
    "conciliado",
  );
  await expect(page.locator(".supplies article").first()).toContainText(
    "53,728",
  );
  await expect(
    page.getByText("0 intervalos entre tanques cheios"),
  ).toBeVisible();
  await page.getByText("Estornar abastecimento").click();
  await page.getByLabel("Motivo do estorno").fill("Valor da nota incorreto");
  await button("Confirmar estorno integral");
  await expect(page.getByText("estornado", { exact: true })).toBeVisible();
});

test("Central e mapa · leitura por placa, navegação recolhida e alvo móvel", async ({
  page,
}) => {
  await login(page);
  const select = page.getByLabel("Veículo do gráfico de sulcos");
  await select.selectOption({ label: "RTA1B23" });
  await expect(
    page.locator(".depthPlot a").filter({ hasText: "2DI" }),
  ).toBeVisible();
  const nav = page.getByRole("navigation");
  await page.getByRole("button", { name: "Recolher navegação" }).click();
  await expect(
    nav.getByRole("link", { name: "Veículos", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Expandir navegação" }).click();
  await nav.getByRole("link", { name: "Veículos", exact: true }).click();
  await page.getByLabel("Buscar veículo").fill("rta1b");
  await expect(page.locator(".vehicleCard")).toHaveCount(1);
  await page.locator(".vehicleCard").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Escolher posição do pneu").selectOption("1E");
  await expect(page.locator("#slotDetail")).toContainText("Posição 1E");
  await expect(
    page.locator(".slot[aria-pressed=true]").first(),
  ).toHaveAccessibleName(/Posição 1E/);
});

test("Intelligence · filtros, acessibilidade móvel, exportação e leitura", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Intelligence" })
    .click();
  await expect(page.locator(".biData table")).toContainText("RTA1B23");
  if (process.env.CAPTURE_DOCS) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "captures/intelligence.png",
      animations: "disabled",
    });
  }
  await page
    .getByRole("combobox", { name: "Comparar por" })
    .selectOption("layout");
  await expect(page.locator(".biData table")).toContainText("cavalo_6x2");
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("combobox", { name: "Análise", exact: true })
    .selectOption("readings");
  await expect(page.locator(".biData table")).toContainText("TX-0105");
  await expect(page.locator(".biData tr:first-child th").first()).toHaveCSS(
    "min-width",
    "110px",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const axe = await new AxeBuilder({ page })
    .include(".bi")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    axe.violations.map((v) => [
      v.id,
      v.nodes[0].html,
      v.nodes[0].failureSummary,
    ]),
  ).toEqual([]);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "XLSX" }).click();
  expect((await download).suggestedFilename()).toContain("readings");
  await page.goto("/#/alertas");
  await page.locator(".sigReason summary").first().click();
  await expect(page.locator(".sigReason[open] p")).toBeVisible();
  await checkViewports(page,"regras");
  await page.getByRole("button", { name: "Marcar como lido" }).first().click();
  await expect(page.getByText("Lido", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Minhas regras" }).click();
  await expect(page.getByText("Condições de aviso pessoal")).toBeVisible();
});

test("Separação de compras e depósito na navegação", async ({
  page,
  browser,
}) => {
  await login(page, "compras");
  await expect(
    page.getByRole("heading", { name: "Nova solicitação" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Abastecimentos" })).toHaveCount(
    0,
  );
  const clerk = await browser.newPage({ baseURL: process.env.APP_ORIGIN });
  await login(clerk, "deposito");
  await expect(
    clerk.getByRole("heading", { name: "Nova solicitação" }),
  ).toHaveCount(0);
  await clerk.goto("/#/estoque");
  await expect(
    clerk.getByRole("combobox", { name: "Movimento" }).locator("option"),
  ).toHaveCount(2);
  await expect(clerk.getByLabel("Valor unitário (R$)")).toHaveCount(0);
  await clerk.close();
});
