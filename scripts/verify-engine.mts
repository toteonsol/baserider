/**
 * Safety-rail checks for the ride engine, on scripted price paths.
 *   npm run verify:engine
 */
import { RideEngine, PaperExecutor, DEFAULT_RAILS, RAIL_LIMITS, clampRails } from "../src/lib/ride/engine";

let failed = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`);
  if (!cond) failed++;
};
const rails = { ...DEFAULT_RAILS, throttleMs: 0 };

async function run(path: number[], targets: Record<number, -1 | 0 | 1>, r = rails) {
  const e = new RideEngine(new PaperExecutor(0), r);
  e.start();
  for (let i = 0; i < path.length; i++) {
    if (targets[i] !== undefined) e.setTarget(targets[i]);
    await e.tick(path[i]);
    // throttle is wall-clock; step past it
    (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  }
  return e;
}

{
  const e = await run([100, 100, 101, 102], { 0: 1 });
  check("long opens on target and tracks P&L", e.state.band === 1 && e.state.size > 0);
  await e.end(102);
  check("end flattens and books the gain", e.state.size === 0 && e.state.realized > 0 && e.state.status === "ended");
}
{
  const e = await run([100, 100, 97], { 0: 1 });
  check("stop: a 3% fall sells to flat", e.state.wipeouts === 1 && e.state.band === 0 && e.state.size === 0);
}
{
  const big = { ...rails, clipUsd: 50, lossLimitUsd: 1, stopPct: 10 };
  const e = await run([100, 100, 99, 97], { 0: 1 }, big);
  check("max loss ends the ride and sells", e.state.status === "ended" && e.state.endReason === "loss-limit" && e.state.size === 0);
}
{
  const e = await run([100, 100, 100, 100], { 0: 1, 2: -1 });
  check("left lane sells and never shorts", e.state.band === 0 && e.state.size === 0 && e.state.fills.map((f) => f.action).join() === "open-long,close");
}
{
  const e = await run([100, 100, 106], { 0: 1 }, { ...rails, takePct: 5 });
  check("take-profit sells at the target", e.state.takes === 1 && e.state.band === 0 && e.state.realized > 0);
}
{
  // a declined sell must not keep prompting
  let asks = 0;
  const paper = new PaperExecutor(0);
  const e = new RideEngine(
    { kind: "paper", open: (s, u, m) => paper.open(s, u, m), close: async () => (asks++, { ok: false, error: "declined" }) },
    rails,
  );
  e.start();
  e.setTarget(1);
  for (const px of [100, 90, 89, 88, 87]) {
    await e.tick(px);
    (e as unknown as { lastOrderAt: number }).lastOrderAt = 0;
  }
  check("a declined sell is asked once", asks === 1 && e.state.band === 1);
  await Promise.all([e.end(87), e.end(87)]);
  check("ending asks once more, once", asks === 2 && e.state.status === "ended");
}
{
  const c = clampRails({ clipUsd: 10_000, stopPct: 50, takePct: 0, lossLimitUsd: 999, durationSec: 99_999, throttleMs: 0 });
  check("rails clamp to hard ceilings", c.clipUsd === RAIL_LIMITS.clipUsdMax && c.lossLimitUsd === RAIL_LIMITS.lossLimitMax && c.durationSec === RAIL_LIMITS.durationMax && c.throttleMs >= 800);
}
process.exit(failed ? 1 : 0);
