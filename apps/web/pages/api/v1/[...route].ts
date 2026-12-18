import type { NextApiRequest, NextApiResponse } from "next";
import { request } from "node:http";
import { waitUntil } from "@vercel/functions";

export const config = {
  api: { bodyParser: false, externalResolver: true },
  maxDuration: 60,
};

async function initialize() {
  const { createApi } = await import("../../../../api/src/application");
  const api = await createApi();
  await api.init();
  return api.getHttpAdapter().getInstance();
}

let cached: ReturnType<typeof initialize> | undefined;

// Em desenvolvimento, o servidor Nest separado continua recebendo as chamadas.
function proxy(req: NextApiRequest, res: NextApiResponse) {
  const headers: Record<string, string> = {};
  for (const key of [
    "user-agent",
    "cookie",
    "authorization",
    "x-syswork-native",
    "origin",
    "content-type",
    "x-syswork-request",
    "x-syswork-member",
    "x-forwarded-for",
  ]) {
    const value = req.headers[key];
    if (typeof value === "string") headers[key] = value;
  }
  // Sem o IP real, o limite de login do Nest cairia no endereço local e valeria para todos.
  headers["x-forwarded-for"] ??= req.socket.remoteAddress || "127.0.0.1";
  const upstream = request(
    {
      hostname: "127.0.0.1",
      port: Number(process.env.API_PORT || 3101),
      method: req.method,
      path: req.url,
      headers,
      timeout: 25000,
    },
    (reply) => {
      res.statusCode = reply.statusCode || 503;
      for (const key of [
        "content-type",
        "content-disposition",
        "x-request-id",
        "cache-control",
        "set-cookie",
      ]) {
        const value = reply.headers[key];
        if (value) res.setHeader(key, value);
      }
      reply.pipe(res);
    },
  );
  upstream.on("timeout", () => upstream.destroy());
  upstream.on("error", () => unavailable(res));
  req.pipe(upstream);
}

function unavailable(res: NextApiResponse) {
  if (!res.headersSent)
    res
      .status(503)
      .json({
        code: "INDISPONIVEL",
        message: "API temporariamente indisponível.",
      });
  else res.end();
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (process.env.VERCEL !== "1") return proxy(req, res);

  if (!process.env.DATABASE_URL || !process.env.PHOTO_SIGNING_KEY)
    return unavailable(res);

  try {
    // Compartilhar apenas a aplicação. Sessão e escopo RLS são por transação.
    cached ??= initialize().catch((error) => {
      cached = undefined;
      throw error;
    });
    const nest = await cached;
    // O Next inclui o parâmetro [...route] na query. Express lê a URL original.
    Reflect.deleteProperty(req, "query");
    await new Promise<void>((resolve, reject) => {
      res.once("finish", resolve);
      res.once("close", resolve);
      res.once("error", reject);
      nest(req, res);
    });
    if (
      req.method === "POST" &&
      res.statusCode < 300 &&
      /\/(transitions|retry)(?:\?|$)/.test(req.url || "")
    ) {
      waitUntil(
        import("../../../../worker/src/drain")
          .then(({ drain }) => drain())
          .catch(() => console.error("worker.indisponivel")),
      );
    }
  } catch (error) {
    const code = (error as { code?: string }).code;
    console.error("api.indisponivel", code || (error as Error).name);
    unavailable(res);
  }
}
