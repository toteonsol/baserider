"use client";
/**
 * THE COINBASE WINDOW · keeping the rider oriented while Base Account's own
 * window (keys.coinbase.com) is open.
 *
 * Signing in with Base asks for an email code. The rider switches to their
 * mail to fetch it, comes back, and the small Coinbase window is hidden
 * behind the browser: nothing on screen says what to do. So every Base
 * Account window this app opens runs through withPopup(): while it is open,
 * the app shows a panel (CoinbaseWindowPanel) that says what is happening and
 * offers "Bring it back" (focus the window again) and "Start over" (close it
 * and open a fresh one from a new tap).
 *
 * The SDK does not expose its window, so window.open is wrapped once to keep
 * the handle of the window it opens (the SDK names them "wallet_<uuid>").
 */
import { useSyncExternalStore } from "react";

export type PopupKind = "signin" | "approve";

export interface PopupState {
  /** what the open window is for; null when none is open */
  kind: PopupKind | null;
  since: number;
  /** the window was closed before it answered */
  closed: boolean;
  /** "Bring it back" could not find the window */
  lost: boolean;
  /** the rider pressed Start over: what to offer next */
  restart: PopupKind | null;
  /** Start over can open a fresh window for this action (its screen registered how) */
  canRetry: boolean;
}

const idle: PopupState = { kind: null, since: 0, closed: false, lost: false, restart: null, canRetry: false };
let state: PopupState = idle;
const subs = new Set<() => void>();
const set = (p: Partial<PopupState>) => {
  state = { ...state, ...p };
  subs.forEach((f) => f());
};

let handle: Window | null = null;
let installed = false;
let gen = 0;
let abort: ((e: Error) => void) | null = null;
const retries: Partial<Record<PopupKind, () => void>> = {};
/** the action now in the window: its own retry, when it was started with one */
let current: { kind: PopupKind; retry: (() => void) | null } | null = null;

/** Wrap window.open once, to keep the handle of the Base Account window. */
export function installPopupWatch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const open = window.open.bind(window);
  window.open = ((url?: string | URL, target?: string, features?: string) => {
    const w = open(url as string, target, features);
    const href = String(url ?? "");
    if (w && ((target ?? "").startsWith("wallet_") || /keys\.coinbase\.com|\.coinbase\.com|base\.org|base\.app/i.test(href))) handle = w;
    return w;
  }) as typeof window.open;
}

/** What "Start over" opens again: the screen that owns the action registers it. */
export function setPopupRetry(kind: PopupKind, fn: (() => void) | null) {
  if (fn) retries[kind] = fn;
  else delete retries[kind];
}

const closedError = () => Object.assign(new Error("You closed the Coinbase window before it finished. Nothing changed."), { code: 4001 });

/**
 * Run one Base Account action that opens its window. The panel shows while it
 * runs; Start over rejects it as closed (code 4001) so the caller's own
 * "nothing changed" path runs, and a later answer from the old window is ignored.
 */
export async function withPopup<T>(kind: PopupKind, fn: () => Promise<T>, opts: { retry?: boolean } = {}): Promise<T> {
  installPopupWatch();
  const my = ++gen;
  // sign in and the ride approval reopen from the screen that owns them; a
  // one-off (a Money send) just closes and says nothing changed
  current = { kind, retry: opts.retry === false ? null : (retries[kind] ?? null) };
  // the SDK reuses a window that is still open; a closed one is gone
  if (handle?.closed) handle = null;
  set({ kind, since: Date.now(), closed: false, lost: false, restart: null });
  const aborted = new Promise<never>((_, rej) => {
    abort = rej;
  });
  // the window closed without answering: say so after a short grace (it also
  // closes itself right after a normal answer, which resolves well within it)
  let closedAt = 0;
  const iv = setInterval(() => {
    if (gen !== my || !handle) return;
    if (handle.closed) {
      closedAt ||= Date.now();
      if (Date.now() - closedAt > 2500 && !state.closed) set({ closed: true });
    } else {
      closedAt = 0;
      if (state.closed) set({ closed: false });
    }
  }, 600);
  try {
    return await Promise.race([fn(), aborted]);
  } finally {
    clearInterval(iv);
    if (gen === my) {
      abort = null;
      if (state.kind === kind) set({ kind: null, closed: false, lost: false });
    }
  }
}

/** "Bring it back": focus the Base Account window. False when it cannot be found. */
export function focusPopup(): boolean {
  try {
    if (handle && !handle.closed) {
      handle.focus();
      set({ lost: false });
      return true;
    }
  } catch {}
  set({ lost: true });
  return false;
}

/** "Start over": close the window and give up on its answer. The panel then offers a fresh start. */
export function cancelPopup() {
  const k = state.kind;
  gen++;
  try {
    if (handle && !handle.closed) handle.close();
  } catch {}
  handle = null;
  abort?.(closedError());
  abort = null;
  set({ kind: null, closed: false, lost: false, restart: k, canRetry: !!current?.retry });
}

/** Open a fresh window for the action that was started over (needs a tap: a new window needs one). */
export function restartPopup() {
  const k = state.restart;
  const again = current?.kind === k ? current.retry : null;
  set({ restart: null, canRetry: false });
  again?.();
}

export const dismissRestart = () => set({ restart: null, canRetry: false });

/** localhost QA: show the panel for a window that never answers, to check the screen. */
export function simulatePopup(kind: PopupKind) {
  void withPopup(kind, () => new Promise<never>(() => {})).catch(() => {});
}

export function usePopupState(): PopupState {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => state,
    () => idle,
  );
}
