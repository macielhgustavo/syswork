// Runs only in the disposable integration database. Terminate after committing the workbook effect.
import { runOne, localExcel } from "../apps/worker/src/worker";
async function main() {
  if (
    !/^\/sw_test_[a-f0-9]{32}$/.test(
      new URL(process.env.DATABASE_URL!).pathname,
    )
  )
    throw Error("Banco de teste obrigatório.");
  const unit = { tenant: process.argv[2], branch: process.argv[3] };
  await runOne(unit, {
    async deliver(u, j) {
      await localExcel.deliver(u, j);
      process.exit(73);
    },
  });
}
void main();
