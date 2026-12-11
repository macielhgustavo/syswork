import type { NextRequest } from "next/server";
export const dynamic = "force-dynamic";
async function proxy(
  req: NextRequest,
  { params }: { params: Promise<{ route: string[] }> },
) {
  const { route } = await params;
  const headers = new Headers();
  for (const key of [
    "cookie",
    "origin",
    "content-type",
    "x-syswork-request",
    "x-syswork-member",
  ]) {
    const v = req.headers.get(key);
    if (v) headers.set(key, v);
  }
  const url =
    "http://127.0.0.1:" +
    Number(process.env.API_PORT || 3101) +
    "/api/v1/" +
    route.map(encodeURIComponent).join("/") +
    req.nextUrl.search;
  try {
    const init: RequestInit & { duplex?: string } = {
      method: req.method,
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(25000),
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = req.body;
      init.duplex = "half";
    }
    const upstream = await fetch(url, init);
    const outgoing = new Headers();
    for (const k of [
      "content-type",
      "content-disposition",
      "x-request-id",
      "cache-control",
      "set-cookie",
    ]) {
      const v = upstream.headers.get(k);
      if (v) outgoing.set(k, v);
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: outgoing,
    });
  } catch {
    return Response.json(
      { code: "INDISPONIVEL", message: "API temporariamente indisponível." },
      { status: 503 },
    );
  }
}
export { proxy as GET, proxy as POST, proxy as PATCH };
