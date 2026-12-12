/**
 * CREWS · a short code, a name, and the sum of its members' Cup points this
 * week. Pure functions: codes, strict link parsing, the crew sum and boards.
 *
 * A crew card link carries one member's numbers for one Cup week:
 *   /?crew=K7M2QX&cn=Night+Owls&m=Papaya+Falcon&mid=hra5x9k&mp=420&sp=300-0-120-0&ct=900&wk=2026-W50
 *   crew  code, 6 characters from CODE_ALPHABET
 *   cn    crew name            m / mid  the member's rider name and id
 *   mp    the member's Cup points this week
 *   sp    their points per stock, in STOCK_NAMES order
 *   ct    the crew total on the sender's device
 *   wk    the Cup week the numbers belong to
 * Anything off parses to null and is ignored.
 */
import { STOCK_NAMES, type Stock } from "@/lib/base/config";
import { WEEK_ID_RE } from "./week";

export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
export const CODE_LEN = 6;
export const MAX_CREW_PTS = 100_000_000;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,23}$/;
const ID_RE = /^h[a-z0-9]{2,10}$/;
const PTS_RE = /^\d{1,9}$/;

export const validCrewName = (n: unknown): n is string => typeof n === "string" && NAME_RE.test(n) && n.trim() === n && !/\s{2,}/.test(n);
export const validCrewCode = (c: unknown): c is string =>
  typeof c === "string" && c.length === CODE_LEN && [...c].every((ch) => CODE_ALPHABET.includes(ch));

/** Normalise what a person types: case, spaces and dashes. */
export const normCode = (raw: string): string => raw.toUpperCase().replace(/[\s-]/g, "");

/** A fresh code from a random source in [0, 1). */
export function makeCrewCode(rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < CODE_LEN; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
  return s;
}

export interface Member {
  id: string;
  name: string;
  /** Cup points this week */
  pts: number;
  perStock: Partial<Record<Stock, number>>;
  wk: string;
  at: number;
}

export interface CrewCard {
  code: string;
  name: string;
  member: Member;
  /** the crew total on the sender's device */
  total: number;
}

const ptsOf = (raw: string | null): number | null => {
  if (raw == null || !PTS_RE.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n <= MAX_CREW_PTS ? n : null;
};

export function encodePerStock(p: Partial<Record<Stock, number>>): string {
  return STOCK_NAMES.map((s) => Math.max(0, Math.round(p[s] ?? 0))).join("-");
}

export function decodePerStock(raw: string | null): Partial<Record<Stock, number>> | null {
  if (raw == null) return {};
  const parts = raw.split("-");
  if (parts.length !== STOCK_NAMES.length) return null;
  const out: Partial<Record<Stock, number>> = {};
  for (let i = 0; i < parts.length; i++) {
    const n = ptsOf(parts[i]);
    if (n == null) return null;
    if (n > 0) out[STOCK_NAMES[i]] = n;
  }
  return out;
}

export function parseCrewCard(search: string | URLSearchParams, at = Date.now()): CrewCard | null {
  const p = typeof search === "string" ? new URLSearchParams(search) : search;
  const code = p.get("crew");
  const name = p.get("cn");
  const m = p.get("m");
  const mid = p.get("mid");
  const wk = p.get("wk");
  if (!validCrewCode(code) || !validCrewName(name) || !validCrewName(m) || mid == null || !ID_RE.test(mid) || wk == null || !WEEK_ID_RE.test(wk)) return null;
  const mp = ptsOf(p.get("mp"));
  const ct = ptsOf(p.get("ct"));
  const sp = decodePerStock(p.get("sp"));
  if (mp == null || ct == null || sp == null) return null;
  return { code, name, total: Math.max(ct, mp), member: { id: mid, name: m, pts: mp, perStock: sp, wk, at } };
}

export function buildCrewCardUrl(origin: string, c: CrewCard): string | null {
  if (!validCrewCode(c.code) || !validCrewName(c.name) || !validCrewName(c.member.name) || !ID_RE.test(c.member.id) || !WEEK_ID_RE.test(c.member.wk)) return null;
  const clamp = (n: number) => String(Math.max(0, Math.min(MAX_CREW_PTS, Math.round(n))));
  const q = new URLSearchParams({
    crew: c.code,
    cn: c.name,
    m: c.member.name,
    mid: c.member.id,
    mp: clamp(c.member.pts),
    sp: encodePerStock(c.member.perStock),
    ct: clamp(c.total),
    wk: c.member.wk,
  });
  return `${origin.replace(/\/$/, "")}/?${q.toString()}`;
}

/** Crew points = the sum of its members' Cup points this week. Each member counts once (newest card wins). */
export function crewSum(members: Member[], wk: string): number {
  const byId = new Map<string, Member>();
  for (const m of members) {
    if (m.wk !== wk) continue;
    const cur = byId.get(m.id);
    if (!cur || m.at >= cur.at) byId.set(m.id, m);
  }
  let sum = 0;
  for (const m of byId.values()) sum += Math.max(0, m.pts);
  return sum;
}

/** Same, for one stock. */
export function crewSumFor(members: Member[], wk: string, stock: Stock): number {
  const byId = new Map<string, Member>();
  for (const m of members) if (m.wk === wk && (!byId.get(m.id) || m.at >= byId.get(m.id)!.at)) byId.set(m.id, m);
  let sum = 0;
  for (const m of byId.values()) sum += Math.max(0, m.perStock[stock] ?? 0);
  return sum;
}
