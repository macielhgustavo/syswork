export const criticalRoles = new Set(["admin","gestor","gestor_frota","financeiro","comprador"]);
export function criticalMfaRequired(){
  const flag=process.env.SYSWORK_REQUIRE_PRIVILEGED_MFA||"0";
  if(!["0","1"].includes(flag))throw Error("Configuração inválida da política MFA.");
  return flag==="1";
}
export function configuredWebAuthn(env:Partial<NodeJS.ProcessEnv> = process.env) {
  try {
    const url=new URL(env.SYSWORK_WEBAUTHN_ORIGIN || "");
    const rpID=env.SYSWORK_WEBAUTHN_RP_ID;
    if(url.origin!==env.SYSWORK_WEBAUTHN_ORIGIN||url.hostname!==rpID||url.username||url.password) return null;
    const local=env.APP_MODE==="demo" && env.VERCEL_ENV!=="production" &&
      url.protocol==="http:" && url.hostname==="localhost" &&
      new URL(env.APP_ORIGIN || "").hostname==="127.0.0.1" &&
      new URL(env.APP_ORIGIN || "").port===url.port;
    if(!local && (url.protocol!=="https:"||url.origin!==env.APP_ORIGIN))return null;
    return {origin:url.origin,rpID:rpID!};
  } catch {return null;}
}
