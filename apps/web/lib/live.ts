// Only the private Live build presents shortcuts. Authentication stays on the API.
export const live = process.env.NEXT_PUBLIC_SYSWORK_LIVE === "1";
export function liveEmail(value: string, consoleLogin = false) {
  if (!live) return value;
  const name = value.trim().toLowerCase();
  if (consoleLogin && name === "admin") return "console@live.example";
  if (!consoleLogin && name === "teste") return "gestor@rotaazul.example";
  return value;
}
