// Gate de leitura no executor de build. Sem segredos nos logs ou servidor externo.
if (process.env.VERCEL === "1" && process.env.VERCEL_GIT_COMMIT_REF === "integration/live") {
  let stage = "inicialização";
  const verify = async () => {
    const { tsImport } = await import("tsx/esm/api");
    const api = await tsImport("../apps/api/src/application.ts", import.meta.url);
    const db = await tsImport("../packages/db/index.ts", import.meta.url);
    const { createApi } = api.default || api;
    const { pool } = db.default || db;
    stage = "conexão e papel";
    const app = await createApi();
    try {
      stage = "health";
      await app.listen(0, "127.0.0.1");
      const url = await app.getUrl();
      const health = await fetch(url + "/api/v1/health");
      if (!health.ok || (await health.json()).status !== "ok") throw Error();
      stage = "sessão";
      const session = await fetch(url + "/api/v1/me");
      if (session.status !== 401) throw Error();
      stage = "isolamento";
      const client = await pool.connect();
      try {
        await client.query("begin read only");
        if ((await client.query("select 1 from vehicles limit 1")).rowCount) throw Error();
        stage = "leitura";
        const {rows} = await client.query(
          "select tenant,branch,actor from memberships m join accounts a on a.id=m.actor where a.email=$1 and m.role='gestor_frota' and m.active and a.active limit 1",
          ["gestor@rotaazul.example"],
        );
        if (rows.length) {
          const { tenant, branch, actor } = rows[0];
          await client.query("select set_config('app.tenant',$1,true),set_config('app.branch',$2,true),set_config('app.actor',$3,true)", [tenant,branch,actor]);
          const sample = await client.query("select (select count(*) from vehicles) fleet,(select count(*) from tires) tires,(select count(*) from tire_inspections) readings");
          console.log("LIVE: leitura restrita no Neon", sample.rows[0]);
        }
        console.log("LIVE: API ok, sem sessao 401, RLS sem escopo ok");
      } finally {
        await client.query("rollback");
        client.release();
      }
    } finally {
      await app.close();
      await pool.end();
    }
  };
  verify().then(() => process.exit(0)).catch(() => {
    console.error("LIVE: falha no teste privado de API e banco. Publicação interrompida.",stage);
    process.exit(1);
  });
}
