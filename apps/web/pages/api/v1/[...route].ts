import { randomUUID } from "node:crypto";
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
  ]) {
    const value = req.headers[key];
    if (typeof value === "string") headers[key] = value;
  }
  // Sem o IP real, o limite de login do Nest cairia no endereço local e valeria para todos.
  headers["x-forwarded-for"] = req.socket.remoteAddress || "127.0.0.1";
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
  upstream.on("error", () => unavailable(res, "proxy"));
  req.pipe(upstream);
}

function unavailable(res: NextApiResponse, stage: "proxy" | "config" | "runtime") {
  const correlationId = res.getHeader("x-request-id") || randomUUID();
  // Campos controlados. Nunca registrar URL, parâmetros, conteúdo de exceção ou valores de configuração.
  console.error(JSON.stringify({
    event: "api.indisponivel",
    stage,
    correlationId,
    ...(stage === "config" && {
      databaseConfigured: Boolean(process.env.DATABASE_URL),
      signingKeyConfigured: Boolean(process.env.PHOTO_SIGNING_KEY),
    }),
  }));
  if (res.headersSent) return res.end();
  res.setHeader("x-request-id", correlationId);
  res.setHeader("Cache-Control", "private, no-store");
  res.status(503).json({
    code: "INDISPONIVEL",
    message: "API temporariamente indisponível.",
    correlationId,
  });
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (process.env.VERCEL !== "1") return proxy(req, res);

  if (!process.env.DATABASE_URL || !process.env.PHOTO_SIGNING_KEY)
    return unavailable(res, "config");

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
    } else if (
      process.env.VERCEL_ENV === "preview" &&
      process.env.VERCEL_GIT_COMMIT_REF === "integration/live" &&
      res.writableFinished && res.statusCode >= 200 && res.statusCode < 300 &&
      ((req.method === "POST" && req.url === "/api/v1/login") ||
        (req.method === "GET" && req.url === "/api/v1/frota/summary"))
    ) {
      // Preview não recebe o cron de produção. Reaproveitar locks, intervalo
      // por destinatário e tentativas do worker após uma sessão autenticada.
      waitUntil(
        import("../../../../../packages/db/signals")
          .then(({ signalSweep }) => signalSweep(Date.now() + 10000))
          .catch(() => console.error("live.alertas.indisponivel")),
      );
    }
  } catch {
    unavailable(res, "runtime");
  }
}
