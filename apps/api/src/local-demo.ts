// A senha de cadastro continua exigindo 12 caracteres. Nunca aceitar um hash
// de teste curto restaurado em outro banco ou servido fora do loopback.
export function disposableLogin(env: Partial<NodeJS.ProcessEnv>, origin?: string) {
  if (
    env.APP_MODE !== "demo" ||
    env.VERCEL ||
    env.VERCEL_ENV ||
    env.VERCEL_URL ||
    !env.SYSWORK_DISPOSABLE_DB ||
    !/^sw_local_[a-f0-9]{32}$/.test(env.SYSWORK_DISPOSABLE_DB) ||
    !origin ||
    origin !== env.APP_ORIGIN ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
    !env.DATABASE_URL
  )
    return false;
  const db = new URL(env.DATABASE_URL);
  return (
    db.hostname === "127.0.0.1" &&
    !db.search &&
    db.pathname === "/" + env.SYSWORK_DISPOSABLE_DB
  );
}
