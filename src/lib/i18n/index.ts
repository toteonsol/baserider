/**
 * English only. The helpers stay so components can keep one way of writing
 * copy: `t("{n} riders", { n })`.
 */
type Vars = Record<string, string | number>;
const fill = (s: string, v?: Vars) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m)) : s);
export const t = (s: string, v?: Vars) => fill(s, v);
export const tx = (s: string) => s;
export const useT = () => t;
export function timeAgo(ts: number): string {
  const s = Math.round((ts - Date.now()) / 1000);
  const abs = Math.abs(s);
  const [n, unit]: [number, Intl.RelativeTimeFormatUnit] =
    abs < 60 ? [s, "second"] : abs < 3600 ? [Math.round(s / 60), "minute"] : abs < 172800 ? [Math.round(s / 3600), "hour"] : [Math.round(s / 86400), "day"];
  try {
    return new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" }).format(n, unit);
  } catch {
    return new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" }).format(n, unit);
  }
}
