/**
 * THE CUP WEEK · one weekly window for every board in the app.
 *
 * A Cup week starts Monday 00:00 UTC and ends the next Monday 00:00 UTC.
 * The id is the ISO week ("2026-W50"), which starts on Monday too, so the id
 * and the window always agree. Pure functions only.
 */

const DAY = 86_400_000;
export const WEEK_MS = 7 * DAY;

/** Monday 00:00 UTC of the week holding `now` (ms). */
export function weekStart(now: number): number {
  const d = new Date(now);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const sinceMonday = (d.getUTCDay() + 6) % 7; // Monday = 0 … Sunday = 6
  return midnight - sinceMonday * DAY;
}

/** The next reset: the following Monday 00:00 UTC. */
export const weekEnd = (now: number): number => weekStart(now) + WEEK_MS;

export const msToReset = (now: number): number => Math.max(0, weekEnd(now) - now);

export const inWeek = (ts: number, now: number): boolean => ts >= weekStart(now) && ts < weekEnd(now);

/** ISO-8601 week id, "2026-W50". The ISO year can differ from the calendar year near New Year. */
export function weekId(now: number): string {
  const monday = weekStart(now);
  const thursday = new Date(monday + 3 * DAY); // the ISO year is the year of the week's Thursday
  const year = thursday.getUTCFullYear();
  const jan4 = Date.UTC(year, 0, 4);
  const week1 = weekStart(jan4);
  const n = Math.round((monday - week1) / WEEK_MS) + 1;
  return `${year}-W${String(n).padStart(2, "0")}`;
}

export const WEEK_ID_RE = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

/** "2d 4h 12m", "4h 12m 9s", "12m 9s" · the live countdown to the reset. */
export function fmtCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}
