import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { writeFile } from "node:fs/promises";
import { Client } from "pg";

test("inventário web: menus, controles, responsividade e acessibilidade", async ({
  browser,
}, info) => {
  test.setTimeout(600_000);
  expect(new URL(process.env.DATABASE_ADMIN_URL!).pathname).toMatch(
    /^\/sw_test_[a-f0-9]{32}$/,
  );
  const rows: object[] = [];
  const problems = new Set<string>();
  const seen = new Set<string>();
  let current = "";
  let trials = 0;
  async function visit(page: Page, key: string) {
    current = key;
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    if (
      await page
        .getByText(/Página indisponível|Seu perfil não permite esta consulta/)
        .count()
    )
      problems.add(`${key}: rota inválida`);
    const widths = [];
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const result = await page.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const controls = [
          ...document.querySelectorAll<HTMLElement>(
            "button,[role=button],summary,a[href]",
          ),
        ].filter(
          (el) =>
            el.checkVisibility({ visibilityProperty: true }) &&
            el.getClientRects().length,
        );
        return {
          excess: document.documentElement.scrollWidth - innerWidth,
          buttons: controls.filter((el) => el.matches("button,[role=button]"))
            .length,
          disabled: controls.filter((el) =>
            el.matches(":disabled,[aria-disabled=true]"),
          ).length,
          names: [
            ...new Set(
              controls.map((el) =>
                (
                  el.getAttribute("aria-label") ||
                  el.innerText ||
                  el.title ||
                  "—"
                )
                  .trim()
                  .slice(0, 80),
              ),
            ),
          ],
        };
      });
      if (result.excess > 0)
        problems.add(`${key}: excesso ${result.excess}px a ${width}px`);
      widths.push({ width, ...result });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const rules = [];
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      for (const v of violations) {
        rules.push({
          width,
          rule: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            detail: n.failureSummary,
          })),
        });
        problems.add(`${key}: ${v.id}`);
      }
    }
    const buttons = page.locator("button:visible,[role=button]:visible");
    const blocked = [];
    for (const button of await buttons.all()) {
      if (!(await button.isEnabled())) continue;
      trials++;
      try {
        await button.click({ trial: true, timeout: 1500 });
      } catch {
        const name =
          (await button.getAttribute("aria-label")) ||
          (await button.innerText());
        blocked.push(name);
        problems.add(`${key}: clique bloqueado ${name}`);
      }
    }
    rows.push({ key, widths, rules, blocked });
    console.log(
      key,
      widths[0].buttons,
      [...new Set(rules.map((r) => r.rule))].join(","),
    );
  }
  function monitor(page: Page) {
    page.on("pageerror", (e) => problems.add(`${current}: ${e.name}`));
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (
        r.status() >= 400 &&
        !(
          r.status() === 401 &&
          ["/api/v1/me", "/api/v1/platform"].includes(path)
        )
      )
        problems.add(`${current}: ${r.status()} ${path}`);
    });
  }
  const page = await (
    await browser.newContext({ reducedMotion: "reduce" })
  ).newPage();
  monitor(page);
  for (const path of ["/site", "/site/contato", "/", "/plataforma"]) {
    current = path;
    await page.goto(path);
    await visit(page, path);
  }
  await page.getByLabel("E-mail interno").fill("owner@test.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await page
    .getByLabel("Código de uso único")
    .fill(process.env.TEST_OPERATOR_CODE!);
  await page.getByRole("button", { name: "Acessar console" }).click();
  const tabs = page.locator("nav button");
  await expect(tabs).toHaveCount(7);
  for (const tab of await tabs.all()) {
    current = "console/" + (await tab.innerText());
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
    await visit(page, current);
  }
  current = "console/Retenção";
  const db = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await db.connect();
  try {
    await db.query(`insert into retention_holds(reason,created_by,created_at)
      select 'Teste guarda '||n,id,now()-n*interval '1 minute'
      from platform_users cross join generate_series(1,52) n where email='owner@test.example'`);
    await db.query(`update retention_holds set released_at=now(),released_by=created_by,
      release_reason='Encerramento sintético'
      where reason like 'Teste guarda %' and reason<>'Teste guarda 52'`);
    const active = await db.query(
      "select id from retention_holds where released_at is null and reason='Teste guarda 52'",
    );
    expect(active.rowCount).toBe(1);
    await page.reload();
    await page.getByRole("button", { name: "Retenção", exact: true }).click();
    await expect(
      page.getByText("Histórico de liberações", { exact: true }),
    ).toBeVisible();
    const hold = page.locator("article").filter({ hasText: "Teste guarda 52" });
    await expect(
      hold.getByRole("button", { name: "Liberar bloqueio" }),
    ).toBeEnabled();
    await page.getByText("Histórico de liberações", { exact: true }).click();
    await page.getByRole("button", { name: "Próximas liberações" }).click();
    await expect(page.getByText(/Teste guarda 51 — liberado/)).toBeVisible();
    await expect(hold).toBeVisible();
    await page.getByRole("button", { name: "Liberações anteriores" }).click();
    await expect(page.getByText(/Teste guarda 1 — liberado/)).toBeVisible();
  } finally {
    await db.end();
  }
  await page.context().close();
  for (const group of ["rotaazul", "aurora"]) {
    const app = await (
      await browser.newContext({
        reducedMotion: "reduce",
        viewport: { width: 1440, height: 900 },
      })
    ).newPage();
    current = group;
    monitor(app);
    await app.goto("/");
    await app
      .getByLabel("E-mail", { exact: true })
      .fill(`admin@${group}.example`);
    await app
      .getByLabel("Senha", { exact: true })
      .fill(process.env.DEMO_PASSWORD!);
    await app.getByRole("button", { name: "Entrar", exact: true }).click();
    const links = app.locator('nav a[href^="#/"]');
    await links.first().waitFor({ state: "attached" });
    const paths = await links.evaluateAll((ls) =>
      ls.map((l) => l.getAttribute("href")!),
    );
    expect(paths.length).toBeGreaterThanOrEqual(group === "aurora" ? 12 : 17);
    if (group === "aurora") paths.push("#/avisos", "#/nova");
    for (const path of new Set(paths)) {
      current = group + path;
      const link = app.locator(`nav a[href="${path}"]`).first();
      if (await link.count()) {
        if (!(await link.isVisible()))
          await link.locator("xpath=..").locator(".foldNav").click();
        await link.click();
      } else await app.goto("/" + path);
      await expect(app).toHaveURL((url) => url.hash === path);
      await app.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      await visit(app, current);
      if (path === "#/customers") {
        const search = app.getByLabel("Buscar cadastro");
        const records = app.locator("main tbody tr");
        const total = await records.count();
        expect(total).toBeGreaterThan(0);
        await search.fill("sem-resultado-xyz");
        await expect(records).toHaveCount(0);
        await search.fill("active");
        await expect(records).toHaveCount(0);
        await search.clear();
        const first = await records.first().locator("td").first().innerText();
        await search.fill(`  ${first.toUpperCase()}  `);
        await expect(records.first()).toContainText(first);
        await search.clear();
      }
      seen.add(current);
    }
    await app.context().close();
  }
  await writeFile(
    info.outputPath("inventario.json"),
    JSON.stringify({ rows, problems: [...problems] }, null, 2),
  );
  console.log(
    "Telas",
    rows.length,
    "rotas internas",
    seen.size,
    "testes de clique sem disparo",
    trials,
  );
  expect([...problems]).toEqual([]);
});

test("pneus: confronta filtro de risco com o inventário além da primeira página", async ({
  page,
}) => {
  const url = new URL(process.env.DATABASE_ADMIN_URL!);
  expect(url.pathname).toMatch(/^\/sw_test_[a-f0-9]{32}$/);
  await page.goto("/");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("gestor@rotaazul.example");
  await page
    .getByLabel("Senha", { exact: true })
    .fill(process.env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Resumo da filial" }),
  ).toBeVisible();
  const { tenant, branch } = await (
    await page.request.get("/api/v1/me")
  ).json();
  const db = new Client({ connectionString: url.href });
  await db.connect();
  try {
    await db.query(
      `with sample as (
      select tenant,branch,model,size from tires where tenant=$1 and branch=$2 limit 1
    ), added as (
      insert into tires(tenant,branch,fire_number,model,size)
      select tenant,branch,'AAA-'||n,model,size from sample cross join generate_series(1,201) n returning id,tenant
    ) insert into tire_lives(tenant,tire,life) select tenant,id,0 from added`,
      [tenant, branch],
    );
    const total = (
      await db.query(
        "select count(*)::int n from tires where tenant=$1 and branch=$2",
        [tenant, branch],
      )
    ).rows[0].n;
    const summary = await (
      await page.request.get("/api/v1/frota/summary")
    ).json();
    expect(summary.tires).toBe(total);
    expect(summary.critical).toBeGreaterThan(0);
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Pneus", exact: true })
      .click();
    await expect(page.locator(".tireRow")).toHaveCount(200);
    await expect(
      page.getByText(`${total} pneus`, { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Próxima página" }).click();
    await expect(page.locator(".tireRow")).toHaveCount(total - 200);
    await expect(
      page.locator(".tireRow").filter({ hasText: "TX-0105" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Sulco/ }).click();
    await expect(page.locator(".tireRow").first()).toContainText("TX-0105");
    await page.getByLabel("Condição do pneu").selectOption("critico");
    await expect(page.locator(".tireRow")).toHaveCount(summary.critical);
    const visible = await page.locator(".tireRow").count();
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await page.getByLabel("Buscar pneu").fill("tx-0105");
    await expect(page.locator(".tireRow")).toHaveCount(1);
    await expect(page.locator(".tireRow")).toContainText("TX-0105");
    console.log({ total, critical: summary.critical, visible });
    expect(visible).toBeGreaterThan(0);
    const tire = (await page.locator(".tireRow").getAttribute("href"))!.split(
      "/",
    )[2];
    const { actor } = await (await page.request.get("/api/v1/me")).json();
    await db.query(
      `insert into tire_movements(tenant,branch,tire,life,type,actor,reason,at)
      select $1,$2,$3,0,'conserto',$4,'Histórico sintético '||n,now()-interval '10 years'
      from generate_series(1,101) n`,
      [tenant, branch, tire, actor],
    );
    await db.query(
      `insert into tire_inspections(tenant,branch,tire,life,actor,groove_ext,groove_center,groove_int,pressure_psi,at)
      select $1,$2,$3,0,$4,90,90,90,100,now()-interval '10 years'
      from generate_series(1,21) n`,
      [tenant, branch, tire, actor],
    );
    await page.locator(".tireRow").click();
    for (const [title, label, table] of [
      [
        "Histórico de movimentações",
        "Carregar movimentações anteriores",
        "tire_movements",
      ],
      ["Aferições", "Carregar aferições anteriores", "tire_inspections"],
    ]) {
      const section = page
        .locator("section")
        .filter({
          has: page.getByRole("heading", { name: title, exact: true }),
        })
        .last();
      const count = (
        await db.query(`select count(*)::int n from ${table} where tire=$1`, [
          tire,
        ])
      ).rows[0].n;
      await section.getByRole("button", { name: label }).click();
      await expect(section.locator("article.fleetLine")).toHaveCount(count);
      await expect(section.getByRole("button", { name: label })).toHaveCount(0);
    }
  } finally {
    await db.end();
  }
});
