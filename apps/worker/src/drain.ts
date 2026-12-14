import { requireRestrictedRole } from "../../../packages/db";
import { sweep } from "./worker";

// Uma execução curta reaproveita leases e SKIP LOCKED do worker contínuo.
export async function drain() {
  await requireRestrictedRole();
  const until = Date.now() + 20000;
  let processed = 0;
  for (let i = 0; i < 20 && Date.now() < until; i++) {
    const count = await sweep();
    processed += count;
    if (count === 0) break;
  }
  return { processed };
}
