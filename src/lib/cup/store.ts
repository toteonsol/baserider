"use client";
/**
 * CUP STORE · where the board and crew data live in this build.
 *
 * LOCAL TO THIS DEVICE. Base Rider has no shared store yet: the game server
 * the app can talk to (NEXT_PUBLIC_GAME_API, the Monad edition's relay) has
 * no weekly windows, no per-stock board, no crews and cannot verify Base
 * swaps, and this repo has no database. So:
 *
 *   · your Cup points come from your own ride log (live rides only)
 *   · crewmates reach your board when they share their crew card link, and
 *     their numbers are as of that card
 *   · dare wins are recorded here
 *
 * The screens say "on this device" wherever that matters. A shared board
 * replaces `readCupData` with a server read; nothing else changes.
 */
import { listRides, type RideRecord } from "@/lib/game/rideLog";
import { myCode, riderIdFor } from "@/lib/game/referral";
import { riderAlias } from "@/lib/game/riderName";
import { isStock, type Stock } from "@/lib/base/config";
import type { CupBonus } from "./board";
import { makeCrewCode, validCrewCode, validCrewName, type CrewCard, type Member } from "./crew";
import { DARE_WIN_BONUS } from "./points";

export const CUP_SHARED = false;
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
function write(k: string, v: unknown) {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {}
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CUP_EVENT));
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

export interface CupData {
  rides: RideRecord[];
  bonuses: CupBonus[];
  crew: MyCrew | null;
  seen: SeenCrew[];
  invite: CrewCard | null;
}

export function readCupData(): CupData {
  return {
    rides: listRides(),
    bonuses: read<CupBonus[]>(K_BONUS, []).filter((b) => isStock(b.stock)),
    crew: read<MyCrew | null>(K_CREW, null),
    seen: read<SeenCrew[]>(K_SEEN, []),
    invite: read<CrewCard | null>(K_INVITE, null),
  };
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
