import { Client } from "pg";

// Somente no banco descartável criado para esta suíte.
export async function readFixture(sql: string, id: string) {
  const url = new URL(process.env.DATABASE_ADMIN_URL!);
  if (!/^\/sw_test_[a-f0-9]{32}$/.test(url.pathname))
    throw Error("Consulta exige banco descartável.");
  const db = new Client({ connectionString: url.href });
  await db.connect();
  try {
    await db.query("begin read only");
    return (await db.query(sql, [id])).rows;
  } finally {
    await db.end();
  }
}
