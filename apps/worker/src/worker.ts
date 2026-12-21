import { excelDocument } from "../../../packages/domain/excel";
import { randomUUID } from "node:crypto";
import { servicePool, workerTransaction as transaction, setScope, type Scope } from "../../../packages/db";
type Unit = Pick<Scope, "tenant" | "branch">;
type Job = {
  id: string;
  order_id: string;
  version: number;
  payload: object;
  lease: string;
  attempts: number;
};
async function inUnit<T>(
  unit: Unit,
  fn: (db: import("../../../packages/db").Db) => Promise<T>,
) {
  return transaction(async (db) => {
    await setScope(db, unit);
    return fn(db);
  });
}
export interface Adapter {
  deliver(unit: Unit, job: Job): Promise<void>;
}
// Local SQL projection models a workbook. Its commit is independent of the outbox acknowledgement.
export const localExcel: Adapter = {
  async deliver(unit, job) {
    await inUnit(unit, async (db) => {
      await db.query(
        `insert into excel_mock(external_id,version,document) values($1,$2,$3) on conflict(tenant,branch,external_id) do update set version=excluded.version,document=excluded.document where excel_mock.version<excluded.version`,
        [job.order_id, job.version, excelDocument(job.payload)],
      );
    });
  },
};
export async function runOne(unit: Unit, adapter = localExcel) {
  const job = await inUnit(
    unit,
    async (db) =>
      (
        await db.query<Job>(
          `update outbox set lease=$1,status='processando',attempts=attempts+1,available_at=now()+interval '30 seconds'
 where id=(select id from outbox where status in('pendente','processando') and available_at<=now() order by available_at,id for update skip locked limit 1) returning *`,
          [randomUUID()],
        )
      ).rows[0],
  );
  if (!job) return false;
  try {
    await adapter.deliver(unit, job);
    await inUnit(unit, (db) =>
      db.query(
        "update outbox set status='sincronizado',last_error=null,lease=null where id=$1 and lease=$2",
        [job.id, job.lease],
      ),
    );
  } catch {
    await inUnit(unit, (db) =>
      db.query(
        "update outbox set status=case when attempts>=6 then 'falha' else 'pendente' end,last_error='Falha no adaptador local',available_at=now()+least(300,power(2,attempts)) * interval '1 second',lease=null where id=$1 and lease=$2",
        [job.id, job.lease],
      ),
    );
  }
  return true;
}
export async function sweep() {
  const units = (
    await servicePool("worker").query(
      "select b.tenant,b.id branch from branches b join organizations o on o.id=b.tenant where b.active and o.active",
    )
  ).rows;
  let n = 0;
  for (const u of units) if (await runOne(u)) n++;
  return n;
}
