import { timingSafeEqual } from "node:crypto";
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

  const { drain } = await import("../../../../worker/src/drain");
  res.status(200).json(await drain());
}
