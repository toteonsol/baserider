"use client";
/**
 * THE MODE ROAD · a canvas, seen from above. Across the road is price: the
 * car is the pool price and stays in the middle; the world slides under it.
 * Up the screen is the road ahead.
 *
 *   range   the road's edges are the position's range; off them the car is
 *           on gravel (red). The dashed line is Smart Drive's line (where it
 *           would center the road).
 *   gates   each gate is a post at its price, with its distance in dollars
 *           and road meters.
 *   miles   marker lines every 100 m; the road runs as fast as the throttle.
 *
 * Pure drawing from the state it is given; no money logic here.
 */
import { useEffect, useRef } from "react";
import type { ModeRideState } from "@/lib/modes/useModeRide";
import { gateDistance, ROAD } from "@/lib/modes/drive";

const C = {
  ink: "#0a0b0d",
  road: "#152039",
  roadOff: "#2a1418",
  edge: "#4d8bff",
  edgeOff: "#ff6b7a",
  lane: "rgba(255,255,255,.16)",
  ghost: "#ffd166",
  car: "#ffffff",
  buy: "#3ddc84",
  sell: "#ff6b7a",
  text: "#a3a9b8",
  bone: "#ffffff",
};

export function ModeRoad({ s }: { s: ModeRideState }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef(s);
  live.current = s;
  const cam = useRef(0);
  const scroll = useRef(0);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    let raf = 0;
    let last = performance.now();
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      const st = live.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      const g = cv.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = C.ink;
      g.fillRect(0, 0, W, H);
      const px = st.px;
      if (!px) {
        g.fillStyle = C.text;
        g.font = "600 13px ui-sans-serif, system-ui";
        g.textAlign = "center";
        g.fillText("Reading the pool price", W / 2, H / 2);
        return;
      }
      // the camera follows the car, smoothly
      cam.current = cam.current ? cam.current + (px - cam.current) * Math.min(1, dt * 3) : px;
      const road = st.road;
      const span = road ? Math.max(((road.range.hi - road.range.lo) / 2 / px) * 1.5, 0.004) : ROAD.windowPct;
      const half = W * 0.44;
      const X = (p: number) => W / 2 + ((p - cam.current) / (cam.current * span)) * half;
      const carY = H * 0.76;
      // speed: miles by throttle, the rest a steady cruise
      const speed = st.settings.mode === "miles" ? 10 + 30 * st.throttle : 14;
      const riding = st.status === "riding" || st.status === "busy";
      if (riding) scroll.current += speed * dt * 9;
      const sc = scroll.current;

      // road surface
      if (road) {
        const lo = X(road.range.lo);
        const hi = X(road.range.hi);
        const off = !(px > road.range.lo && px < road.range.hi) || !road.open;
        g.fillStyle = "#1a1410";
        g.fillRect(0, 0, W, H);
        g.fillStyle = off ? C.roadOff : C.road;
        g.fillRect(lo, 0, hi - lo, H);
        g.strokeStyle = off ? C.edgeOff : C.edge;
        g.lineWidth = 3;
        for (const x of [lo, hi]) {
          g.beginPath();
          g.moveTo(x, 0);
          g.lineTo(x, H);
          g.stroke();
        }
        // the road out of sight: say which way it is
        if (hi < 0 || lo > W) {
          g.font = "700 11px ui-monospace, monospace";
          g.fillStyle = C.bone;
          g.textAlign = hi < 0 ? "left" : "right";
          const t = hi < 0 ? `< road ends $${road.range.hi.toFixed(2)}` : `road starts $${road.range.lo.toFixed(2)} >`;
          g.fillText(t, hi < 0 ? 10 : W - 10, H * 0.45);
        }
        // gravel ticks outside the road
        g.fillStyle = "rgba(255,255,255,.05)";
        for (let y = -(sc % 22); y < H; y += 22) {
          for (let x = (y * 7) % 31; x < lo - 4; x += 31) g.fillRect(x, y, 3, 3);
          for (let x = hi + 6 + ((y * 5) % 29); x < W; x += 29) g.fillRect(x, y, 3, 3);
        }
        // edge labels
        g.font = "700 11px ui-monospace, monospace";
        g.fillStyle = C.bone;
        g.textAlign = "center";
        g.fillText(`$${road.range.lo.toFixed(2)}`, Math.max(34, Math.min(W - 34, lo)), H - 14);
        g.fillText(`$${road.range.hi.toFixed(2)}`, Math.max(34, Math.min(W - 34, hi)), H - 14);
      } else {
        g.fillStyle = C.road;
        g.fillRect(W * 0.04, 0, W * 0.92, H);
      }
      // lane dashes
      g.strokeStyle = C.lane;
      g.lineWidth = 2;
      g.setLineDash([18, 22]);
      g.lineDashOffset = -sc;
      for (const k of [-0.5, 0.5]) {
        g.beginPath();
        g.moveTo(W / 2 + k * half, 0);
        g.lineTo(W / 2 + k * half, H);
        g.stroke();
      }
      g.setLineDash([]);

      // miles: a marker line every 100 m
      if (st.settings.mode === "miles") {
        const pxPerM = 1.6;
        const m0 = st.miles.meters;
        g.font = "700 10px ui-monospace, monospace";
        g.textAlign = "left";
        for (let m = Math.ceil(m0 / 100) * 100; m < m0 + H / pxPerM; m += 100) {
          const y = carY - (m - m0) * pxPerM;
          g.strokeStyle = m % 1000 === 0 ? "rgba(61,220,132,.7)" : "rgba(255,255,255,.18)";
          g.lineWidth = m % 1000 === 0 ? 2 : 1;
          g.beginPath();
          g.moveTo(W * 0.06, y);
          g.lineTo(W * 0.94, y);
          g.stroke();
          g.fillStyle = C.text;
          g.fillText(`${m.toLocaleString("en-US")} m`, W * 0.06 + 4, y - 4);
        }
      }

      // Smart Drive's line
      if (st.ghost && (st.settings.mode === "range" || st.settings.mode === "miles")) {
        const gx = X(st.ghost);
        g.strokeStyle = C.ghost;
        g.lineWidth = 2;
        g.setLineDash([6, 8]);
        g.lineDashOffset = -sc * 0.5;
        g.beginPath();
        g.moveTo(gx, 0);
        g.lineTo(gx, carY - 30);
        g.stroke();
        g.setLineDash([]);
        g.font = "700 10px ui-sans-serif, system-ui";
        g.fillStyle = C.ghost;
        g.textAlign = "center";
        g.fillText("SMART DRIVE LINE", Math.max(60, Math.min(W - 60, gx)), H - 32);
      }

      // gates
      for (const [gi, gt] of st.gates.filter((x) => x.status !== "cancelled").entries()) {
        const x = X(gt.px);
        const col = gt.side === "buy" ? C.buy : C.sell;
        const done = gt.status === "filled" || gt.status === "failed";
        g.globalAlpha = done ? 0.35 : 1;
        g.strokeStyle = col;
        g.lineWidth = 3;
        g.beginPath();
        // below the title, clock and End overlays on every width
        g.moveTo(x, 96);
        g.lineTo(x, H);
        g.stroke();
        g.fillStyle = col;
        g.fillRect(x - 7, 96, 14, 6);
        const d = gateDistance(gt.px, px);
        g.font = "800 11px ui-sans-serif, system-ui";
        g.textAlign = "center";
        const lx = Math.max(70, Math.min(W - 70, x));
        // each gate its own row, so labels of gates close together never overlap
        const ly = 116 + (gi % 4) * 34;
        g.fillText(`${gt.side === "buy" ? "BUY" : "SELL"} $${gt.px.toFixed(2)}`, lx, ly);
        g.font = "600 10px ui-monospace, monospace";
        g.fillStyle = C.bone;
        g.fillText(gt.status === "open" ? `${d.usd >= 0 ? "+" : "-"}$${Math.abs(d.usd).toFixed(2)} · ${d.meters.toFixed(1)} m` : gt.status, lx, ly + 14);
        g.globalAlpha = 1;
      }

      // the price trail behind the car
      const ser = st.series;
      if (ser.length > 1) {
        g.strokeStyle = "rgba(255,255,255,.45)";
        g.lineWidth = 2;
        g.beginPath();
        for (let i = 0; i < ser.length; i++) {
          const k = ser.length - 1 - i;
          const y = carY + k * 9;
          const x = X(ser[i]);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }

      // the car
      const cx = X(px);
      g.save();
      g.translate(cx, carY);
      g.fillStyle = "rgba(0,82,255,.35)";
      g.beginPath();
      g.ellipse(0, 6, 22, 30, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = C.car;
      g.beginPath();
      g.moveTo(0, -24);
      g.lineTo(13, 14);
      g.lineTo(0, 8);
      g.lineTo(-13, 14);
      g.closePath();
      g.fill();
      g.restore();
      g.font = "800 12px ui-monospace, monospace";
      g.fillStyle = C.bone;
      g.textAlign = "center";
      g.fillText(`$${px.toFixed(2)}`, cx, carY + 34);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={ref} className="h-full w-full" aria-label="The road: across is price, the car is the pool price" data-testid="mode-road" />;
}
