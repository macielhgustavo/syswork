import { test, expect, type Page, type Browser } from "@playwright/test";
import { readFixture } from "./reconcile";

async function signIn(browser: Browser, role: string) {
  const page = await browser.newPage({ baseURL: process.env.APP_ORIGIN });
  await page.goto("/");
  await page.getByLabel("E-mail").fill(role + "@rotaazul.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await click(page, "Entrar");
  if (role === "motorista")await heading(page,"Inspeções");
  else await heading(page, "Central de operações");
  return page;
}
const click = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
const heading = (p: Page, name: string) =>
  expect(p.getByRole("heading", { name, exact: true })).toBeVisible();
const nav = (p: Page, name: string) =>
  p.getByRole("navigation").getByRole("link", { name, exact: true }).click();
async function tire(p: Page, fire: string) {
  await nav(p, "Pneus");
  await p.locator(".tireRow").filter({ hasText: fire }).click();
  await heading(p, fire);
}
async function vehicle(p: Page) {
  await nav(p, "Veículos");
  await p.locator(".vehicleCard").filter({ hasText: "PIL1A23" }).click();
  await heading(p, "PIL1A23");
}
async function mount(p: Page, fire: string, position: string) {
  await tire(p, fire);
  await click(p, "Montagem");
  await p
    .getByRole("combobox", { name: "Veículo", exact: true })
    .selectOption({ label: "PIL1A23" });
  await p.getByLabel("Posição de destino").selectOption(position);
  await click(p, "Confirmar operação");
  await expect(
    p.getByRole("link", { name: "PIL1A23 · " + position }),
  ).toBeVisible();
}
async function decide(
  p: Page,
  fire: string,
  operation: string,
  decision: string,
) {
  const card = p
    .locator("article")
    .filter({ hasText: fire })
    .filter({ hasText: operation });
  await card.getByLabel("Decisão").selectOption(decision);
  await card.getByLabel("Justificativa").fill("Conferido em teste");
  await card.getByRole("button", { name: "Confirmar decisão" }).click();
  await expect(card).toHaveCount(0);
}
async function inspect(p: Page) {
  await click(p, "Aferir");
  for (const point of ["Externo", "Central", "Interno"])
    await p.getByLabel(point + " (mm)").fill("7.2");
  await p.getByLabel("Pressão (psi)").fill("104");
  await click(p, "Salvar aferição");
  await heading(p, "Sincronização");
}
test("F1.2 · cadastro, mapa, CPK, decisões, fila e conflito entre perfis", async ({
  browser,
}) => {
  test.setTimeout(150000);
  const admin = await signIn(browser, "admin");
  await nav(admin, "Veículos");
  await click(admin, "Novo veículo");
  await admin.getByLabel("Placa", { exact: true }).fill("PIL1A23");
  await admin.getByLabel("Hodômetro (km)").fill("10000");
  await click(admin, "Salvar veículo");
  await heading(admin, "PIL1A23");
  for (const fire of ["PIL-A", "PIL-B"]) {
    await nav(admin, "Pneus");
    await click(admin, "Novo pneu");
    await admin.getByLabel("Número de fogo").fill(fire);
    await admin.getByLabel("Valor informado (R$)").fill("1000");
    await click(admin, "Salvar pneu");
    await heading(admin, fire);
    await expect(admin.getByText(/Aprovado ·/)).toContainText("0,00");
  }
  await nav(admin, "Custos");
  await expect(admin.getByText("PIL-A", { exact: true })).toBeVisible();
  await expect(admin.getByText("Confirmar decisão")).toHaveCount(0);
  const manager = await signIn(browser, "gestor");
  await nav(manager, "Custos");
  await decide(manager, "PIL-A", "Compra", "aprovado");
  await decide(manager, "PIL-B", "Compra", "aprovado");

  const op = await signIn(browser, "borracheiro");
  await expect(op.getByRole("link", { name: "Custos" })).toHaveCount(0);
  await expect(op.getByText("Novo veículo")).toHaveCount(0);
  await mount(op, "PIL-A", "1E");
  await mount(op, "PIL-B", "E1");
  await tire(op, "PIL-A");
  await expect(op.locator("main")).not.toContainText(/CPK|R\$/);
  await click(op, "Rodízio");
  await op.getByLabel("Posição de destino").selectOption("E1");
  await op.getByLabel("Hodômetro (km)").fill("15000");
  await click(op, "Confirmar troca");
  await expect(op.getByRole("link", { name: "PIL1A23 · E1" })).toBeVisible();
  await vehicle(op);
  await expect(op.locator(".slot").filter({ hasText: "PIL-B" })).toContainText(
    "1E",
  );
  // Mapa visto de cima: o clique e o teclado selecionam o pneu e mostram o detalhe, sem valores.
  const detail = op.locator("section").filter({
    has: op.getByRole("heading", { name: "Pneu selecionado" }),
  });
  await op.locator(".slot").filter({ hasText: "PIL-B" }).click();
  await expect(detail).toContainText("Posição 1E");
  await expect(detail).toContainText("PIL-B");
  await op.locator(".slot").filter({ hasText: "PIL-A" }).focus();
  await op.keyboard.press("Enter");
  await expect(detail).toContainText("PIL-A");
  await expect(op.getByLabel("Modo de diagnóstico").locator("option").filter({hasText:"CPK"})).toHaveCount(0);
  await expect(detail).not.toContainText(/CPK|R\$/);
  await op.getByLabel("Nova leitura (km)").fill("20000");
  await click(op, "Registrar KM");
  await heading(op, "Sincronização");
  await tire(op, "PIL-B");
  await op.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await op.waitForFunction(() => !!navigator.serviceWorker.controller);
  await op.context().setOffline(true);
  await expect(op.getByText(/Sem conexão. Aferições e quilometragem/)).toBeVisible();
  await expect(op.getByRole("button", { name: "Retirada" })).toBeDisabled();
  await inspect(op);
  await expect(op.getByText(/1 na fila local/)).toBeVisible();
  await op.reload();
  await expect(op.getByText(/1 na fila local/)).toBeVisible();
  await vehicle(op);
  await op.getByLabel("Nova leitura (km)").fill("21000");
  await click(op, "Registrar KM");
  await expect(op.getByText(/2 na fila local/)).toBeVisible();
  await vehicle(manager);
  await manager.getByLabel("Nova leitura (km)").fill("22000");
  await click(manager, "Registrar KM");
  await heading(manager, "Sincronização");
  await op.context().setOffline(false);
  await expect(op.getByText(/0 na fila local/)).toBeVisible();
  await expect(
    op.getByText("Aguardando revisão do gestor de frota."),
  ).toBeVisible();
  await expect(op.getByText("Resolver conflito")).toHaveCount(0);
  await click(manager, "Sincronizar agora");
  await manager.getByLabel("Resolução").selectOption("corrigir");
  await manager.getByLabel("KM conferido").fill("23000");
  await manager.getByLabel("Justificativa").fill("Leitura física confirmada");
  await click(manager, "Resolver conflito");
  await expect(manager.getByText(/Corrigido para 23.000 km/)).toBeVisible();
  await tire(op, "PIL-B");
  await expect(op.getByText("7.2 / 7.2 / 7.2 mm")).toHaveCount(1);
  await click(op, "Rodízio");
  await op.getByLabel("Posição de destino").selectOption("1D");
  await click(op, "Confirmar operação");
  await expect(op.getByRole("link", { name: "PIL1A23 · 1D" })).toBeVisible();
  await click(op, "Retirada");
  await click(op, "Confirmar operação");
  await expect(op.getByText(/Retirada · Vida/)).toBeVisible();
  await click(op, "Conserto");
  await op.getByLabel("Valor informado (R$)").fill("200");
  await click(op, "Confirmar operação");
  await expect(op.getByText(/Conserto · Vida/)).toBeVisible();
  await expect(op.locator("main")).not.toContainText(/CPK|R\$/);
  const finance = await signIn(browser, "financeiro");
  await tire(finance, "PIL-B");
  await expect(finance.getByText(/Aprovado ·/)).toContainText("0,1250");
  await expect(finance.getByText("Aferir", { exact: true })).toHaveCount(0);
  await nav(finance, "Custos");
  await decide(finance, "PIL-B", "Conserto", "aprovado");
  await tire(finance, "PIL-B");
  await expect(finance.getByText(/Aprovado ·/)).toContainText("0,1500");
  await nav(manager,"Custos");
  await manager.getByText(/Correções de hodômetro e custos/).click();
  const option=manager.locator("option").filter({hasText:/PIL-B.*200,00/});
  await expect(option).toHaveCount(1);
  await manager.getByLabel("Registro original").selectOption(await option.getAttribute("value") as string);
  await manager.getByLabel("Valor corrigido").fill("240");
  await manager.getByLabel("Motivo da proposta").fill("Diferença na nota do conserto");
  await click(manager,"Simular impacto");
  await expect(manager.getByText(/CPK .*0,1500.*0,1550/)).toBeVisible();
  await click(manager,"Enviar para conferência");
  await expect(manager.getByText("Correção registrada na auditoria.")).toBeVisible();
  await nav(finance,"Custos");
  await finance.getByText(/Correções de hodômetro e custos/).click();
  const review=finance.locator("article").filter({hasText:"Diferença na nota do conserto"});
  await review.getByLabel("Decisão").selectOption("yes");
  await review.getByLabel("Justificativa").fill("Valor conferido na nota");
  await review.getByRole("button",{name:"Confirmar decisão"}).click();
  await expect(finance.getByText("Correção registrada na auditoria.")).toBeVisible();
  await finance.getByText(/Fechamento mensal da filial/).click();
  await expect(finance.getByText(/Compensações:.*40,00/)).toBeVisible();
  await click(finance,"Ver histórico");
  await expect(finance.getByText(/Compensações vigentes:.*40,00/)).toBeVisible();
  await expect(finance.getByText(/Original:.*200,00.*Compensação:.*40,00/)).toBeVisible();
  await tire(finance,"PIL-B");
  await expect(finance.getByText(/Aprovado ·/)).toContainText("0,1550");
  await finance.getByText(/Histórico de CPK por vida/).click();
  await expect(finance.getByText(/CPK .*0,1500.*0,1550/)).toBeVisible();
  const history = await readFixture(
    `select h.cost_before, h.cost_after, h.km_after, p.cents, m.cost_cents
     from fleet_cpk_history h join fleet_postings p on p.id=h.event
     join tire_movements m on m.id=p.movement
     where h.tire=$1 and h.kind='compensacao'`, new URL(finance.url()).hash.split("/")[2]);
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({cents:4000,cost_cents:20000});
  expect(history[0].cost_after-history[0].cost_before).toBe(4000);
  expect(history[0].cost_after/100/history[0].km_after).toBeCloseTo(0.155,4);
  await tire(manager, "PIL-A");
  await expect(manager.getByText(/Aprovado ·/)).toContainText("0,2000");
  await manager.setViewportSize({ width: 390, height: 844 });
  expect(
    await manager.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await Promise.all([op, admin, manager, finance].map((p) => p.close()));
});

test("F1.2 · motorista sem permissão e troca de filial pelo administrador", async ({
  browser,
}) => {
  const driver = await signIn(browser, "motorista");
  await driver.goto("/#/pneus");
  await expect(
    driver.getByText("Seu perfil não permite esta consulta."),
  ).toBeVisible();
  await expect(driver.getByRole("link", { name: "Pneus" })).toHaveCount(0);
  await driver.close();
  const p = await signIn(browser, "admin");
  await nav(p, "Equipe");
  await p.getByLabel("Nome da filial").fill("Filial vazia");
  await click(p, "Criar filial");
  await p.locator(".person").click();
  const unit = p.getByLabel("Unidade ativa");
  await expect(unit.locator("option")).toHaveCount(2);
  await unit.selectOption({
    label: "Transportes Rota Azul · Demo · Filial vazia",
  });
  await heading(p, "Central de operações");
  await nav(p, "Veículos");
  await expect(p.getByText("Não há veículos nesta filial.")).toBeVisible();
  await nav(p, "Pneus");
  await expect(
    p.getByText("Nenhum pneu encontrado nesta filial."),
  ).toBeVisible();
  await p.close();
});

test("F1.2 · recapagem durante coleta offline, descarte da leitura e custo rejeitado", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const op = await signIn(browser, "borracheiro");
  const manager = await signIn(browser, "gestor");
  await tire(op, "TX-0202");
  await op.waitForFunction(() => !!navigator.serviceWorker.controller);
  await op.context().setOffline(true);
  await expect(op.getByText(/Sem conexão. Aferições e quilometragem/)).toBeVisible();
  await inspect(op);
  await expect(op.getByText(/1 na fila local/)).toBeVisible();

  await tire(manager, "TX-0202");
  await click(manager, "Envio para recapagem");
  await click(manager, "Confirmar operação");
  await click(manager, "Retorno da recapagem");
  await manager.getByLabel("Valor informado (R$)").fill("450");
  await click(manager, "Confirmar operação");
  await expect(
    manager.getByText(/Retorno da recapagem · Vida 1/),
  ).toBeVisible();
  await op.context().setOffline(false);
  await expect(op.getByText(/Descarte e faça uma nova aferição/)).toBeVisible();
  await nav(manager, "Sincronização");
  const conflict = manager.locator("article").filter({ hasText: "TX-0202" });
  await expect(conflict.getByText(/Versão coletada 1, atual 3/)).toBeVisible();
  await expect(conflict.locator('option[value="corrigir"]')).toHaveCount(0);
  await conflict.getByLabel("Resolução").selectOption("descartar");
  await conflict.getByLabel("Justificativa").fill("Refazer após recapagem");
  await conflict.getByRole("button", { name: "Resolver conflito" }).click();
  await expect(conflict.getByText(/Descartado · Refazer após/)).toBeVisible();

  await nav(manager, "Custos");
  const own = manager
    .locator("article")
    .filter({ hasText: "TX-0202" })
    .filter({ hasText: "Retorno da recapagem" });
  await expect(own).toContainText(
    "Outro gestor ou o financeiro precisa decidir.",
  );
  await expect(
    own.getByRole("button", { name: "Confirmar decisão" }),
  ).toHaveCount(0);
  const finance = await signIn(browser, "financeiro");
  await nav(finance, "Custos");
  await decide(finance, "TX-0202", "Retorno da recapagem", "rejeitado");
  await click(finance, "Ver histórico");
  const rejectedCard = finance
    .locator("article")
    .filter({ hasText: "TX-0202" })
    .filter({ hasText: "Conferido em teste" });
  await expect(rejectedCard).toContainText("rejeitado");
  await rejectedCard
    .getByLabel("Motivo do estorno")
    .fill("Reavaliar após conferência");
  await rejectedCard
    .getByRole("button", { name: "Estornar decisão" })
    .click();
  await expect(rejectedCard).toContainText(
    "Estorno: Reavaliar após conferência",
  );
  await expect(rejectedCard).toContainText("Decisão anterior: rejeitado");
  await expect(rejectedCard).toContainText("pendente");
  await click(finance, "Ver pendentes");
  await decide(finance, "TX-0202", "Retorno da recapagem", "rejeitado");
  await finance.close();
  await manager.reload();
  await click(manager, "Ver histórico");
  const rejected = manager
    .locator("article")
    .filter({ hasText: "TX-0202" })
    .filter({ hasText: "rejeitado" });
  await expect(rejected).toContainText("Conferido em teste");
  await tire(manager, "TX-0202");
  await expect(manager.getByText("Nenhuma aferição registrada.")).toBeVisible();
  await expect(manager.getByText(/Aprovado ·/)).toContainText("0,00");
  await manager.context().setOffline(true);
  await expect(manager.getByText(/Sem conexão. Aferições e quilometragem/)).toBeVisible();
  await heading(manager, "TX-0202");
  await expect(manager.locator("main")).not.toContainText(/CPK|R\$|rejeitado/);
  await Promise.all([op.close(), manager.close()]);
});

test("Central · indicadores por perfil, atalhos e tema em tela estreita", async ({browser})=>{
  const manager=await signIn(browser,"gestor");
  await expect(manager.getByText("CPK dos pneus")).toBeVisible();
  if(process.env.SYSWORK_CAPTURE) await manager.screenshot({path:"/tmp/central.png",animations:"disabled",fullPage:true});
  await manager.locator("button.theme").click();
  await expect(manager.locator("html")).toHaveAttribute("data-theme","dark");
  await manager.setViewportSize({width:360,height:800});
  expect(await manager.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(process.env.SYSWORK_CAPTURE) await manager.screenshot({path:"/tmp/central-dark.png",animations:"disabled",fullPage:true});
  await manager.getByRole("link",{name:"Abrir frota"}).click();
  await heading(manager,"Veículos");
  await manager.close();
  const operator=await signIn(browser,"borracheiro");
  await expect(operator.getByText("Inventário de pneus")).toBeVisible();
  await expect(operator.locator("main")).not.toContainText(/CPK|R\$/);
  await operator.close();
});
