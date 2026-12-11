import { z } from "zod";
import { methods } from "../domain";
export const policyOutput = z.object({
  discount_bps: z.int().min(0).max(10000),
  allow_reopen: z.boolean(),
  require_km: z.boolean(),
  require_photo: z.boolean(),
  require_method: z.boolean(),
  methods: z.array(z.enum(methods)),
  timezone: z.string(),
});
