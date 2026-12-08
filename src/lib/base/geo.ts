/**
 * Live trading region rule, server side. The United States and its territories
 * are blocked, and an unknown country is blocked too (fail closed). Practice
 * never touches this.
 */
const US = ["US", "PR", "GU", "VI", "AS", "MP", "UM"];

export function regionOf(req: Request): { country: string | null; blocked: boolean } {
  const raw = (req.headers.get("x-vercel-ip-country") || "").trim().toUpperCase();
  const country = /^[A-Z]{2}$/.test(raw) && raw !== "XX" ? raw : null;
  const extra = (process.env.LIVE_GEO_BLOCK || "")
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  return { country, blocked: !country || US.includes(country) || extra.includes(country) };
}
