import { pool } from "../../../packages/db";

export async function monitor<T>(
  source: "worker" | "cron",
  cycle: () => Promise<T>,
) {
  try {
    const result = await cycle();
    await pool.query("select record_operation($1,true)", [source]);
    return result;
  } catch (error) {
    console.error(JSON.stringify({ event: "operation.failed", source }));
    await pool
      .query("select record_operation($1,false)", [source])
      .catch(() => undefined);
    throw error;
  }
}
