import { Client } from "pg";
import { randomUUID } from "node:crypto";
import { setScope, pool } from "./index";
import { hashPassword, prisma, type Actor } from "../../apps/api/src/security";
import { saveDraft, move } from "../../apps/api/src/orders";
import type { State } from "../domain";
async function seed() {
  if (process.env.APP_MODE !== "demo" || !process.env.DEMO_PASSWORD)
    throw Error("Seed disponível apenas com APP_MODE=demo e DEMO_PASSWORD.");
  const owner = new Client({
    connectionString: process.env.DATABASE_ADMIN_URL,
  });
  await owner.connect();
  const password = await hashPassword(process.env.DEMO_PASSWORD);
  try {
    await owner.query("begin");
    await owner.query("select pg_advisory_xact_lock(420522)");
    for (const [slug, label, code] of [
      ["aurora", "Oficina Aurora", "A"],
      ["horizonte", "Oficina Horizonte", "H"],
    ]) {
      if (
        (
          await owner.query("select id from organizations where slug=$1", [
            slug,
          ])
        ).rowCount
      )
        continue;
      const tenant = (
        await owner.query(
          "insert into organizations(name,slug) values($1,$2) returning id",
          [label + " · Demo", slug],
        )
      ).rows[0].id;
      const branch = (
        await owner.query(
          "insert into branches(tenant,name) values($1,'Unidade Central') returning id",
          [tenant],
        )
      ).rows[0].id;
      let admin: Actor | undefined,
        tech = "";
      for (const [role, prefix, name] of [
        ["admin", "admin", "Marina Alves"],
        ["tecnico", "tecnico", "Caio Lima"],
        ["financeiro", "financeiro", "Lia Souza"],
        ["atendimento", "atendimento", "Rui Reis"],
      ]) {
        const email = prefix + "@" + slug + ".example";
        const actor = (
          await owner.query(
            "insert into accounts(email,name,password) values($1,$2,$3) returning id",
            [email, name, password],
          )
        ).rows[0].id;
        const member = (
          await owner.query(
            "insert into memberships(tenant,branch,actor,role) values($1,$2,$3,$4) returning id",
            [tenant, branch, actor, role],
          )
        ).rows[0].id;
        if (role === "admin")
          admin = {
            actor,
            member,
            role,
            tenant,
            branch,
            name,
            org: label + " · Demo",
            unit: "Unidade Central",
            timezone: "America/Sao_Paulo",
            segment: "oficina",
            correlation: randomUUID(),
            expires_at: new Date(),
          };
        if (role === "tecnico") tech = actor;
      }
      if (!admin) throw Error("Administrador sintético ausente.");
      await setScope(owner as any, admin);
      const services = [];
      for (const [name, price] of [
        ["Alinhamento dianteiro", 15000],
        ["Balanceamento", 4500],
        ["Cambagem", 8000],
        ["Alinhamento tração", 14000],
        ["Alinhamento truck", 18000],
        ["Alinhamento eixo", 11000],
        ["Troca de terminal", 6500],
      ]) {
        services.push(
          (
            await owner.query(
              "insert into services(name,price) values($1,$2) returning id,price",
              [name, price],
            )
          ).rows[0],
        );
      }
      const vehicles = [];
      for (const [i, name] of [
        "Transportes Ipê",
        "Logística Estrela",
        "Frota Vereda",
        "Expresso Cedro",
        "Via Norte",
        "Rota do Sol",
      ].entries()) {
        const customer = (
          await owner.query(
            "insert into customers(name) values($1) returning id",
            [name + " · Demo"],
          )
        ).rows[0].id;
        const fleet = (
          await owner.query(
            "insert into fleets(customer,name) values($1,$2) returning id",
            [customer, "Frota " + (i + 1)],
          )
        ).rows[0].id;
        await owner.query(
          "insert into contacts(customer,name,contact) values($1,$2,$3)",
          [
            customer,
            "Contato sintético " + (i + 1),
            "operacao" + i + "@example.invalid",
          ],
        );
        vehicles.push(
          (
            await owner.query(
              "insert into vehicles(customer,plate,model,fleet,fleet_id) values($1,$2,$3,$4,$5) returning id",
              [
                customer,
                code + "BC" + i + "D2" + i,
                ["Ford Cargo", "VW Delivery", "Volvo FH"][i % 3],
                "Frota " + (i + 1),
                fleet,
              ],
            )
          ).rows[0].id,
        );
      }
      const path: State[] = [
        "aberta",
        "atribuida",
        "execucao",
        "revisao",
        "concluida",
      ];
      for (let i = 0; i < 18; i++) {
        const id = randomUUID(),
          quantity = 1000,
          service = services[i % services.length];
        await saveDraft(owner as any, admin, id, 0, {
          vehicle: vehicles[i % 6],
          assignee: tech,
          driver: "",
          seller: "",
          fleet: "",
          km: 12000 + i * 641,
          occurrence: "",
          method: "Pix",
          discount: 0,
          lines: [
            { service: service.id, expectedPrice: service.price, quantity },
          ],
        });
        const days = [6, 6, 5, 5, 5, 4, 4, 3, 3, 3, 2, 2, 2, 1, 1, 0, 0, 0][i];
        await owner.query(
          "update orders set opened_at=now()-$2*interval '1 day' where id=$1",
          [id, days],
        );
        const steps = [5, 5, 3, 5, 4, 5, 3, 0, 5, 2, 5, 4, 3, 5, 1, 5, 2, 3][i];
        let version = 1;
        for (const next of path.slice(0, steps)) {
          await move(owner as any, admin, id, {
            mutationId: randomUUID(),
            baseVersion: version++,
            next,
            reason: "",
          });
        }
        if (i === 7)
          await move(owner as any, admin, id, {
            mutationId: randomUUID(),
            baseVersion: 1,
            next: "cancelada",
            reason: "Cancelamento sintético de demonstração.",
          });
        if (steps === 5 && i % 2 === 0)
          await owner.query(
            "insert into payments(order_id,actor,amount,method) values($1,$2,$3,'Pix')",
            [id, admin.actor, service.price],
          );
      }
    }
    await owner.query("commit");
    console.log("Dados sintéticos disponíveis para aurora e horizonte.");
  } catch (e) {
    await owner.query("rollback");
    throw e;
  } finally {
    await owner.end();
    await pool.end();
    await prisma.$disconnect();
  }
}
seed().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
