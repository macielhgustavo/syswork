import {signalSweep} from "../../../packages/db/signals";
import {preventiveSweep} from "../../../packages/db/preventive";
let nextSweep = 0;
import { setTimeout } from "node:timers/promises";
import { pool, requireRestrictedRole } from "../../../packages/db";
import { sweep } from "./worker";
let running = true;
process.on("SIGTERM", () => {
  running = false;
});
process.on("SIGINT", () => {
  running = false;
});
async function main() {
  await requireRestrictedRole();
  while (running) {
    try {
      if(Date.now()>=nextSweep){nextSweep=Date.now()+60000; await preventiveSweep(); await signalSweep()}
      if (!(await sweep())) await setTimeout(1500);
    } catch {
      console.error(JSON.stringify({ event: "worker.indisponivel" }));
      await setTimeout(5000);
    }
  }
  await pool.end();
}
void main();
