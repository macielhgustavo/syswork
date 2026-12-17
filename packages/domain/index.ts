export const states = {
  rascunho: "Rascunho",
  aberta: "Aberta",
  atribuida: "Atribuída",
  execucao: "Em execução",
  revisao: "Em revisão",
  concluida: "Concluída",
  cancelada: "Cancelada",
} as const;
export type State = keyof typeof states;
export const transitions: Record<State, State[]> = {
  rascunho: ["aberta", "cancelada"],
  aberta: ["atribuida", "cancelada"],
  atribuida: ["execucao", "cancelada"],
  execucao: ["revisao", "cancelada"],
  revisao: ["concluida", "execucao", "cancelada"],
  concluida: [],
  cancelada: [],
};
export const roles = [
  "admin",
  "gestor",
  "atendimento",
  "tecnico",
  "financeiro",
  "gestor_frota",
  "borracheiro",
  "motorista",
    "tecnico_frota",
    "comprador",
    "almoxarife",
] as const;
export const segmentRoles = {
  oficina: ["admin", "gestor", "atendimento", "tecnico", "financeiro"],
  transportadora: [
    "admin",
    "gestor_frota",
    "borracheiro",
    "motorista",
    "tecnico_frota",
    "comprador",
    "almoxarife",
    "financeiro",
  ],
} as const;
export type Segment = keyof typeof segmentRoles;
export const methods = ["Pix", "Dinheiro", "Cartão", "Transferência"] as const;
export type Role = (typeof roles)[number];
export type Action =
  | "draft"
  | "catalog"
  | "finance"
  | "export"
  | "team"
  | "manage"
  | "fleet_view"
  | "fleet_admin"
  | "fleet_cost_view"
  | "fleet_decide"
  | "tire_move"
  | "inspect";
export function can(role: string, action: Action) {
  const allowed: Record<Action, string[]> = {
    draft: ["admin", "gestor", "atendimento"],
    catalog: ["admin", "gestor"],
    finance: ["admin", "financeiro"],
    export: ["admin", "gestor", "financeiro", "gestor_frota"],
    team: ["admin"],
    manage: ["admin", "gestor"],
    fleet_view: ["admin", "gestor_frota", "borracheiro", "financeiro"],
    fleet_admin: ["admin", "gestor_frota"],
    fleet_decide: ["gestor_frota", "financeiro"],
    fleet_cost_view: ["admin", "gestor_frota", "financeiro"],
    tire_move: ["admin", "gestor_frota", "borracheiro"],
    inspect: ["admin", "gestor_frota", "borracheiro"],
  };
  return allowed[action].includes(role);
}
export function canMove(role: string, next: State) {
  if (["admin", "gestor"].includes(role)) return true;
  if (role === "tecnico") return next === "execucao" || next === "revisao";
  return role === "atendimento" && ["aberta", "atribuida"].includes(next);
}
// Quantity is an integer count of thousandths. The product fits exactly within JS safe integers.
export function lineAmount(quantity: number, price: number) {
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 1000000 ||
    !Number.isInteger(price) ||
    price < 0 ||
    price > 10000000
  )
    throw Error("Quantidade ou preço fora do limite.");
  return Math.floor((quantity * price + 500) / 1000);
}
export function totals(
  lines: { quantity: number; price: number }[],
  discount: number,
) {
  const subtotal = lines.reduce(
    (sum, line) => sum + lineAmount(line.quantity, line.price),
    0,
  );
  if (
    subtotal > 2000000000 ||
    !Number.isInteger(discount) ||
    discount < 0 ||
    discount > subtotal
  )
    throw Error("Total ou desconto fora do limite.");
  return { subtotal, discount, total: subtotal - discount };
}
export const brl = (minor: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    minor / 100,
  );
export const osNumber = (value: number) =>
  "OS-" + String(value).padStart(4, "0");
