import { signalSweep } from "../../../packages/db/signals";
import { preventiveSweep } from "../../../packages/db/preventive";
import { requireRestrictedRole } from "../../../packages/db";
import { retentionSweep } from "../../../packages/db/retention";
import { sweep } from "./worker";
import { monitor } from "./monitor";

// Uma execução curta reaproveita leases e SKIP LOCKED do worker contínuo.
export async function drain(trigger: "cron" | "request") {
  await requireRestrictedRole();
  // Uma requisição bem-sucedida não comprova que o agendamento diário rodou.
  return trigger === "cron" ? monitor("cron", cycle) : cycle();
}
async function cycle() {
  await preventiveSweep();
  const until = Date.now() + 20000;
  let processed = 0;
  for (let i = 0; i < 20 && Date.now() < until; i++) {
    const count = await sweep();
    processed += count;
    if (count === 0) break;
  }
  return {
    processed,
    alerts: await signalSweep(Date.now() + 10000),
    retention: await retentionSweep(),
  };
}
