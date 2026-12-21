import { Client } from "pg";
import { randomUUID, randomBytes } from "node:crypto";
import { setScope, pool } from "./index";
import { hashPassword, type Actor } from "../../apps/api/src/security";
import { saveDraft, move } from "../../apps/api/src/orders";
import { createVehicle, inspectTire, moveTire, registerTire } from "../../apps/api/src/frota";
import type { State } from "../domain";
async function seedFleet(owner: Client, password: string) {
  const find = async (sql: string, p: unknown[]) =>
    (await owner.query(sql, p)).rows[0]?.id as string | undefined;
  const models: string[] = [];
  for (const [brand, list] of Object.entries({
    Michelin: ["X Multi Z", "X Multi D"],
    Bridgestone: ["R268", "M840"],
    Pirelli: ["FR85", "TH85"],
    Goodyear: ["KMax S", "KMax D"],
  })) {
    const b =
      (await find("select id from tire_brands where lower(name)=lower($1)", [brand])) ??
      (await find("insert into tire_brands(name) values($1) returning id", [brand]))!;
    for (const m of list)
      models.push(
        (await find("select id from tire_models where brand=$1 and lower(name)=lower($2)", [b, m])) ??
          (await find("insert into tire_models(brand,name) values($1,$2) returning id", [b, m]))!,
      );
  }
  const sizes: string[] = [];
  for (const s of ["295/80 R22.5", "275/80 R22.5"])
    sizes.push(
      (await find("select id from tire_sizes where upper(replace(name,' ',''))=upper(replace($1,' ',''))", [s])) ??
        (await find("insert into tire_sizes(name) values($1) returning id", [s]))!,
    );
  const retreader =
    (await find("select id from retreaders where lower(name)=lower($1)", ["Recapadora Serra Azul"])) ??
    (await find("insert into retreaders(name) values($1) returning id", ["Recapadora Serra Azul"]))!;

  for (const [slug, label, unit, code] of [
    ["rotaazul", "Transportes Rota Azul", "Filial Campinas", "RTA"],
    ["cargasul", "Cargas Sul", "Matriz Curitiba", "CGS"],
  ]) {
    if ((await owner.query("select id from organizations where slug=$1", [slug])).rowCount)
      continue;
    const tenant = (
      await owner.query(
        "insert into organizations(name,slug,segment) values($1,$2,'transportadora') returning id",
        [label + " · Demo", slug],
      )
    ).rows[0].id;
    const branch = (
      await owner.query("insert into branches(tenant,name) values($1,$2) returning id", [tenant, unit])
    ).rows[0].id;
    let admin!: Actor;
    for (const [role, prefix, name] of [
      ["admin", "admin", "Helena Prado"],
      ["gestor_frota", "gestor", "Ana Duarte"],
      ["borracheiro", "borracheiro", "Caio Nunes"],
      ["financeiro", "financeiro", "Lia Matos"],
      ["motorista", "motorista", "Davi Rocha"],
      ["comprador","compras","Compras Demo"],
      ["almoxarife","deposito","Depósito Demo"],
      ["tecnico_frota","manutencao","Sara Freitas"],
    ]) {
      const actor = (
        await owner.query("insert into accounts(email,name,password) values($1,$2,$3) returning id", [
          prefix + "@" + slug + ".example",
          name,
          password,
        ])
      ).rows[0].id;
      const member = (
        await owner.query(
          "insert into memberships(tenant,branch,actor,role) values($1,$2,$3,$4) returning id",
          [tenant, branch, actor, role],
        )
      ).rows[0].id;
      if (role === "admin")
        admin = {
          actor, member, role, tenant, branch, name,
          org: label + " · Demo", unit, timezone: "America/Sao_Paulo",
          segment: "transportadora", correlation: randomUUID(), expires_at: new Date(),
        };
    }
    await setScope(owner as any, admin);
    const db = owner as any;
    const vehicle = (kind: string, layout: string, plate: string, km: number, model: string) =>
      createVehicle(db, admin, {
        mutationId: randomUUID(), plate, kind: kind as any, axleLayout: layout,
        spares: 1, odometerKm: km, brand: "Marca sintética", model, year: 2022,
      });
    const tire = async (fire: string, i: number, cost = 220000) =>
      registerTire(db, admin, {
        mutationId: randomUUID(), fireNumber: fire, model: models[i % models.length],
        size: sizes[0], dot: "1123", life: 0, costCents: cost,
      });
    const move = async (id: string, version: number, type: string, extra: Record<string, unknown> = {}) =>
      (await moveTire(db, admin, id, {
        mutationId: randomUUID(), baseVersion: version, type: type as any,
        costCents: 0, reason: "", ...extra,
      } as any)).version;

    const cavalo = await vehicle("cavalo", "cavalo_6x2", code + "1B23", 300000, "Cavalo sintético 6x2");
    const carreta = await vehicle("carreta", "carreta_3e", code + "2C34", 150000, "Carreta sintética 3 eixos");
    const truck = await vehicle("truck", "truck_6x2", code + "3D45", 50000, "Truck sintético 6x2");
    const slots = ["1E","1D","2EE","2EI","2DI","2DE","3EE","3EI","3DI","3DE","E1"];
    const mounted: string[] = [];
    for (const [i, position] of slots.entries()) {
      const t = await tire("TX-" + String(101 + i).padStart(4, "0"), i);
      await move(t.id, t.version, "montagem", { vehicle: cavalo.id, position, odometerKm: 300000 });
      mounted.push(t.id);
    }
    for (const [i, position] of ["1EE","1EI","1DI","1DE"].entries()) {
      const t = await tire("TX-" + String(151 + i).padStart(4, "0"), i + 1);
      await move(t.id, t.version, "montagem", { vehicle: carreta.id, position, odometerKm: 150000 });
    }
    for (const [i, n] of ["TX-0201", "TX-0202"].entries()) await tire(n, i);
    // Pneu com uma recapagem concluída
    let r = await tire("TX-0301", 2);
    let v = await move(r.id, r.version, "montagem", { vehicle: truck.id, position: "1E", odometerKm: 50000 });
    v = await move(r.id, v, "retirada", { odometerKm: 80000 });
    v = await move(r.id, v, "envio_recapagem", { retreader });
    await move(r.id, v, "retorno_recapagem", { costCents: 65000, retreader });
    // Pneu descartado
    r = await tire("TX-0401", 3);
    v = await move(r.id, r.version, "montagem", { vehicle: truck.id, position: "1D", odometerKm: 80000 });
    v = await move(r.id, v, "retirada", { odometerKm: 85000 });
    await move(r.id, v, "descarte", { reason: "Corte lateral irrecuperável (sintético)." });
    // Aferições: a primeira leva o hodômetro do cavalo a 412.880 km
    const grooves = { "2DI": [18, 14, 20], "2EE": [42, 45, 40] } as Record<string, number[]>;
    for (const [i, id] of mounted.entries()) {
      const g = grooves[slots[i]] ?? [80 - i, 78 - i, 79 - i];
      await inspectTire(db, admin, id, {
        mutationId: randomUUID(), grooveExt: g[0], grooveCenter: g[1], grooveInt: g[2],
        pressurePsi: 105 + (i % 4), odometerKm: 412880,
      });
    }
  }
}async function seed() {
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
      // Transaction-only synthetic context for the session-bound business helpers.
      const seedDigest=randomBytes(32).toString("hex");
      await owner.query("insert into sessions(token,member,expires_at) values($1,$2,now()+interval '1 hour')",[seedDigest,admin.member]);
      await owner.query("select set_config('app.actor',$1,true),set_config('app.session',$2,true)",[admin.actor,seedDigest]);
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
      await owner.query("delete from sessions where token=$1",[seedDigest]);
      await owner.query("select set_config('app.session','',true),set_config('app.actor','',true)");
    }
    await seedFleet(owner, password);
    await owner.query("commit");
    console.log("Dados sintéticos disponíveis para aurora, horizonte, rotaazul e cargasul.");
  } catch (e) {
    await owner.query("rollback");
    throw e;
  } finally {
    await owner.end();
    await pool.end();
  }
}
seed().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
