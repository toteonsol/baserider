"use client";
/**
 * Base Rider: ride stocks, climb the weekly board, win prizes paid in stock,
 * bring your friends.
 *
 * The shell: Home is the Weekly Stock Cup; Trade, Money, Learn and You sit
 * beside it. Every ride is live from the rider's own Base Account: "Ride a
 * stock" opens the ride setup (useRideFlow), which signs in with Base, checks
 * the region and funds, sets the rails and the budget, takes the one
 * up-front approval ("Approve and ride") and opens the road. The logic
 * lives in hooks (useLiveBridge, useRideFlow, useCup, useIncomingLinks); this
 * file only places screens.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import AppNav, { MobileTabs, type AppTab } from "./AppNav";
import Logomark from "./brand/Logomark";
import { TradeCockpit } from "./TradeCockpit";
import { MoneyScreen } from "./MoneyScreen";
import { Logbook } from "./Logbook";
import { ReceiptSheet } from "./ReceiptSheet";
import { RadioBell, RadioToasts } from "./PitRadio";
import { ChallengeBanner } from "./ChallengeCard";
import { CupHero, HowItWorks } from "./cup/CupHero";
import { CupPanel } from "./cup/CupPanel";
import { CrewPanel } from "./cup/CrewPanel";
import { RideSetup } from "./cup/RideSetup";
import { PointsSheet } from "./cup/PointsRules";
import { YouScreen } from "./cup/YouScreen";
import { useOpportunities } from "@/lib/useOpportunities";
import { useLiveBridge } from "@/lib/ride/useLiveBridge";
import { useWallet } from "@/lib/wallet/base";
import { useRideFlow } from "@/lib/cup/useRideFlow";
import { useQaRide } from "@/lib/cup/useQaRide";
import { useIncomingLinks } from "@/lib/cup/useIncomingLinks";
import { usd } from "@/lib/fmt";
import { isStock } from "@/lib/base/config";
import { CoinbaseWindowPanel } from "@/components/wallet/CoinbaseWindowPanel";
import { ReadyScreen } from "@/components/ride/ReadyScreen";
import { tickerOf } from "@/lib/usePools";
import { useModeFlow } from "@/lib/modes/useModeFlow";
import { ModesSection } from "./modes/ModesSection";
import { ModeSetup } from "./modes/ModeSetup";
import { ModeRide } from "./modes/ModeRide";
import { ConvoyPreview } from "./modes/ConvoyPreview";

// the world is heavy (three.js); load it only when a ride opens
const ThreeRide = dynamic(() => import("./ThreeRide"), { ssr: false });

type MoneyLens = "wallet" | "history";

export function Game() {
  const [tab, setTab] = useState<AppTab>("home");
  // where the rider came from, so Money can offer the way back
  const [from, setFrom] = useState<AppTab | null>(null);
  const [moneyLens, setMoneyLens] = useState<MoneyLens>("wallet");
  const [asset, setAsset] = useState<string>("TSLAc");
  const [riding, setRiding] = useState(false);
  const [qaRide, setQaRide] = useState(false);
  const [points, setPoints] = useState(false);
  const bridge = useLiveBridge(asset);
  const qa = useQaRide(bridge.feed, bridge.rails, bridge.budgetUsd);
  const wallet = useWallet();
  const links = useIncomingLinks(setAsset);
  const crewRef = useRef<HTMLDivElement>(null);
  useOpportunities();

  const go = useCallback((t: AppTab) => {
    setTab((cur) => {
      if (t !== cur) setFrom(t === "money" ? cur : null);
      return t;
    });
    window.scrollTo({ top: 0 });
  }, []);
  const openMoney = useCallback(
    (lens: MoneyLens) => {
      setMoneyLens(lens);
      go("money");
    },
    [go],
  );

  const onRoad = useCallback(
    (isQa: boolean) => {
      if (isQa) qa.start();
      setQaRide(isQa);
      setRiding(true);
    },
    [qa],
  );
  const flow = useRideFlow({ bridge, asset, setAsset, onRoad, onMoney: () => openMoney("wallet") });
  const modes = useModeFlow(bridge.region);

  // ⌘K / the rail's Ride button, from anywhere
  useEffect(() => {
    const launch = () => flow.open();
    window.addEventListener("rtn-quick-launch", launch);
    return () => window.removeEventListener("rtn-quick-launch", launch);
  }, [flow]);

  const exitRide = () => {
    // leaving the result without choosing keeps holding: the stock goes home, nothing is sold
    const h = qaRide ? qa.hold : bridge.hold;
    if (h && !h.busy) h.keep();
    setRiding(false);
    if (qaRide) qa.disarm();
    setQaRide(false);
    if (bridge.armed) void bridge.disarm();
    // the result already showed this ride's trades; the logbook keeps the receipt
    bridge.dismissReceipt();
  };
  const rideAgain = () => {
    exitRide();
    flow.open(asset);
  };
  const toCrew = () => {
    go("home");
    setTimeout(() => crewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  /* ── an experimental mode ride owns the screen ── */
  if (modes.riding) {
    return (
      <>
        <ModeRide flow={modes} />
        <CoinbaseWindowPanel />
      </>
    );
  }

  /* ── a ride is open: it owns the screen ── */
  if (riding) {
    const src = qaRide ? qa : bridge;
    return (
      <div className="fixed inset-0 z-[90] bg-ink">
        <ThreeRide
          onExit={exitRide}
          setTargetRef={src.refs.setTargetRef}
          flattenRef={src.refs.flattenRef}
          crashRef={src.refs.crashRef}
          realRef={src.refs.realRef}
          armed={src.armed}
          mode={qaRide ? "turbo" : bridge.mode === "passenger" ? "passenger" : "turbo"}
          world="base"
          challenge={links.challenge}
          ride={{
            state: src.state,
            takePct: bridge.rails.takePct,
            stopPct: bridge.rails.stopPct,
            clipUsd: bridge.rails.clipUsd,
            mid: qaRide ? qa.mid : bridge.feed.mid,
            flow: bridge.feed.flow,
            qa: qaRide,
            account: qaRide ? { budget: bridge.budgetUsd, left: qa.state?.cashLeft ?? bridge.budgetUsd } : bridge.account,
            close: qaRide ? null : bridge.close,
            hold: qaRide ? qa.hold : bridge.hold,
            onRideAgain: rideAgain,
          }}
        />
        <CoinbaseWindowPanel />
      </div>
    );
  }

  /* ── approved: the Ready screen, then the countdown ── */
  const readyView = flow.ready ? (
    <ReadyScreen
      info={{
        ticker: tickerOf(flow.ready === "live" ? (bridge.approved?.stock ?? asset) : asset),
        mid: bridge.feed.mid,
        clipUsd: bridge.rails.clipUsd,
        takePct: bridge.rails.takePct,
        stopPct: bridge.rails.stopPct,
        lossLimitUsd: bridge.rails.lossLimitUsd,
        durationSec: bridge.rails.durationSec,
        budget: flow.ready === "live" ? (bridge.approved?.budget ?? bridge.budgetUsd) : bridge.budgetUsd,
        budgetUnits: flow.ready === "live" ? (bridge.approved?.grant.budget ?? null) : null,
        asked: bridge.approved?.asked,
        capped: flow.ready === "live" ? (bridge.approved?.grant.capped ?? null) : null,
        endsAt: flow.ready === "live" ? (bridge.approved?.grant.endsAt ?? null) : null,
        qa: flow.ready === "qa",
      }}
      onStart={flow.startRide}
      onCancel={flow.cancelReady}
    />
  ) : null;

  const openRide = (s?: string) => (bridge.armed ? setRiding(true) : flow.open(s));

  return (
    <div className="min-h-[100dvh] lg:pl-[232px]">
      <AppNav
        tab={tab}
        moneyLens={tab === "money" ? moneyLens : undefined}
        youLens={tab === "you" ? "profile" : undefined}
        onHome={() => go("home")}
        onTrade={() => go("trade")}
        onGarage={() => openMoney("wallet")}
        onMoney={(l) => openMoney(l === "history" ? "history" : "wallet")}
        onYou={() => go("you")}
      />

      {/* phone brand row */}
      <header className="flex items-center justify-between px-4 pb-2 pt-[calc(12px+var(--safe-top))] lg:hidden">
        <div className="flex items-center gap-2.5">
          <Logomark size={26} />
          <span className="display whitespace-nowrap text-[14px] font-black tracking-tight text-bone">
            BASE <span className="br-grad">RIDER</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <RadioBell onRide={(a) => openRide(a)} />
          <WalletButton onMoney={() => openMoney("wallet")} compact />
        </div>
      </header>
      {/* desktop: the radio and the wallet sit top-right, in their own row */}
      <div className="relative z-50 hidden items-center justify-end gap-2 px-5 pt-4 lg:flex">
        <RadioBell onRide={(a) => openRide(a)} />
        <WalletButton onMoney={() => openMoney("wallet")} />
      </div>
      <RadioToasts onRide={(a) => openRide(a)} />

      {bridge.armed && (
        <button onClick={() => setRiding(true)} className="display sticky top-0 z-40 flex w-full items-center justify-center gap-2 border-b-2 border-[#0052FF] bg-ink/95 py-2 text-[11px] font-bold uppercase tracking-wide text-bone backdrop-blur">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#4d8bff]" /> live on Base · {asset.replace(/c$/, "")} · back to your ride
        </button>
      )}

      <main className="pb-28 lg:pb-10">
        {from && from !== tab && tab === "money" && (
          <div className="mx-auto w-full max-w-5xl px-4 pt-2">
            <button onClick={() => go(from)} className="display flex items-center gap-2 border-2 border-steel px-3 py-2 text-[11px] font-black uppercase text-bone hover:border-[#4d8bff]">
              Back to {from === "home" ? "the Cup" : from}
            </button>
          </div>
        )}
        {tab === "home" && (
          <div className="relative w-full px-4 pt-2">
            <PitLane />
            <div className="relative mx-auto w-full max-w-[1100px]">
              {links.challenge && (
                <div className="mx-auto mb-4 max-w-[720px]">
                  <ChallengeBanner
                    challenge={links.challenge}
                    connected={!!wallet.owner}
                    blocked={flow.gate.kind === "blocked"}
                    onRide={() => openRide(links.challenge!.stock)}
                    onConnect={() => void wallet.signIn()}
                  />
                </div>
              )}
              <CupHero gate={flow.gate} onRide={() => openRide()} onRideStock={(s) => openRide(s)} onPoints={() => setPoints(true)} />
              <CupPanel onPoints={() => setPoints(true)} onRide={() => openRide()} />
              <HowItWorks connected={wallet.canRide} onConnect={() => void wallet.signIn()} onRide={() => openRide()} onCrew={toCrew} />
              <ModesSection onOpen={(m) => (bridge.armed ? setRiding(true) : modes.open(m, isStock(asset) ? asset : undefined))} />
              <div ref={crewRef} className="scroll-mt-4">
                <CrewPanel onRide={() => openRide()} />
              </div>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-2 border-t border-hairline pt-5 text-[11px]">
                {(
                  [
                    ["X · @web3wikis", "https://x.com/web3wikis"],
                    ["Telegram · @surpassinggoogle", "https://t.me/surpassinggoogle"],
                    ["GitHub · source", "https://github.com/toteonsol/baserider"],
                    ["How it works", "/about"],
                  ] as const
                ).map(([t, h]) => (
                  <a key={h} href={h} target={h.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="display border border-steel px-3 py-1.5 font-bold uppercase tracking-wide text-flat hover:border-[#4d8bff] hover:text-bone">
                    {t}
                  </a>
                ))}
              </div>
              <p className="mx-auto mt-3 max-w-[560px] text-center text-[10.5px] leading-relaxed text-flat-dim">
                Independent project, not affiliated with or endorsed by Base or Coinbase. Live riding is not available to users in the United States. Trades can lose
                money. Not advice.
              </p>
            </div>
          </div>
        )}

        {tab === "trade" && (
          <TradeCockpit bridge={bridge} asset={asset} setAsset={setAsset} onRide={() => openRide(asset)} onMoney={() => openMoney("wallet")} />
        )}
        {tab === "money" &&
          (moneyLens === "history" ? (
            <div className="mx-auto w-full max-w-4xl px-4 py-4">
              <Logbook owner={wallet.owner} />
            </div>
          ) : (
            <MoneyScreen />
          ))}
        {tab === "you" && <YouScreen owner={wallet.owner} onRide={() => openRide()} onPoints={() => setPoints(true)} />}
      </main>

      <MobileTabs tab={tab} onHome={() => go("home")} onTrade={() => go("trade")} onMoney={() => openMoney("wallet")} onYou={() => go("you")} />

      {flow.sheet && <RideSetup flow={flow} bridge={bridge} challenge={links.challenge} onTrade={() => { flow.close(); go("trade"); }} onMoney={() => { flow.close(); openMoney("wallet"); }} />}
      {readyView}
      {modes.sheet && modes.sheet !== "convoy" && <ModeSetup flow={modes} onMoney={() => { modes.setSheet(null); openMoney("wallet"); }} />}
      {modes.sheet === "convoy" && <ConvoyPreview onClose={() => modes.setSheet(null)} />}
      <CoinbaseWindowPanel />
      {points && <PointsSheet onClose={() => setPoints(false)} />}
      {bridge.receipt && !bridge.armed && <ReceiptSheet receipt={bridge.receipt} onClose={bridge.dismissReceipt} />}
    </div>
  );
}

/** Sign in with Base, then short address and USDC on Base · top right on every screen */
function WalletButton({ onMoney, compact = false }: { onMoney: () => void; compact?: boolean }) {
  const w = useWallet();
  if (w.owner && w.kind === "base") {
    return (
      <button
        onClick={onMoney}
        className={`display flex items-center whitespace-nowrap border-2 border-[#0052FF] bg-[#0052FF]/10 font-bold uppercase text-bone hover:bg-[#0052FF]/25 ${compact ? "gap-1.5 px-2 py-1.5 text-[10px]" : "gap-2 px-2.5 py-1.5 text-[11px]"}`}
        title="your Base Account"
        data-testid="wallet-button"
      >
        <span className="h-2 w-2 rounded-full bg-[#4d8bff]" />
        <span className="font-telemetry normal-case text-flat">{compact ? `${w.owner.slice(0, 4)}..${w.owner.slice(-2)}` : `${w.owner.slice(0, 6)}...${w.owner.slice(-4)}`}</span>
        <span className="tabular-nums">{w.usdc == null ? "reading" : compact ? `${w.usdc.toFixed(2)} USDC` : `${usd(w.usdc)} USDC`}</span>
      </button>
    );
  }
  return (
    <button
      onClick={() => void w.signIn()}
      disabled={!!w.busy}
      className={`display flex items-center whitespace-nowrap border-2 border-[#0052FF] bg-[#0052FF] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85 disabled:opacity-60 ${compact ? "gap-1.5 px-2 py-1.5 text-[10px]" : "gap-2 px-3 py-1.5 text-[11px]"}`}
      title={w.kind === "injected" ? "riding needs Base Account; your other wallet stays connected for funding" : "sign in with your Base Account"}
      data-testid="wallet-button"
    >
      <BaseSquare />
      {w.busy === "signing in" ? "Waiting for Base Account" : "Sign in with Base"}
    </button>
  );
}

/** the Base square mark, white on the button's blue */
function BaseSquare() {
  return <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-[2px] bg-white" />;
}


/** the night light behind the hero */
function PitLane() {
  return (
    <div aria-hidden className="pointer-events-none absolute left-1/2 -top-6 h-[560px] w-screen -translate-x-1/2 lg:w-[calc(100vw-232px)]">
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(42% 40% at 28% 14%, rgba(0,82,255,.22), transparent 64%), radial-gradient(38% 38% at 74% 8%, rgba(255,255,255,.05), transparent 64%), radial-gradient(40% 34% at 50% 56%, rgba(0,82,255,.08), transparent 66%)",
        }}
      />
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cpath d='M0 60h120M60 0v120' stroke='%23ffffff' stroke-opacity='0.022' stroke-width='1'/%3E%3C/svg%3E\")",
          maskImage: "radial-gradient(120% 90% at 50% 30%, black 30%, transparent 78%)",
          WebkitMaskImage: "radial-gradient(120% 90% at 50% 30%, black 30%, transparent 78%)",
        }}
      />
    </div>
  );
}
