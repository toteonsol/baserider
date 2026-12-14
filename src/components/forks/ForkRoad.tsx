"use client";
/**
 * THE FORK ROAD · a behind-the-car night road on a canvas.
 *
 *   The drive is the game: dodge the traffic, collect coins, chain them for
 *   speed. A crash breaks the chain and slows you; it never trades.
 *   The road's slope follows the live price: it climbs while the stock
 *   rises and drops while it falls. Its edges glow green going up, red going
 *   down.
 *   A fork (from useForkRide) is placed on the road ahead: a gantry with a
 *   sign over each branch, then the road splits. Whatever branch the car is
 *   in at the split point is the choice; between branches (or on autopilot)
 *   the default branch takes the car. A fee lane in range turns the road
 *   gold.
 *
 * Steering: arrow keys or A and D; on a phone, hold the left or right half
 * of the road. The DOM signs can steer the car into a branch too (steerRef).
 */
import { useEffect, useRef } from "react";
import type { ForkRideState, GameStats } from "@/lib/forks/useForkRide";
import { resolveFork, type Fork } from "@/lib/forks/forks";

/* world units */
const SEG = 200;
const ROAD_W = 1000;
const CAM_H = 1000;
const CAM_DEPTH = 0.84;
const DRAW = 170;
const CRUISE = 24 * SEG; // units a second
/** fork layout, in segments from the gantry */
const F_GANTRY = 0;
const F_SPLIT = 3;
const F_DIV = 14;
const F_PAR = 8;
const F_CONV = 16;
const F_LEN = F_SPLIT + F_DIV + F_PAR + F_CONV;
/** where a fork is placed ahead of the car, segments */
const F_AHEAD = 150;
const METERS_PER_SEG = 5;

const LANES = [-0.66, 0, 0.66];

interface Item {
  x: number;
  kind: "coin" | "cone";
  taken?: boolean;
}
interface Seg {
  i: number;
  curve: number;
  y: number;
  items: Item[];
  /** fork data: which fork, its branch count, the segment offset from the gantry */
  fork?: { id: string; n: number; at: number };
}
interface Car {
  z: number;
  x: number;
  speed: number;
  color: string;
  hit?: boolean;
}
interface ForkPlan {
  fork: Fork;
  /** gantry segment index */
  g: number;
  chosen: number | null;
  /** the branch the car is in now, for the HUD */
}

const centers = (n: number) => (n === 3 ? [-1.55, 0, 1.55] : [-1.15, 1.15]);
const halfW = (n: number) => (n === 3 ? 0.5 : 0.56);
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** split amount (0..1) and converge-back amount (0..1) at a segment offset `a` from the gantry */
function splitAt(a: number): { split: number; back: number } {
  if (a < F_SPLIT) return { split: 0, back: 0 };
  if (a < F_SPLIT + F_DIV) return { split: ease((a - F_SPLIT) / F_DIV), back: 0 };
  if (a < F_SPLIT + F_DIV + F_PAR) return { split: 1, back: 0 };
  return { split: 1, back: ease((a - F_SPLIT - F_DIV - F_PAR) / F_CONV) };
}

const COLORS = {
  sky1: "#02040a",
  sky2: "#071636",
  grass1: "#060a12",
  grass2: "#08101c",
  road: "#141a27",
  road2: "#161d2c",
  rumble1: "#0052FF",
  rumble2: "#e8ecf5",
  lane: "rgba(255,255,255,.55)",
  up: "#3ddc84",
  down: "#ff6b7a",
  gold: "#ffd166",
};

export interface DistInfo {
  forkId: string;
  meters: number;
  /** the branch the car is in now, or null between branches or before the rider steers */
  inBranch: number | null;
  /** the rider steered since the cue */
  steered: boolean;
}

export function ForkRoad({
  s,
  onSplit,
  onGame,
  steerRef,
  distRef,
}: {
  s: ForkRideState;
  onSplit: (forkId: string, steer: number | null) => void;
  onGame: (g: GameStats) => void;
  steerRef: React.RefObject<((branch: number) => void) | null>;
  distRef: React.RefObject<DistInfo | null>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(s);
  live.current = s;
  const cb = useRef({ onSplit, onGame });
  cb.current = { onSplit, onGame };

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    let raf = 0;
    let last = performance.now();

    /* ── the world ── */
    const segs: Seg[] = [];
    let base = 0;
    let curveLeft = 0;
    let curveK = 0;
    let slope = 0;
    let slopeTarget = 0;
    let lastSeries = 0;
    const seg = (i: number) => segs[i - base];
    const make = (i: number): Seg => {
      // curves: straights and sweepers, for the feel of driving
      if (curveLeft <= 0) {
        const r = Math.random();
        curveK = r < 0.45 ? 0 : (Math.random() < 0.5 ? -1 : 1) * (r < 0.8 ? 1.6 : 3.2);
        curveLeft = 30 + Math.floor(Math.random() * 50);
      }
      curveLeft--;
      slope += (slopeTarget - slope) * 0.08;
      const prev = segs.length ? segs[segs.length - 1] : null;
      const y = prev ? prev.y + slope * SEG : 0;
      const items: Item[] = [];
      if (i > 40) {
        const r = Math.random();
        if (r < 0.05) {
          const lane = LANES[Math.floor(Math.random() * 3)];
          for (let k = 0; k < 1; k++) items.push({ x: lane, kind: "coin" });
          coinRun = { lane, left: 5 };
        } else if (coinRun.left > 0) {
          items.push({ x: coinRun.lane, kind: "coin" });
        } else if (r < 0.065) items.push({ x: LANES[Math.floor(Math.random() * 3)], kind: "cone" });
        coinRun.left = Math.max(0, coinRun.left - 1);
      }
      return { i, curve: curveK, y, items };
    };
    let coinRun = { lane: 0, left: 0 };
    const ensure = (upTo: number) => {
      while (base + segs.length <= upTo) segs.push(make(base + segs.length));
    };
    const drop = (below: number) => {
      while (segs.length && base < below) {
        segs.shift();
        base++;
      }
    };

    /* ── the car and the game ── */
    let pos = 0; // camera z
    let px = 0; // player lateral, road units
    let speed = 0;
    let steerTo: number | null = null;
    /** a branch the car is being guided into (a sign tap, autopilot, or the default) */
    let steerBranch: number | null = null;
    let keyL = false;
    let keyR = false;
    let touch = 0;
    let shake = 0;
    let crashFlash = 0;
    const cars: Car[] = [];
    const g: GameStats = { score: 0, coins: 0, chain: 0, bestChain: 0, crashes: 0, meters: 0 };
    let plan: ForkPlan | null = null;
    /** the rider steered (keys, touch or a sign) since this fork was cued: only then does the branch the car is in count as a choice */
    let steered = false;
    const pops: { t: number; text: string; color: string }[] = [];
    let lastReport = 0;

    const playerZ = () => pos + CAM_DEPTH * CAM_H;
    const pSeg = () => Math.floor(playerZ() / SEG);

    /* fork geometry at segment index i: the branches drawn there, with their centers */
    const forkAt = (i: number): { n: number; split: number; back: number; draw: number[] } | null => {
      if (!plan) return null;
      const a = i - plan.g;
      if (a < F_SPLIT || a >= F_LEN) return null;
      const n = plan.fork.branches.length;
      const { split, back } = splitAt(a);
      const decided = plan.chosen != null;
      const pastSplit = a >= F_SPLIT + F_DIV;
      const draw = decided && pastSplit ? [plan.chosen!] : !decided && a >= F_SPLIT + F_DIV + F_PAR ? [] : Array.from({ length: n }, (_, k) => k);
      return { n, split, back, draw };
    };
    const branchCenter = (n: number, k: number, split: number, back: number) => centers(n)[k] * split * (1 - back);

    /** is lateral x on the road at segment i? */
    const onRoad = (i: number, x: number) => {
      const f = forkAt(i);
      if (!f) return Math.abs(x) < 1.02;
      if (f.split < 0.25) return Math.abs(x) < 1.02 + f.split * 2;
      return f.draw.some((k) => Math.abs(x - branchCenter(f.n, k, f.split, f.back)) < halfW(f.n) + 0.04) || (f.draw.length === 0 && Math.abs(x) < 1.6);
    };
    const branchOf = (i: number, x: number): number | null => {
      if (!plan) return null;
      const n = plan.fork.branches.length;
      const a = Math.max(F_SPLIT + F_DIV, i - plan.g);
      const { split, back } = splitAt(a);
      // the branch the car is in, or the nearest one: only a two-way fork has a middle that is no choice
      if (n === 2 && Math.abs(x) < 0.3) return null;
      let best = 0;
      for (let k = 1; k < n; k++) if (Math.abs(x - branchCenter(n, k, split, back)) < Math.abs(x - branchCenter(n, best, split, back))) best = k;
      return best;
    };

    /* ── input ── */
    const down = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        keyL = true;
        steerTo = null;
        steerBranch = null;
        if (plan && plan.chosen == null) steered = true;
      }
      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        keyR = true;
        steerTo = null;
        steerBranch = null;
        if (plan && plan.chosen == null) steered = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keyL = false;
      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keyR = false;
    };
    const pdown = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      touch = e.clientX - r.left < r.width / 2 ? -1 : 1;
      steerTo = null;
      steerBranch = null;
      if (plan && plan.chosen == null) steered = true;
    };
    const pup = () => {
      touch = 0;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    cv.addEventListener("pointerdown", pdown);
    window.addEventListener("pointerup", pup);
    window.addEventListener("pointercancel", pup);
    steerRef.current = (k: number) => {
      if (!plan || plan.chosen != null) return;
      steerBranch = k;
      steerTo = null;
      steered = true;
    };

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const st = live.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (!W || !H) return;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      const c = cv.getContext("2d");
      if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);

      const moving = st.status === "riding" || st.status === "finishing";
      const ps = pSeg();
      ensure(ps + DRAW + F_LEN + 4);
      drop(ps - 8);

      /* the price sets the slope of the road being built at the horizon */
      if (st.series.length !== lastSeries && st.series.length > 1) {
        lastSeries = st.series.length;
        const a = st.series[st.series.length - 2];
        const b = st.series[st.series.length - 1];
        const ret = a > 0 ? (b - a) / a : 0;
        slopeTarget = Math.max(-0.42, Math.min(0.42, ret * 450));
      }

      /* place a new fork on the road ahead */
      if (st.active && (!plan || plan.fork.id !== st.active.id)) {
        if (!plan || ps > plan.g + F_SPLIT + F_DIV) {
          const gi = ps + Math.min(F_AHEAD, DRAW - 30);
          plan = { fork: st.active, g: gi, chosen: null };
          steered = false;
          steerBranch = null;
          for (let i = gi - 12; i < gi + F_LEN + 6; i++) {
            const sg = seg(i);
            if (sg) sg.items = [];
          }
          for (const car of cars) if (car.z > (gi - 14) * SEG && car.z < (gi + F_LEN + 6) * SEG) car.hit = true;
        }
      }
      if (plan && st.active && plan.fork.id === st.active.id) plan.fork = st.active;

      /* ── the drive ── */
      if (moving) {
        const chainBoost = 1 + 0.05 * Math.min(12, g.chain);
        const off = !onRoad(ps, px);
        const target = CRUISE * chainBoost * (off ? 0.45 : 1);
        speed += (target - speed) * Math.min(1, dt * (speed < target ? 0.9 : 2.5));
        // steering
        let steer = (keyR ? 1 : 0) - (keyL ? 1 : 0) + touch;
        // the DOM signs, autopilot, and the default between branches steer for you
        if (plan) {
          const a = ps - plan.g;
          const n = plan.fork.branches.length;
          // autopilot, or a rider who has not steered since the cue, is guided onto the default branch
          if (plan.chosen == null && (st.settings.autopilot || (!steered && a >= F_SPLIT - 2))) steerBranch = resolveFork(plan.fork, null, true).index;
          // guided into a branch: stay on the road until it splits, then follow the branch out
          if (plan.chosen == null && steerBranch != null && !keyL && !keyR && !touch) {
            const c = centers(n)[steerBranch];
            steerTo = a < F_SPLIT ? Math.sign(c) * Math.min(0.7, Math.abs(c)) : branchCenter(n, steerBranch, splitAt(a + 4).split, 0);
          }
          if (plan.chosen != null) steerBranch = null;
          if (plan.chosen != null && a < F_LEN) {
            const { split, back } = splitAt(Math.max(a, F_SPLIT + F_DIV));
            const want = branchCenter(n, plan.chosen, split, back);
            const inIt = Math.abs(px - want) < halfW(n) * 0.7;
            if (!inIt || a >= F_SPLIT + F_DIV + F_PAR) px += (want - px) * Math.min(1, dt * (inIt ? 1.2 : 3));
          }
        }
        if (steerTo != null && steer === 0) {
          const d = steerTo - px;
          steer = Math.abs(d) < 0.03 ? 0 : Math.sign(d) * Math.min(1, Math.abs(d) * 3);
          if (Math.abs(d) < 0.03) steerTo = null;
        }
        const sp = speed / CRUISE;
        px += steer * dt * (steerBranch != null ? 3.6 : 2.2) * Math.min(1, 0.4 + sp);
        // the curve pushes you out
        const cs = seg(ps);
        if (cs) px -= dt * sp * cs.curve * 0.16;
        const f = forkAt(ps);
        const lim = f ? 2.15 : 1.35;
        px = Math.max(-lim, Math.min(lim, px));
        pos += speed * dt;

        // the split point
        if (plan && plan.chosen == null && ps >= plan.g + F_SPLIT + F_DIV) {
          const inB = steered ? branchOf(ps, px) : null;
          const r = resolveFork(plan.fork, inB, st.settings.autopilot);
          plan.chosen = r.index;
          const b = plan.fork.branches[r.index];
          pops.push({ t: 2.2, text: b.label, color: b.action.k === "none" || b.action.k === "keepLane" ? "#ffffff" : COLORS.gold });
          cb.current.onSplit(plan.fork.id, inB);
        }

        // traffic
        if (Math.random() < dt * 0.55 && cars.length < 9) {
          const z = playerZ() + (DRAW - 10) * SEG;
          const zi = Math.floor(z / SEG);
          const nearFork = plan && zi > plan.g - 14 && zi < plan.g + F_LEN + 6;
          if (!nearFork) cars.push({ z, x: LANES[Math.floor(Math.random() * 3)], speed: CRUISE * (0.35 + Math.random() * 0.25), color: ["#c9d3e8", "#4d8bff", "#ff6b7a", "#8e95a6", "#3ddc84"][Math.floor(Math.random() * 5)] });
        }
        for (const car of cars) car.z += car.speed * dt;
        for (let k = cars.length - 1; k >= 0; k--) if (cars[k].z < pos - SEG * 4 || cars[k].hit) cars.splice(k, 1);
        const pz = playerZ();
        for (const car of cars) {
          if (car.hit) continue;
          if (Math.abs(car.z - pz) < SEG * 0.9 && Math.abs(car.x - px) < 0.34) {
            car.hit = true;
            crash();
          }
        }
        const here = seg(ps);
        if (here)
          for (const it of here.items) {
            if (it.taken || Math.abs(it.x - px) > 0.3) continue;
            it.taken = true;
            if (it.kind === "coin") {
              g.coins++;
              g.chain++;
              g.bestChain = Math.max(g.bestChain, g.chain);
              const pts = Math.round(25 * (1 + g.chain / 5));
              g.score += pts;
              if (g.chain % 5 === 0) pops.push({ t: 1.4, text: `Chain x${g.chain}`, color: COLORS.gold });
            } else crash();
          }
        g.score += (speed / CRUISE) * dt * 22 * (1 + Math.min(12, g.chain) * 0.08) * (off ? 0.3 : 1);
        g.meters += (speed * dt) / SEG * METERS_PER_SEG;
        if (t - lastReport > 250) {
          lastReport = t;
          cb.current.onGame({ ...g, score: Math.round(g.score) });
        }
      } else if (st.status === "countdown") {
        speed = 0;
      } else {
        speed *= 0.96;
        pos += speed * dt;
      }
      function crash() {
        g.crashes++;
        g.chain = 0;
        speed *= 0.45;
        shake = 0.45;
        crashFlash = 0.35;
        pops.push({ t: 1.2, text: "Crash: chain lost", color: COLORS.down });
      }

      // the HUD's distance to the split
      if (plan && plan.chosen == null) {
        const dSeg = plan.g + F_SPLIT + F_DIV - ps;
        const nb = plan.fork.branches.length;
        const here = dSeg < F_DIV + 4 ? branchOf(ps, px) : px < -0.35 ? 0 : px > 0.35 ? nb - 1 : nb === 3 ? 1 : null;
        distRef.current = { forkId: plan.fork.id, meters: Math.max(0, dSeg * METERS_PER_SEG), inBranch: steered ? here : null, steered };
      } else distRef.current = null;

      /* ── draw ── */
      const k = Math.min(W, H * 1.25) / 2;
      const horizon = H * 0.42;
      shake = Math.max(0, shake - dt);
      crashFlash = Math.max(0, crashFlash - dt);
      const sx = shake > 0 ? (Math.random() - 0.5) * 10 * shake : 0;
      const sy = shake > 0 ? (Math.random() - 0.5) * 8 * shake : 0;
      c.save();
      c.translate(sx, sy);

      // sky
      const sky = c.createLinearGradient(0, 0, 0, horizon + 40);
      sky.addColorStop(0, COLORS.sky1);
      sky.addColorStop(1, COLORS.sky2);
      c.fillStyle = sky;
      c.fillRect(-20, -20, W + 40, H + 40);
      // a glow on the horizon, tinted by the market's direction
      const trend = slopeTarget;
      const glow = c.createRadialGradient(W / 2, horizon, 0, W / 2, horizon, W * 0.6);
      glow.addColorStop(0, trend > 0.05 ? "rgba(61,220,132,.22)" : trend < -0.05 ? "rgba(255,107,122,.22)" : "rgba(0,82,255,.25)");
      glow.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = glow;
      c.fillRect(0, 0, W, horizon + 60);
      // stars
      c.fillStyle = "rgba(255,255,255,.5)";
      for (let n = 0; n < 60; n++) {
        const x = ((n * 97.3 + pos * 0.0004) % W + W) % W;
        const y = (n * 53.1) % (horizon * 0.8);
        c.fillRect(x, y, n % 7 === 0 ? 2 : 1, n % 7 === 0 ? 2 : 1);
      }
      // skyline
      c.fillStyle = "#0a1630";
      const cur = seg(ps)?.curve ?? 0;
      skyOff += cur * speed * dt * 0.00002 * W;
      for (let n = 0; n < 40; n++) {
        const bw = 18 + ((n * 37) % 30);
        const bh = 14 + ((n * 61) % 60);
        const x = (((n * 53 - skyOff) % (W + 80)) + W + 80) % (W + 80) - 40;
        c.fillRect(x, horizon - bh, bw, bh + 2);
      }

      // the road, near to far, clipped behind hills
      const camZ = pos;
      const ps0 = seg(ps);
      const camY = (ps0 ? ps0.y + ((playerZ() % SEG) / SEG) * ((seg(ps + 1)?.y ?? ps0.y) - ps0.y) : 0) + CAM_H;
      const camX = px * ROAD_W * 0.8;
      interface P {
        x: number;
        y: number;
        s: number;
      }
      const proj = (wx: number, wy: number, wz: number): P => {
        const dz = Math.max(1, wz - camZ);
        const s = CAM_DEPTH / dz;
        return { x: W / 2 + s * (wx - camX) * k, y: horizon - s * (wy - camY) * k, s };
      };
      let x = 0;
      let dx = 0;
      let maxy = H;
      const startI = Math.floor(camZ / SEG);
      const drawn: { i: number; p1y: number; clip: number; xoff1: number; xoff2: number }[] = [];
      const laneOpen = !!st.lane?.open;
      const laneOn = laneOpen && st.px > st.lane!.range.lo && st.px < st.lane!.range.hi;
      const pulse = 0.5 + 0.5 * Math.sin(t / 220);
      for (let n = 0; n < DRAW; n++) {
        const i = startI + n;
        const sg = seg(i);
        const sg2 = seg(i + 1);
        if (!sg || !sg2) break;
        const z1 = i * SEG;
        const z2 = (i + 1) * SEG;
        const xoff1 = x;
        const xoff2 = x + dx;
        x += dx;
        dx += sg.curve;
        const a = proj(xoff1, sg.y, z1);
        const b = proj(xoff2, sg2.y, z2);
        drawn.push({ i, p1y: a.y, clip: maxy, xoff1, xoff2 });
        if (a.y <= b.y || b.y >= maxy) continue;
        const alt = Math.floor(i / 3) % 2 === 0;
        // grass
        c.fillStyle = alt ? COLORS.grass1 : COLORS.grass2;
        c.fillRect(0, b.y, W, a.y - b.y + 1);
        // the branches drawn here (one, or the split)
        const f = forkAt(i);
        const f2 = forkAt(i + 1);
        const strips: { c1: number; c2: number; hw: number }[] = [];
        if (!f) strips.push({ c1: 0, c2: f2 ? 0 : 0, hw: 1 });
        else {
          const sp2 = f2 ?? { ...f, split: splitAt(i + 1 - (plan?.g ?? 0)).split, back: splitAt(i + 1 - (plan?.g ?? 0)).back };
          if (f.split < 0.02) strips.push({ c1: 0, c2: 0, hw: 1 });
          for (const kk of f.draw) strips.push({ c1: branchCenter(f.n, kk, f.split, f.back), c2: branchCenter(f.n, kk, sp2.split, sp2.back), hw: f.split < 0.3 ? 1 - f.split * (1 - halfW(f.n)) / 0.3 : halfW(f.n) });
          if (!f.draw.length) strips.push({ c1: 0, c2: 0, hw: 1 });
        }
        const slopeHere = (sg2.y - sg.y) / SEG;
        const edge = laneOpen ? (laneOn ? COLORS.gold : COLORS.down) : slopeHere > 0.04 ? COLORS.up : slopeHere < -0.04 ? COLORS.down : COLORS.rumble1;
        for (const sp of strips) {
          const l1 = proj(xoff1 + (sp.c1 - sp.hw) * ROAD_W, sg.y, z1);
          const r1 = proj(xoff1 + (sp.c1 + sp.hw) * ROAD_W, sg.y, z1);
          const l2 = proj(xoff2 + (sp.c2 - sp.hw) * ROAD_W, sg2.y, z2);
          const r2 = proj(xoff2 + (sp.c2 + sp.hw) * ROAD_W, sg2.y, z2);
          const rw1 = (r1.x - l1.x) * 0.06;
          const rw2 = (r2.x - l2.x) * 0.06;
          // rumble strips
          quad(c, l1.x - rw1, a.y, l1.x, l2.x, l2.x - rw2, b.y, alt ? edge : COLORS.rumble2);
          quad(c, r1.x, a.y, r1.x + rw1, r2.x + rw2, r2.x, b.y, alt ? edge : COLORS.rumble2);
          // the road
          c.fillStyle = laneOn ? (alt ? "#2a2410" : "#2f2812") : alt ? COLORS.road : COLORS.road2;
          c.beginPath();
          c.moveTo(l1.x, a.y);
          c.lineTo(r1.x, a.y);
          c.lineTo(r2.x, b.y);
          c.lineTo(l2.x, b.y);
          c.closePath();
          c.fill();
          // lane lines
          if (alt && sp.hw > 0.9) {
            c.fillStyle = laneOn ? `rgba(255,209,102,${0.4 + 0.3 * pulse})` : COLORS.lane;
            for (const lx of [-0.33, 0.33]) {
              const m1 = proj(xoff1 + (sp.c1 + lx * 2 * sp.hw) * ROAD_W, sg.y, z1);
              const m2 = proj(xoff2 + (sp.c2 + lx * 2 * sp.hw) * ROAD_W, sg2.y, z2);
              const w1 = (r1.x - l1.x) * 0.012;
              const w2 = (r2.x - l2.x) * 0.012;
              quad(c, m1.x - w1, a.y, m1.x + w1, m2.x + w2, m2.x - w2, b.y, c.fillStyle as string);
            }
          }
        }
        maxy = b.y;
      }

      // sprites far to near: gantry, cars, coins
      for (let n = drawn.length - 1; n >= 0; n--) {
        const d = drawn[n];
        const sg = seg(d.i);
        if (!sg) continue;
        const z = d.i * SEG;
        const clipY = d.clip;
        // the gantry and its signs
        if (plan && d.i === plan.g + F_GANTRY) drawGantry(c, plan.fork, (wx, wy) => proj(d.xoff1 + wx, sg.y + wy, z), clipY, W, plan.chosen);
        for (const it of sg.items) {
          if (it.taken) continue;
          const p = proj(d.xoff1 + it.x * ROAD_W, sg.y, z);
          if (p.y > clipY + 2) continue;
          const size = p.s * k * (it.kind === "coin" ? 70 : 150);
          if (size < 1) continue;
          if (it.kind === "coin") drawCoin(c, p.x, p.y - size * 1.6, size, t);
          else drawCone(c, p.x, p.y, size);
        }
        for (const car of cars) {
          if (Math.floor(car.z / SEG) !== d.i || car.hit) continue;
          const p = proj(d.xoff1 + car.x * ROAD_W, sg.y, car.z);
          if (p.y > clipY + 2) continue;
          const w = p.s * k * 520;
          if (w < 2) continue;
          drawCar(c, p.x, p.y, w, car.color, false, t);
        }
      }

      // the player's car
      const cw = Math.min(W * 0.3, k * 0.5);
      const carX = W / 2 + (px * ROAD_W - camX) * (CAM_DEPTH / (CAM_DEPTH * CAM_H)) * k;
      const carY = H - (W < 640 ? 74 : Math.max(18, H * 0.05));
      const steerTilt = ((keyR ? 1 : 0) - (keyL ? 1 : 0) + touch) * 0.04;
      c.save();
      c.translate(carX, carY);
      c.rotate(steerTilt);
      drawCar(c, 0, 0, cw, "#0052FF", true, t);
      c.restore();

      // pops (chain, crash, the branch taken)
      c.textAlign = "center";
      for (let n = pops.length - 1; n >= 0; n--) {
        const p = pops[n];
        p.t -= dt;
        if (p.t <= 0) {
          pops.splice(n, 1);
          continue;
        }
        c.globalAlpha = Math.min(1, p.t * 2);
        c.font = `900 ${Math.round(Math.max(16, k * 0.09))}px ui-sans-serif, system-ui`;
        c.fillStyle = p.color;
        c.fillText(p.text.toUpperCase(), W / 2, carY - cw * 0.9 - (2.2 - p.t) * 24 - n * 26);
        c.globalAlpha = 1;
      }
      if (crashFlash > 0) {
        c.fillStyle = `rgba(255,107,122,${crashFlash * 0.5})`;
        c.fillRect(0, 0, W, H);
      }
      c.restore();
    };
    let skyOff = 0;
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      cv.removeEventListener("pointerdown", pdown);
      window.removeEventListener("pointerup", pup);
      window.removeEventListener("pointercancel", pup);
      steerRef.current = null;
    };
    // one world per ride
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={ref} className="h-full w-full touch-none select-none" aria-label="The road. Steer with the arrow keys, or hold the left or right side of the road." data-testid="fork-road" />;
}

function quad(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, x3: number, x4: number, y2: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x1, y1);
  c.lineTo(x2, y1);
  c.lineTo(x3, y2);
  c.lineTo(x4, y2);
  c.closePath();
  c.fill();
}

function drawCoin(c: CanvasRenderingContext2D, x: number, y: number, r: number, t: number) {
  const w = Math.abs(Math.cos(t / 300 + x * 0.01));
  c.fillStyle = "rgba(255,209,102,.25)";
  c.beginPath();
  c.ellipse(x, y, r * 1.4, r * 1.4, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#ffd166";
  c.beginPath();
  c.ellipse(x, y, Math.max(1, r * (0.25 + 0.75 * w)), r, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = "#b8860b";
  c.lineWidth = Math.max(1, r * 0.15);
  c.stroke();
}

function drawCone(c: CanvasRenderingContext2D, x: number, y: number, s: number) {
  c.fillStyle = "#ff8a3d";
  c.beginPath();
  c.moveTo(x - s * 0.35, y);
  c.lineTo(x + s * 0.35, y);
  c.lineTo(x, y - s);
  c.closePath();
  c.fill();
  c.fillStyle = "#ffffff";
  c.fillRect(x - s * 0.18, y - s * 0.55, s * 0.36, s * 0.12);
}

/** a car from behind: body, cabin, tail lights */
function drawCar(c: CanvasRenderingContext2D, x: number, y: number, w: number, color: string, player: boolean, t: number) {
  const h = w * 0.42;
  c.fillStyle = "rgba(0,0,0,.45)";
  c.beginPath();
  c.ellipse(x, y, w * 0.56, h * 0.16, 0, 0, Math.PI * 2);
  c.fill();
  // body
  c.fillStyle = color;
  roundRect(c, x - w / 2, y - h * 0.85, w, h * 0.7, w * 0.08);
  // cabin
  c.fillStyle = player ? "#0a1c4a" : "#1b2233";
  roundRect(c, x - w * 0.34, y - h * 1.28, w * 0.68, h * 0.48, w * 0.1);
  c.fillStyle = "rgba(160,190,255,.25)";
  roundRect(c, x - w * 0.29, y - h * 1.2, w * 0.58, h * 0.3, w * 0.06);
  // tail lights
  c.fillStyle = player ? "#ff3b4e" : "#ff6b7a";
  roundRect(c, x - w * 0.46, y - h * 0.7, w * 0.2, h * 0.16, 2);
  roundRect(c, x + w * 0.26, y - h * 0.7, w * 0.2, h * 0.16, 2);
  if (player) {
    // the Base square on the boot, and the light trail
    c.fillStyle = "#ffffff";
    c.fillRect(x - w * 0.05, y - h * 0.62, w * 0.1, w * 0.1);
    c.fillStyle = `rgba(77,139,255,${0.25 + 0.15 * Math.sin(t / 90)})`;
    c.fillRect(x - w * 0.45, y - h * 0.18, w * 0.9, h * 0.08);
  }
  c.fillStyle = "#05070c";
  c.fillRect(x - w * 0.46, y - h * 0.16, w * 0.16, h * 0.16);
  c.fillRect(x + w * 0.3, y - h * 0.16, w * 0.16, h * 0.16);
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.max(0, r));
  c.fill();
}

/** the gantry over the road: one sign per branch, Smart Drive's glowing, the default marked */
function drawGantry(
  c: CanvasRenderingContext2D,
  f: Fork,
  P: (wx: number, wy: number) => { x: number; y: number; s: number },
  clipY: number,
  W: number,
  chosen: number | null,
) {
  const n = f.branches.length;
  const cs = centers(n);
  const base = P(0, 0);
  if (base.y > clipY + 4) return;
  const kpx = (P(ROAD_W, 0).x - base.x) / ROAD_W; // px per world unit here
  if (kpx * ROAD_W < 6) return;
  const top = P(0, 2300).y;
  // posts
  const lx = P(cs[0] * ROAD_W - halfW(n) * ROAD_W - 120, 0).x;
  const rx = P(cs[n - 1] * ROAD_W + halfW(n) * ROAD_W + 120, 0).x;
  c.fillStyle = "#2b3446";
  const pw = Math.max(2, kpx * 60);
  c.fillRect(lx - pw / 2, top, pw, base.y - top);
  c.fillRect(rx - pw / 2, top, pw, base.y - top);
  c.fillRect(lx, top, rx - lx, Math.max(2, kpx * 50));
  for (let k = 0; k < n; k++) {
    const b = f.branches[k];
    const cx = P(cs[k] * ROAD_W, 0).x;
    const sw = kpx * ROAD_W * (n === 3 ? 0.92 : 1.05);
    const sh = kpx * 900;
    const sx = cx - sw / 2;
    const sy = top + kpx * 70;
    const dim = chosen != null && chosen !== k;
    c.globalAlpha = dim ? 0.35 : 1;
    if (b.smart) {
      c.shadowColor = "#ffd166";
      c.shadowBlur = Math.max(6, sw * 0.12);
    }
    c.fillStyle = b.action.k === "none" || b.action.k === "keepLane" ? "#0d1424" : "#0a2a66";
    c.fillRect(sx, sy, sw, sh);
    c.shadowBlur = 0;
    c.lineWidth = Math.max(1.5, sw * 0.025);
    c.strokeStyle = b.smart ? "#ffd166" : "#c9d3e8";
    c.strokeRect(sx, sy, sw, sh);
    const fs = sw * 0.085;
    if (fs >= 5) {
      c.textAlign = "center";
      c.fillStyle = "#ffffff";
      c.font = `900 ${fs}px ui-sans-serif, system-ui`;
      wrap(c, b.label.toUpperCase(), cx, sy + sh * 0.3, sw * 0.9, fs * 1.1, 2);
      c.font = `600 ${fs * 0.62}px ui-sans-serif, system-ui`;
      c.fillStyle = "#c9d3e8";
      wrap(c, b.stakes, cx, sy + sh * 0.62, sw * 0.9, fs * 0.72, 2);
      c.font = `900 ${fs * 0.55}px ui-sans-serif, system-ui`;
      const tags = [b.smart ? "SMART DRIVE" : "", b.safe ? "DEFAULT" : ""].filter(Boolean).join("  ·  ");
      if (tags) {
        c.fillStyle = b.smart ? "#ffd166" : "#8e95a6";
        c.fillText(tags, cx, sy + sh * 0.92);
      }
      // the arrow down to the branch
      c.fillStyle = b.smart ? "#ffd166" : "#ffffff";
      const ay = sy + sh + kpx * 40;
      c.beginPath();
      c.moveTo(cx - fs * 0.7, ay);
      c.lineTo(cx + fs * 0.7, ay);
      c.lineTo(cx, ay + fs * 0.8);
      c.closePath();
      c.fill();
    }
    c.globalAlpha = 1;
  }
  void W;
}

function wrap(c: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number) {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (c.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) shown[maxLines - 1] = shown[maxLines - 1].replace(/\s*\S*$/, "...");
  shown.forEach((l, i) => c.fillText(l, x, y + i * lh));
}
