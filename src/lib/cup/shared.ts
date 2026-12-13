/**
 * THE SHARED CUP · the client for the game server's Cup routes
 * (NEXT_PUBLIC_GAME_API, relay/cup.mjs in the monadrider repo).
 *
 *   GET  /api/cup/nonce?wallet&action   a one-time message to sign
 *   POST /api/cup/ride                  a ride's tx hashes and ride account, signed
 *   GET  /api/cup/board?stock&wallet    this week's riders and crews
 *   POST /api/cup/crew                  create, join, leave, signed
 *
 * The server checks every tx on Base before it counts and computes Cup points
 * itself with the same formula as points.ts. Signing is EIP-191
 * personal_sign: no gas, no money moves.
 *
 * Pure helpers (row building, the pending queue's week filter) are exported
 * for verify:cup. Network calls need a browser.
 */
import { STOCK_NAMES, isStock, type Stock } from "@/lib/base/config";
import type { BoardRow } from "./board";
import { weekId } from "./week";

export const CUP_API = (process.env.NEXT_PUBLIC_GAME_API || "").replace(/\/$/, "");
/** A shared board is configured. store.ts re-exports this as CUP_SHARED; server components import it from here. */
export const CUP_SHARED_CONFIGURED = !!CUP_API;

/** The line every Cup signature request shows, in the app and in the wallet. */
export const SIGN_RIDE_LINE = "Sign to put this ride on the Cup board. No gas, no money moves.";
export const SIGN_CREW_LINE = "Sign to update your crew on the Cup board. No gas, no money moves.";

export type BoardKeyServer = "ALL" | Stock;
export const SERVER_KEYS: BoardKeyServer[] = ["ALL", ...STOCK_NAMES];

export interface ServerRider {
  rank: number;
  name: string;
  wallet: string;
  short: string;
  points: number;
  trades: number;
  rides: number;
}
export interface ServerCrewMember {
  name: string;
  wallet: string;
  short: string;
  points: number;
}
export interface ServerCrew {
  rank?: number;
  code: string;
  name: string;
  members: number;
  points: number;
  memberList: ServerCrewMember[];
}
export interface ServerMe {
  wallet: string;
  name: string | null;
  points: number;
  total: number;
  perStock: Partial<Record<Stock, number>>;
  trades: number;
  rides: number;
  rank: number | null;
  crew: ServerCrew | null;
  crewLock: string | null;
}
export interface ServerBoard {
  week: { id: string; start: number; end: number };
  stock: BoardKeyServer;
  riders: ServerRider[];
  crews: ServerCrew[];
  field: { riders: number; trades: number };
  me?: ServerMe;
}
export type ServerBoards = Record<BoardKeyServer, ServerBoard>;

/** Board rows from a server board: the riders, plus you at the bottom when you are not listed. */
export function sharedRows(b: ServerBoard, owner: string | null): (BoardRow & { rank: number | null })[] {
  const me = owner?.toLowerCase() ?? null;
  const rows: (BoardRow & { rank: number | null })[] = b.riders.map((r) => ({
    id: r.wallet,
    name: r.name,
    pts: r.points,
    wallet: r.wallet,
    trades: r.trades,
    rank: r.rank,
    you: r.wallet === me || undefined,
    source: "board" as const,
  }));
  if (me && b.me && !rows.some((r) => r.you))
    rows.push({ id: me, name: b.me.name ?? "", pts: b.me.points, wallet: me, trades: b.me.trades, rank: b.me.rank, you: true, source: "board" });
  return rows;
}

/** Points to pass the rider directly ahead, only when that rider really is next (ranks touch). */
export function sharedGap(rows: (BoardRow & { rank: number | null })[]): { name: string; pts: number } | null {
  const i = rows.findIndex((r) => r.you);
  if (i <= 0 || rows[i].rank == null || rows[i - 1].rank !== rows[i].rank! - 1) return null;
  return { name: rows[i - 1].name, pts: rows[i - 1].pts - rows[i].pts + 1 };
}

/* ── rides waiting for a signature ── */
export interface PendingRide {
  id: string;
  wk: string;
  owner: string;
  /** the Base Account's ride account (Sub Account) that sent the trades */
  sub?: string;
  stock: Stock;
  txHashes: string[];
  /** Range Rider collect transactions: the server scores their fees (LP fee points) */
  lpTxHashes?: string[];
  clientPoints: number;
  dare?: { key: string; pts: number };
  at: number;
}
const K_PENDING = "br-cup-pending";

/** Only this week's rides can still post: the server takes trades mined this Cup week. */
export const pendingThisWeek = (list: PendingRide[], now: number): PendingRide[] => list.filter((p) => p.wk === weekId(now) && isStock(p.stock));

export function readPending(now = Date.now()): PendingRide[] {
  try {
    return pendingThisWeek(JSON.parse(localStorage.getItem(K_PENDING) ?? "[]") as PendingRide[], now);
  } catch {
    return [];
  }
}
export function writePending(list: PendingRide[]) {
  try {
    if (list.length) localStorage.setItem(K_PENDING, JSON.stringify(list.slice(-20)));
    else localStorage.removeItem(K_PENDING);
  } catch {}
}

/* ── network ── */
async function json<T>(r: Response): Promise<T> {
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw Object.assign(new Error(body?.error || `Cup server said ${r.status}`), { status: r.status, body });
  return body;
}

export async function fetchBoards(owner: string | null, limit = 50): Promise<ServerBoards> {
  if (!CUP_API) throw new Error("no Cup server");
  const w = owner ? `&wallet=${owner.toLowerCase()}` : "";
  const all = await Promise.all(
    SERVER_KEYS.map((k) => fetch(`${CUP_API}/api/cup/board?stock=${k}&limit=${limit}${w}`, { cache: "no-store", signal: AbortSignal.timeout(8000) }).then((r) => json<ServerBoard>(r))),
  );
  return Object.fromEntries(SERVER_KEYS.map((k, i) => [k, all[i]])) as ServerBoards;
}

/** One personal_sign of the server's nonce message, from the rider's own wallet. */
export async function signCup(owner: string, action: "ride" | "crew"): Promise<{ nonce: string; signature: string }> {
  const n = await fetch(`${CUP_API}/api/cup/nonce?wallet=${owner.toLowerCase()}&action=${action}`, { cache: "no-store" }).then((r) => json<{ nonce: string; message: string }>(r));
  // the Base Account signs when the rider signed in with Base, else the other wallet
  const { providerFor } = await import("@/lib/wallet/base");
  const provider = providerFor(owner) as unknown as { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> } | null;
  if (!provider) throw new Error("Sign in with Base first.");
  // personal_sign takes the message as hex of its UTF-8 bytes
  const hex = "0x" + Array.from(new TextEncoder().encode(n.message), (b) => b.toString(16).padStart(2, "0")).join("");
  const signature = (await provider.request({ method: "personal_sign", params: [hex, owner] })) as string;
  return { nonce: n.nonce, signature };
}

export interface RidePostResult {
  ok: true;
  points: number;
  cup: number;
  dare: number;
  verified: { hash: string; side: "buy" | "sell" | "lp"; usd: number }[];
  /** Range Rider fee points the server scored from collect transactions */
  lp?: number;
  rejected: { hash: string; reason: string }[];
}

export async function postRide(p: PendingRide, riderName: string, crew: string | null): Promise<RidePostResult> {
  const sig = await signCup(p.owner, "ride");
  const r = await fetch(`${CUP_API}/api/cup/ride`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: p.owner, subAccount: p.sub, riderName, crew: crew ?? undefined, stock: p.stock, txHashes: p.txHashes, ...(p.lpTxHashes?.length ? { lpTxHashes: p.lpTxHashes } : {}), clientPoints: p.clientPoints, dare: p.dare, ...sig }),
  });
  return json<RidePostResult>(r);
}

export async function postCrew(owner: string, body: { action: "create" | "join" | "leave"; name?: string; code?: string; riderName?: string }): Promise<{ ok: true; crew: ServerCrew | null }> {
  const sig = await signCup(owner, "crew");
  const r = await fetch(`${CUP_API}/api/cup/crew`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: owner, ...body, ...sig }),
  });
  return json(r);
}

/** "You declined it in your wallet." for a rejected signature, else the server's own words. */
export function signError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e);
  if ((e as { code?: number })?.code === 4001 || /reject|denied|declin/i.test(m)) return "You declined the signature. Nothing was posted.";
  return m.split("\n")[0].slice(0, 200);
}

/** The server could not be reached (as opposed to answering no, or a declined signature). */
export const isNetworkError = (e: unknown): boolean =>
  e instanceof TypeError || (e as { name?: string })?.name === "TimeoutError" || (e as { name?: string })?.name === "AbortError";
