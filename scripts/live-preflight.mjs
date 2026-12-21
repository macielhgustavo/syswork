// A prévia não executa migrations nem seed. Validar o destino antes de abrir os pools.
const env = process.env;
const preview = env.VERCEL === "1" &&
  (env.VERCEL_GIT_COMMIT_REF === "integration/web-enterprise" || env.NEXT_PUBLIC_SYSWORK_LIVE === "1");
let stage = "configuração";
async function verify() {
  if (preview) {
    if (env.VERCEL_ENV !== "preview" || env.APP_MODE !== "demo" ||
        env.VERCEL_GIT_COMMIT_REF !== "integration/web-enterprise" ||
        !/^[a-f0-9]{64}$/i.test(env.SYSWORK_MFA_KEY || "") || !env.PHOTO_SIGNING_KEY)
      throw Error();
    for (const value of [env.DATABASE_URL, env.IDENTITY_DATABASE_URL]) {
      const url = new URL(value);
      if (url.pathname !== "/syswork_web_enterprise" || url.search !== "?sslmode=verify-full")
        throw Error();
    }
  }
  stage = "conexões e papéis";
  const { createApi } = await import("../apps/api/src/application.ts");
  const { pool } = await import("../packages/db/index.ts");
  const { identity } = await import("../apps/api/src/identity.ts");
  const app = await createApi();
  try {
    await app.listen(0, "127.0.0.1");
    const base = (await app.getUrl()) + "/api/v1/";
    stage = "saúde";
    const health = await fetch(base + "health");
    if (!health.ok || (await health.json()).status !== "ok") throw Error();
    stage = "sessão";
    if ((await fetch(base + "me")).status !== 401) throw Error();
    stage = "isolamento";
    const db = await pool.connect();
    try {
      await db.query("begin read only");
      if ((await db.query("select 1 from vehicles limit 1")).rowCount) throw Error();
      const { rows: [sample] } = await db.query(`
        select tenant,branch,actor from memberships m join accounts a on a.id=m.actor
        where a.email='gestor@rotaazul.example' and m.role='gestor_frota' and m.active and a.active limit 1`);
      if (!sample) throw Error();
      await db.query("select set_config('app.tenant',$1,true),set_config('app.branch',$2,true),set_config('app.actor',$3,true)",
        [sample.tenant, sample.branch, sample.actor]);
      const { rows: [result] } = await db.query(`select exists(select from vehicles) and
        not exists(select from vehicles where tenant<>$1 or branch<>$2) ok`, [sample.tenant, sample.branch]);
      if (!result.ok) throw Error();
    } finally {
      await db.query("rollback");
      db.release();
    }
  } finally {
    await app.close();
    await Promise.all([pool.end(), identity.end()]);
  }
  console.log("Live: API, sessão e isolamento da filial verificados.");
}
const local = process.argv.includes("--local");
if (local && (env.VERCEL || env.APP_MODE !== "demo" ||
    ![env.DATABASE_URL,env.IDENTITY_DATABASE_URL].every(value => {
      const url = new URL(value);
      return url.hostname === "127.0.0.1" && url.pathname === "/syswork" && !url.search;
    }))) throw Error("Use a demonstração local do Compose.");
if (preview || local) {
  await verify().catch(() => {
    console.error("Live: verificação interrompida na etapa de " + stage);
    process.exitCode = 1;
  });
}
