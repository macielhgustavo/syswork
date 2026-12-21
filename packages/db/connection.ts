// Raiz pública do Supabase, válida até 26/04/2031.
// https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt
const ca = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5ldyBD
YXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJhc2Ug
Um9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----`;

export function connectionOptions(connectionString: string | undefined) {
  if (!connectionString) return {};
  const url = new URL(connectionString);
  if (!url.hostname.endsWith(".pooler.supabase.com"))
    return { connectionString };

  // pg substitui o objeto ssl se houver parâmetros TLS na URL. Manter
  // verificação da cadeia e do nome do pooler mesmo com sslmode na entrada.
  for (const key of ["ssl", "sslmode", "sslrootcert", "sslcert", "sslkey"])
    url.searchParams.delete(key);
  return {
    connectionString: url.href,
    ssl: { ca, rejectUnauthorized: true },
  };
}

export function validDeployment(db: {
  role: string; schema: string; database: string;
  creates: boolean; legacy: boolean;
}, env: Partial<NodeJS.ProcessEnv>) {
  if (db.schema !== env.SYSWORK_DB_SCHEMA || db.creates) return false;
  // Previews only use the explicitly approved, isolated RC destination. Never
  // accept production runtime credentials simply because the schema matches.
  if (db.schema !== "sw_rc54")
    return env.VERCEL_ENV !== "preview" && db.role === "syswork_runtime";
  return env.VERCEL_ENV === "preview" &&
    env.VERCEL_GIT_COMMIT_REF === "integration/bloco-05-4" &&
    db.database === "syswork_homolog" && db.role === "syswork_rc54" &&
    !db.creates && !db.legacy;
}

export const serviceRoles={
  operation:"syswork_operation",identity:"syswork_identity",console:"syswork_console",
  worker:"syswork_worker",lead:"syswork_lead",
} as const;
export type Service=keyof typeof serviceRoles;
export function serviceConnection(service:Service,env:Partial<NodeJS.ProcessEnv>):string {
  // Missing service credentials never fall back to the legacy/other role.
  const value=env["SYSWORK_"+service.toUpperCase()+"_DB_URL"];
  const invalid=()=>Error("Conexão isolada de serviço inválida ou ausente.");
  if(!value||!env.SYSWORK_DB_NAME||env.DATABASE_URL||env.DATABASE_ADMIN_URL)throw invalid();
  let url:URL;
  try{
    url=new URL(value);
    if(decodeURIComponent(url.pathname.slice(1))!==env.SYSWORK_DB_NAME)throw invalid();
  }catch{throw invalid()}
  if(!["postgres:","postgresql:"].includes(url.protocol)||!url.password)throw invalid();
  const local=["127.0.0.1","localhost","[::1]"].includes(url.hostname);
  if(!local&&!url.hostname.endsWith(".pooler.supabase.com")&&url.searchParams.get("sslmode")!=="verify-full")throw invalid();
  if(env.VERCEL_ENV==="preview")throw invalid();
  return value;
}
