import { servicePool } from "./index";

// O expurgo pode percorrer tabelas maiores que as do fluxo HTTP. A função SQL
// só executa com política aprovada, respeita bloqueios e registra evidência.
export async function retentionSweep() {
  const client = await servicePool("worker").connect();
  try {
    await client.query("set statement_timeout = '20s'");
    const result = await client.query("select retention_tick() result");
    const run = result.rows[0]?.result;
    if (run?.state === "falha") {
      console.error(JSON.stringify({event:"retention.failed",run:run.run}));
      throw Error("Falha registrada no processamento da retenção.");
    }
    return run;
  } finally {
    await client.query("reset statement_timeout").catch(() => undefined);
    client.release();
  }
}
