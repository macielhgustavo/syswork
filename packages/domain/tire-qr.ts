// Identificador opaco e estável da carcaça. O servidor continua decidindo o acesso.
const prefix = "syswork:tire:v1:";
const valid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function tireLabel(id: string) {
  if (!valid.test(id)) throw Error("Identificador de pneu inválido.");
  return prefix + id;
}
export function parseTireLabel(value: string) {
  const id = value.slice(prefix.length);
  return value.startsWith(prefix) && valid.test(id) ? id : null;
}
