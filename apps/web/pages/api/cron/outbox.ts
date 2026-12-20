import { randomUUID, timingSafeEqual } from "node:crypto";
import type { NextApiRequest, NextApiResponse } from "next";

export const config = { maxDuration: 60 };

export default async function outbox(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from("Bearer " + secret);
  const received = Buffer.from(req.headers.authorization || "");
  if (
    req.method !== "GET" ||
    !secret ||
    received.length !== expected.length ||
    !timingSafeEqual(received, expected)
  )
    return res.status(401).end();

  const correlationId = randomUUID();
  const started = Date.now();
  res.setHeader("X-Request-Id", correlationId);
  try {
    const { drain } = await import("../../../../worker/src/drain");
    const result = await drain("cron");
    console.info(JSON.stringify({
      event: "outbox.completed", correlationId, durationMs: Date.now() - started, ...result,
    }));
    res.status(200).json(result);
  } catch {
    console.error(JSON.stringify({
      event: "outbox.failed", correlationId, durationMs: Date.now() - started,
    }));
    res.status(503).json({ code: "INDISPONIVEL", correlationId });
  }
}
