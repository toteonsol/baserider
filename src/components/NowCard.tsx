"use client";
/**
 * NOW: the one next move, computed from what this rider has actually done.
 *
 *   free lap, connect wallet, USDC on Base, first live ride, Passenger
 */
import { useEffect, useState } from "react";
import { listRides } from "@/lib/game/rideLog";
import { useWallet } from "@/lib/wallet/base";

interface Step {
  key: string;
  label: string;
  title: string;
  body: string;
  cta: string;
  go: () => void;
}

export function NowCard({
  onPlay,
  onWallet,
  onTrade,
  onPassenger,
}: {
  onPlay: () => void;
  onWallet: () => void;
  onTrade: () => void;
  onPassenger: () => void;
}) {
  const w = useWallet();
  const [rides, setRides] = useState({ any: 0, live: 0 });
  useEffect(() => {
    const read = () => {
      const all = listRides();
      setRides({ any: all.length, live: all.filter((r) => r.live).length });
    };
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, []);

  const steps: Step[] = [
    {
      key: "lap",
      label: "free lap",
      title: "Take a free lap.",
      body: "No wallet, no money, about two minutes. You steer on a live Base pool price.",
      cta: "▶ start a free lap",
      go: onPlay,
    },
    {
      key: "wallet",
      label: "wallet",
      title: "Connect your wallet.",
      body: "Your own browser wallet on Base. It confirms every approval and every swap.",
      cta: "connect wallet",
      go: onWallet,
    },
    {
      key: "usdc",
      label: "USDC",
      title: "Hold a little USDC on Base.",
      body: "Buys are paid in USDC, and gas in ETH, both on Base.",
      cta: "check balances",
      go: onWallet,
    },
    {
      key: "live",
      label: "go live",
      title: "Ride it for real.",
      body: "Right lane buys a small capped amount of a tokenized stock, centre or left sells it. You confirm each swap.",
      cta: "go live →",
      go: onTrade,
    },
    {
      key: "passenger",
      label: "passenger",
      title: "Try Passenger.",
      body: "It follows the pool's price and flow and suggests when to hold. You still confirm every swap.",
      cta: "try passenger",
      go: onPassenger,
    },
  ];
  const done = [rides.any > 0, !!w.owner, (w.usdc ?? 0) > 0, rides.live > 0, false];
  const at = Math.max(0, done.findIndex((d) => !d));
  const s = steps[at];

  return (
    <div className="gp-e2 relative mx-auto mt-4 w-full max-w-[560px] border-2 border-papaya bg-ink-soft text-left">
      <div className="h-[2px] w-full bg-papaya" aria-hidden />
      <div className="p-4">
        <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-papaya">Your next move</div>
        <div className="display mt-1 text-[22px] font-black leading-tight text-bone">{s.title}</div>
        <p className="mt-1.5 text-[13px] leading-snug text-flat">{s.body}</p>
        <button onClick={s.go} className="gp-btn gp-btn-primary display mt-3 w-full border-2 border-papaya bg-papaya px-4 py-3 text-[13px] font-black uppercase tracking-wide text-white min-[480px]:w-auto">
          {s.cta}
        </button>
        <ol className="mt-4 flex items-center gap-1" aria-label="your progress">
          {steps.map((x, i) => (
            <li key={x.key} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <span className={`h-[5px] w-full ${done[i] ? "bg-chart" : i === at ? "bg-papaya" : "bg-steel/60"}`} />
              <span className={`truncate text-[9px] font-bold uppercase tracking-[0.08em] ${i === at ? "text-papaya" : done[i] ? "text-chart" : "text-flat-dim"}`}>
                {x.label}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
