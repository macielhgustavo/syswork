import { pool } from "./index";

// O expurgo pode percorrer tabelas maiores que as do fluxo HTTP. A função SQL
// só executa com política aprovada, respeita bloqueios e registra evidência.
export async function retentionSweep() {
  const client = await pool.connect();
  try {
    await client.query("set statement_timeout = 0");
    const result = await client.query("select retention_tick() result");
    return result.rows[0]?.result;
  } finally {
    await client.query("reset statement_timeout").catch(() => undefined);
    client.release();
  }
}
