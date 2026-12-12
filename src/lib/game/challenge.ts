/**
 * CHALLENGE A FRIEND · practice rides only.
 *
 * A link `/?vs=<name>&pts=<points>&stock=<stock>` carries one rider's practice
 * score to a friend, who rides the same live market and sees who leads.
 * Pure functions only: parse (strict, invalid = null), build, compare, copy.
 * Nothing here touches live trading, quotes or swaps.
 */
import { isStock, type Stock } from "@/lib/base/config";

export interface Challenge {
  name: string;
  pts: number;
  stock: Stock;
}

export const MAX_PTS = 10_000_000;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,23}$/;
const PTS_RE = /^\d{1,8}$/;

/** "TSLAc" -> "TSLA" */
export const ticker = (s: Stock): string => s.replace(/c$/, "");

export function validName(n: unknown): n is string {
  return typeof n === "string" && NAME_RE.test(n) && n.trim() === n && !/\s{2,}/.test(n);
}

/** Strictly parse a query string. Anything off returns null (ignored silently). */
export function parseChallenge(search: string | URLSearchParams): Challenge | null {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  const name = p.get("vs");
  const rawPts = p.get("pts");
  const stock = p.get("stock");
  if (name == null || rawPts == null || stock == null) return null;
  if (!validName(name)) return null;
  if (!PTS_RE.test(rawPts)) return null;
  const pts = Number(rawPts);
  if (!Number.isSafeInteger(pts) || pts < 0 || pts > MAX_PTS) return null;
  if (!isStock(stock)) return null;
  return { name, pts, stock };
}

/** The link a rider sends. Returns null if the inputs would not parse back. */
export function buildChallengeUrl(origin: string, c: Challenge, ref?: string): string | null {
  const pts = Math.max(0, Math.min(MAX_PTS, Math.round(c.pts)));
  if (!validName(c.name) || !isStock(c.stock)) return null;
  const p = new URLSearchParams({ vs: c.name, pts: String(pts), stock: c.stock });
  if (ref && /^[a-z0-9]{2,16}$/i.test(ref)) p.set("ref", ref);
  return `${origin.replace(/\/$/, "")}/?${p.toString()}`;
}

export type Verdict = { won: boolean; margin: number; line: string };

/** The result line after the challenged rider's practice ride. A tie counts as a win. */
export function compareChallenge(c: Challenge, myPts: number): Verdict {
  const mine = Math.max(0, Math.round(myPts));
  const margin = Math.abs(mine - c.pts);
  const won = mine >= c.pts;
  return {
    won,
    margin,
    line: won
      ? `You beat ${c.name} by ${margin.toLocaleString("en-US")}`
      : `${c.name} leads by ${margin.toLocaleString("en-US")}. Ride again`,
  };
}

export function bannerLine(c: Challenge): string {
  return `${c.name} scored ${c.pts.toLocaleString("en-US")} riding live ${ticker(c.stock)}. Same market, right now. Beat it.`;
}

export function postText(pts: number, stock: Stock): string {
  return `I scored ${Math.round(pts).toLocaleString("en-US")} riding live ${ticker(stock)} on Base. Beat me:`;
}
