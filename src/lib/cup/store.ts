"use client";
/**
 * CUP STORE · where the board and crew data live.
 *
 * SHARED when NEXT_PUBLIC_GAME_API is set (CUP_SHARED). The game server's Cup
 * routes (relay/cup.mjs in the monadrider repo) keep one board and one crew
 * board for every rider. A ride reaches it with its Base tx hashes and one
 * wallet signature; the server checks each swap on Base and computes the Cup
 * points itself. useCup reads the shared snapshot kept here.
 *
 * LOCAL only as the fallback: when no server is set, or it cannot be reached,
 * the board is this device's (your own ride log, plus crewmates whose crew
 * card you opened, as of that card) and the screens say so. Rides that could
 * not post wait in a queue for this week and post when you sign.
 */
import { listRides, type RideRecord } from "@/lib/game/rideLog";
import { myCode, riderIdFor } from "@/lib/game/referral";
import { riderAlias } from "@/lib/game/riderName";
import { isStock, type Stock } from "@/lib/base/config";
import type { CupBonus } from "./board";
import { makeCrewCode, validCrewCode, validCrewName, type CrewCard, type Member } from "./crew";
import { DARE_WIN_BONUS } from "./points";
import { CUP_SHARED_CONFIGURED, fetchBoards, isNetworkError, postCrew, postRide, readPending, signError, writePending, type PendingRide, type ServerBoards } from "./shared";
import { weekId } from "./week";

/** A shared board is configured: useCup reads and writes the game server. */
export const CUP_SHARED = CUP_SHARED_CONFIGURED;
export const CUP_EVENT = "br-cup";

const K_BONUS = "br-cup-bonus";
const K_CREW = "br-crew";
const K_SEEN = "br-crews-seen";
const K_DARES = "br-dares-won";
const K_INVITE = "br-crew-invite";

export interface MyCrew {
  code: string;
  name: string;
  /** crewmates as of their last shared card · you are added live, never stored */
  members: Member[];
  joinedAt: number;
}

export interface SeenCrew {
  code: string;
  name: string;
  total: number;
  wk: string;
  at: number;
}

function read<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const notify = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CUP_EVENT));
};
function write(k: string, v: unknown) {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {}
  notify();
}

/** Who you are on the board: your wallet's rider id once connected, else this device's code. */
export function me(): { id: string; name: string } {
  let owner: string | null = null;
  try {
    owner = localStorage.getItem("br-owner");
  } catch {}
  const id = riderIdFor(owner) || myCode();
  return { id, name: riderAlias(id).name };
}

/** The connected wallet, lowercased, or null. */
/** The rider's Cup identity: the signed-in Base Account, else the other wallet. */
export function ownerWallet(): string | null {
  try {
    const b = localStorage.getItem("br-base");
    const base = b ? (JSON.parse(b) as { owner?: string }).owner : null;
    const o = base ?? localStorage.getItem("br-owner");
    return o && /^0x[0-9a-fA-F]{40}$/.test(o) ? o.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** The Base Account's ride account (Sub Account), which sends the ride's trades. */
export function rideAccountWallet(): string | null {
  try {
    const b = localStorage.getItem("br-base");
    const sub = b ? (JSON.parse(b) as { sub?: string | null }).sub : null;
    return sub && /^0x[0-9a-fA-F]{40}$/.test(sub) ? sub.toLowerCase() : null;
  } catch {
    return null;
  }
}

/* ── THE SHARED SNAPSHOT · one per page, however many screens read it ── */
export type SharedStatus = "off" | "loading" | "on" | "unreachable";
export interface SharedSnap {
  status: SharedStatus;
  boards: ServerBoards | null;
  /** the wallet the boards were read for */
  owner: string | null;
  at: number;
}
let snap: SharedSnap = { status: CUP_SHARED ? "loading" : "off", boards: null, owner: null, at: 0 };
let inflight: Promise<void> | null = null;
const REFRESH_MS = 20_000;

/** Re-read the shared board. Throttled and deduplicated; `force` skips the throttle. */
export function refreshShared(force = false): Promise<void> {
  if (!CUP_SHARED) return Promise.resolve();
  const owner = ownerWallet();
  if (inflight) return inflight;
  if (!force && owner === snap.owner && snap.status !== "loading" && Date.now() - snap.at < REFRESH_MS) return Promise.resolve();
  inflight = fetchBoards(owner)
    .then((boards) => {
      snap = { status: "on", boards, owner, at: Date.now() };
    })
    .catch(() => {
      // keep the last good board for the wallet it belongs to; say unreachable
      snap = { status: "unreachable", boards: snap.owner === owner ? snap.boards : null, owner, at: Date.now() };
    })
    .finally(() => {
      inflight = null;
      notify();
    });
  return inflight;
}

export interface CupData {
  rides: RideRecord[];
  bonuses: CupBonus[];
  crew: MyCrew | null;
  seen: SeenCrew[];
  invite: CrewCard | null;
  shared: SharedSnap;
  pending: PendingRide[];
}

export function readCupData(): CupData {
  return {
    rides: listRides(),
    bonuses: read<CupBonus[]>(K_BONUS, []).filter((b) => isStock(b.stock)),
    crew: read<MyCrew | null>(K_CREW, null),
    seen: read<SeenCrew[]>(K_SEEN, []),
    invite: read<CrewCard | null>(K_INVITE, null),
    shared: snap,
    pending: readPending(),
  };
}

/* ── POSTING A RIDE · the tx hashes and one signature ── */
export type PostState =
  | { k: "idle" }
  | { k: "signing" }
  | { k: "posted"; points: number; verified: number; rejected: { hash: string; reason: string }[]; dare: number }
  | { k: "refused"; reason: string }
  | { k: "waiting"; reason: string };

/** File a live ride for the board. It waits in this week's queue until it posts. */
export function queueRide(p: Omit<PendingRide, "id" | "wk" | "at">): PendingRide | null {
  const first = p.txHashes[0] ?? p.lpTxHashes?.[0];
  if (!CUP_SHARED || !first || !isStock(p.stock)) return null;
  const now = Date.now();
  const item: PendingRide = { ...p, id: first.toLowerCase(), wk: weekId(now), at: now };
  const list = readPending(now).filter((x) => x.id !== item.id);
  writePending([...list, item]);
  notify();
  return item;
}

/** Sign and post one queued ride. Settled rides leave the queue; a declined signature keeps it. */
export async function postQueued(id: string): Promise<PostState> {
  const item = readPending().find((x) => x.id === id);
  if (!item) return { k: "refused", reason: "This ride is no longer waiting (it posted, or its Cup week ended)." };
  const drop = () => {
    writePending(readPending().filter((x) => x.id !== id));
    notify();
  };
  try {
    const crew = snap.boards?.ALL.me?.crew?.code ?? read<MyCrew | null>(K_CREW, null)?.code ?? null;
    const r = await postRide(item, me().name, crew);
    drop();
    void refreshShared(true);
    return { k: "posted", points: r.points, verified: r.verified.length, rejected: r.rejected, dare: r.dare };
  } catch (e) {
    const status = (e as { status?: number })?.status;
    const body = (e as { body?: { rejected?: { reason: string }[] } })?.body;
    if (status === 422) {
      // nothing in it checked out (or it already counted): it never will
      drop();
      const why = body?.rejected?.[0]?.reason;
      return { k: "refused", reason: why ? `No trade counted: ${why}.` : signError(e) };
    }
    if (isNetworkError(e)) {
      snap = { ...snap, status: "unreachable", at: Date.now() };
      notify();
      return { k: "waiting", reason: "The Cup server is not answering. Your ride waits here for this week; post it when the board is back." };
    }
    return { k: "waiting", reason: signError(e) };
  }
}

/* ── CREWS ON THE SHARED BOARD · signed ── */
export type CrewResult = { ok: true } | { ok: false; error: string };

async function sharedCrew(body: { action: "create" | "join" | "leave"; name?: string; code?: string }): Promise<CrewResult> {
  const owner = ownerWallet();
  if (!owner) return { ok: false, error: "Sign in with Base first: your crew follows your Base Account." };
  try {
    await postCrew(owner, { ...body, riderName: me().name });
    if (body.action !== "leave") write(K_INVITE, null);
    await refreshShared(true);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: isNetworkError(e) ? "The Cup server is not answering. Try again in a minute." : signError(e) };
  }
}

/** Start a crew: on the shared board when one is set, else on this device. */
export async function startCrew(name: string): Promise<CrewResult> {
  const n = name.trim().replace(/\s+/g, " ");
  if (!validCrewName(n)) return { ok: false, error: "Use 1 to 24 letters, numbers, spaces, dots or dashes." };
  if (CUP_SHARED) return sharedCrew({ action: "create", name: n });
  return createCrew(n) ? { ok: true } : { ok: false, error: "Use 1 to 24 letters, numbers, spaces, dots or dashes." };
}

/** Join by code: on the shared board when one is set, else on this device. */
export async function enterCrew(code: string): Promise<CrewResult> {
  if (!validCrewCode(code)) return { ok: false, error: "A crew code is 6 letters and numbers." };
  if (CUP_SHARED) return sharedCrew({ action: "join", code });
  return joinCrew(code) ? { ok: true } : { ok: false, error: "A crew code is 6 letters and numbers." };
}

export async function exitCrew(): Promise<CrewResult> {
  if (CUP_SHARED) return sharedCrew({ action: "leave" });
  leaveCrew();
  return { ok: true };
}

export function createCrew(name: string): MyCrew | null {
  const n = name.trim().replace(/\s+/g, " ");
  if (!validCrewName(n)) return null;
  const crew: MyCrew = { code: makeCrewCode(), name: n, members: [], joinedAt: Date.now() };
  write(K_CREW, crew);
  write(K_INVITE, null);
  return crew;
}

/** Join by code. The name comes from a crewmate's card when there is one. */
export function joinCrew(code: string, name?: string): MyCrew | null {
  if (!validCrewCode(code)) return null;
  const inv = read<CrewCard | null>(K_INVITE, null);
  const fromInvite = inv && inv.code === code ? inv : null;
  const crew: MyCrew = {
    code,
    name: name && validCrewName(name) ? name : fromInvite?.name ?? `Crew ${code}`,
    members: fromInvite ? [fromInvite.member] : [],
    joinedAt: Date.now(),
  };
  write(K_CREW, crew);
  write(K_INVITE, null);
  return crew;
}

export function leaveCrew() {
  write(K_CREW, null);
}

/** A crew card link was opened: file it where it belongs. Returns what happened. */
export function acceptCrewCard(card: CrewCard): "member" | "invite" | "rival" | "self" {
  const mine = me();
  if (card.member.id === mine.id) return "self";
  const crew = read<MyCrew | null>(K_CREW, null);
  if (crew && crew.code === card.code) {
    const members = [...crew.members.filter((m) => m.id !== card.member.id), card.member];
    write(K_CREW, { ...crew, name: crew.name.startsWith("Crew ") ? card.name : crew.name, members });
    return "member";
  }
  const seen = read<SeenCrew[]>(K_SEEN, []).filter((s) => s.code !== card.code);
  seen.push({ code: card.code, name: card.name, total: card.total, wk: card.member.wk, at: card.member.at });
  write(K_SEEN, seen.slice(-20));
  if (!crew) {
    write(K_INVITE, card);
    return "invite";
  }
  return "rival";
}

export function dismissInvite() {
  write(K_INVITE, null);
}

/** Beat a dare with a live ride: +DARE_WIN_BONUS once per dare. Returns true when it was awarded now. */
export function awardDare(key: string, stock: Stock): boolean {
  const won = read<string[]>(K_DARES, []);
  if (won.includes(key)) return false;
  write(K_DARES, [...won, key].slice(-200));
  const bonuses = read<CupBonus[]>(K_BONUS, []);
  write(K_BONUS, [...bonuses, { ts: Date.now(), stock, pts: DARE_WIN_BONUS }].slice(-500));
  return true;
}

export const daresWon = (): number => read<string[]>(K_DARES, []).length;
