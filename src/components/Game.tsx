"use client";
/**
 * Base Rider: the app. A home hub around three worlds (RIDE, SURFER, PULSE),
 * a cockpit and Money. One live bridge carries every world's lane changes to
 * spot swaps on Base.
 */
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import AppNav, { MobileTabs, type AppTab } from "./AppNav";
import Logomark from "./brand/Logomark";
import Icon from "./brand/Icon";
import { StockHero } from "./StockHero";
import { setRideAsset } from "@/lib/game/liveFeed";
import GamePicker, { type GameKey } from "./GamePicker";
import { Cartridges, DailySet } from "./ArcadeCards";
import RiderHubPanel from "./RiderHub";
import { TradeCockpit } from "./TradeCockpit";
import { MoneyScreen } from "./MoneyScreen";
import { Logbook } from "./Logbook";
import { ReceiptSheet } from "./ReceiptSheet";
import { RadioBell, RadioToasts } from "./PitRadio";
import { LiveChip } from "./LiveChip";
import { Roadmap } from "./Roadmap";
import { useOpportunities } from "@/lib/useOpportunities";
import { radio } from "@/lib/radio";
import { useLiveBridge } from "@/lib/ride/useLiveBridge";
import { career, type Career } from "@/lib/game/rideLog";
import { fetchStreak } from "@/lib/game/backend";
import { inviteLink, myCode } from "@/lib/game/referral";
import { useWallet } from "@/lib/wallet/base";
import { usd } from "@/lib/fmt";
import { parseChallenge, type Challenge } from "@/lib/game/challenge";
import { ChallengeBanner } from "./ChallengeCard";

// the worlds are heavy (three.js); load each only when it opens
const ThreeRide = dynamic(() => import("./ThreeRide"), { ssr: false });
const SurfRide = dynamic(() => import("./SurfRide"), { ssr: false });
const PulseRide = dynamic(() => import("./PulseRide"), { ssr: false });

type MoneyLens = "wallet" | "history";

export function Game() {
  const [tab, setTab] = useState<AppTab>("home");
  // where the rider came from, so Spot / Money can offer the way back
  const [from, setFrom] = useState<AppTab | null>(null);
  const [moneyLens, setMoneyLens] = useState<MoneyLens>("wallet");
  const [asset, setAsset] = useState<string>("TSLAc");
  const [world, setWorld] = useState<GameKey | null>(null);
  const [picker, setPicker] = useState(false);
  const [hub, setHub] = useState(false);
  const [stats, setStats] = useState<Career | null>(null);
  const [streak, setStreak] = useState(0);
  const [copied, setCopied] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const bridge = useLiveBridge(asset);
  const wallet = useWallet();
  useOpportunities();

  useEffect(() => {
    const read = () => setStats(career());
    read();
    // a friend's practice challenge link: strict parse, preselect its market
    const ch = parseChallenge(location.search);
    if (ch) {
      setChallenge(ch);
      setAsset(ch.stock);
    }
    void fetchStreak().then(setStreak);
    window.addEventListener("focus", read);
    const launch = () => setPicker(true);
    window.addEventListener("rtn-quick-launch", launch);
    return () => {
      window.removeEventListener("focus", read);
      window.removeEventListener("rtn-quick-launch", launch);
    };
  }, []);
  useEffect(() => {
    if (!world) setStats(career());
  }, [world]);

  const go = useCallback((t: AppTab) => {
    setTab((cur) => {
      if (t !== cur) setFrom(t === "money" ? cur : null);
      return t;
    });
    window.scrollTo({ top: 0 });
  }, []);
  const openMoney = (lens: MoneyLens) => {
    setMoneyLens(lens);
    go("money");
  };
  const closeIntro = () => {
    try {
      localStorage.setItem("br-intro", "1");
    } catch {}
  };
  // the worlds' own "go live right here" / "stop" buttons
  useEffect(() => {
    const armReq = () => {
      if (bridge.armed) return;
      if (bridge.canArm) void bridge.arm();
      else {
        setWorld(null);
        go("trade");
      }
    };
    const disarmReq = () => void bridge.disarm();
    window.addEventListener("rtn-arm-request", armReq);
    window.addEventListener("rtn-disarm-request", disarmReq);
    return () => {
      window.removeEventListener("rtn-arm-request", armReq);
      window.removeEventListener("rtn-disarm-request", disarmReq);
    };
  }, [bridge, go]);
  const exitWorld = () => {
    setWorld(null);
    if (bridge.armed) void bridge.disarm();
  };
  const driveMode = bridge.mode === "passenger" ? "passenger" : "turbo";
  // "ride this" from a radio card: switch market (not mid-ride) and open the cockpit
  const rideThis = (a: string) => {
    if (world) setWorld(null);
    if (!bridge.armed) setAsset(a);
    go("trade");
  };
  /* ── a world is open: it owns the screen ── */
  if (world) {
    const common = {
      onExit: exitWorld,
      setTargetRef: bridge.armed ? bridge.refs.setTargetRef : undefined,
      flattenRef: bridge.armed ? bridge.refs.flattenRef : undefined,
      realRef: bridge.armed ? bridge.refs.realRef : undefined,
      armed: bridge.armed,
      mode: driveMode as "turbo" | "passenger",
    };
    return (
      <div className="fixed inset-0 z-[90] bg-ink">
        {world === "ride" && (
          <ThreeRide
            {...common}
            world="base"
            challenge={challenge}
            onGoLive={() => {
              setWorld(null);
              go("trade");
            }}
          />
        )}
        {world === "surfer" && <SurfRide {...common} />}
        {world === "pulse" && <PulseRide {...common} />}
        <LiveChip bridge={bridge} asset={asset} onRide={rideThis} />
        {/* stock ride: no market chatter or pit wall over the road; the ride's own feed carries the stock's real numbers */}
      </div>
    );
  }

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
        <RadioBell onRide={rideThis} />
        <WalletButton onMoney={() => openMoney("wallet")} compact />
        </div>
      </header>
      {/* desktop: the radio and the wallet sit top-right of the page */}
      <div className="fixed right-5 top-4 z-50 hidden items-center gap-2 lg:flex">
        <RadioBell onRide={rideThis} />
        <WalletButton onMoney={() => openMoney("wallet")} />
      </div>
      <RadioToasts onRide={rideThis} />

      {bridge.armed && tab !== "trade" && (
        <button onClick={() => go("trade")} className="display sticky top-0 z-40 flex w-full items-center justify-center gap-2 border-b-2 border-chart bg-ink/95 py-2 text-[11px] font-bold uppercase tracking-wide text-chart backdrop-blur">
          <span className="h-2 w-2 animate-pulse rounded-full bg-chart" /> live on Base · {asset} · open the cockpit
        </button>
      )}

      <main className="pb-28 lg:pb-10">
        {from && from !== tab && tab === "money" && (
          <div className="mx-auto w-full max-w-5xl px-4 pt-2">
            <button onClick={() => go(from)} className="display flex items-center gap-2 border-2 border-papaya bg-papaya/10 px-3 py-2 text-[11px] font-black uppercase text-papaya hover:bg-papaya hover:text-white">
              ← back to {from === "home" ? "play" : from}
            </button>
          </div>
        )}
        {tab === "home" && (
          <div className="relative w-full px-4 pt-2">
            <PitLane />
            <div className="relative mx-auto w-full max-w-[440px] min-[900px]:max-w-[720px]">
              <StockHero
                onRideStock={(st) => {
                  if (bridge.armed) return go("trade");
                  setAsset(st);
                  setRideAsset(st);
                  setWorld("ride");
                }}
              />

              {challenge && <ChallengeBanner challenge={challenge} onRide={() => setWorld("ride")} />}
              <HowItWorks
                connected={!!wallet.owner}
                onRide={() => {
                  closeIntro();
                  setPicker(true);
                }}
                onLive={() => {
                  closeIntro();
                  go("trade");
                }}
              />
              {bridge.armed && (
                <div className="mx-auto mt-3 flex w-full max-w-[560px] items-center justify-center">
                  <button
                    onClick={() => go("trade")}
                    className="gp-btn display flex items-center gap-2 border-2 border-chart px-4 py-2.5 text-[12px] font-bold uppercase tracking-wide text-chart transition hover:bg-chart/10"
                  >
                    ● you&apos;re live · open the cockpit
                  </button>
                </div>
              )}

              {stats && stats.rides > 0 && (
                <div className="mx-auto mb-2 mt-5 w-full max-w-[560px] border-2 border-steel bg-ink-soft">
                  <div className="flex items-center justify-between border-b-2 border-steel px-4 py-2.5">
                    <span className="display text-[11px] font-bold uppercase tracking-[0.14em] text-flat">Pit board</span>
                    <span className="h-2 w-2 rounded-full bg-chart" />
                  </div>
                  <div className="grid grid-cols-3">
                    {(
                      [
                        ["Points", stats.points.toLocaleString(), "text-amber"],
                        ["Rides", String(stats.rides), "text-bone"],
                        ["Swapped", `$${Math.round(stats.realVolume).toLocaleString()}`, "text-chart"],
                      ] as const
                    ).map(([label, value, tone], i) => (
                      <div key={label} className={`px-3 py-3.5 text-center ${i < 2 ? "border-r border-hairline" : ""}`}>
                        <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-flat">{label}</div>
                        <div className={`display mt-1 text-[19px] font-bold tabular-nums min-[900px]:text-[24px] ${tone}`}>{value}</div>
                      </div>
                    ))}
                  </div>

                </div>
              )}
              {stats && stats.rides > 0 && (
                <div className="mb-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[11.5px] tabular-nums text-flat">
                  {streak > 0 && (
                    <span className="flex items-center gap-1.5">
                      <span className="relative flex items-center gap-[3px]" aria-hidden>
                        <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-amber/35" />
                        {Array.from({ length: 7 }, (_, k) => (
                          <span key={k} className={`relative h-[9px] w-[9px] ${k >= 7 - Math.min(7, streak) ? "bg-amber" : "border border-steel bg-ink"}`} />
                        ))}
                      </span>
                      <b className="text-amber">{streak}d</b>
                    </span>
                  )}
                  <button
                    onClick={() => {
                      void navigator.clipboard?.writeText(inviteLink());
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    }}
                    className="display border-2 border-steel px-2.5 py-1 text-[11px] font-bold uppercase text-bone transition hover:border-papaya hover:text-papaya"
                    title={`your invite link · your code: ${myCode()}`}
                  >
                    {copied ? "✓ copied" : "invite"}
                  </button>
                  <button onClick={() => setHub(true)} className="display border-2 border-steel px-2.5 py-1 text-[11px] font-bold uppercase text-bone transition hover:border-papaya hover:text-papaya">
                    stats
                  </button>
                </div>
              )}
            </div>

            <div className="mx-auto w-full max-w-[1100px]">
              <Cartridges
                cue={bridge.armed}
                onPlayRide={() => setWorld("ride")}
                onPlaySurf={() => setWorld("surfer")}
                onPlayPulse={() => setWorld("pulse")}
              />
              <DailySet />
              <Sellers
                onPassenger={() => {
                  bridge.setMode("passenger");
                  go("trade");
                }}
                onYou={() => go("you")}
              />
              <Roadmap />
              <div className="mt-8 flex flex-wrap items-center justify-center gap-2 border-t border-hairline pt-5 text-[11px]">
                {(
                  [
                    ["X · @web3wikis", "https://x.com/web3wikis"],
                    ["Telegram · @surpassinggoogle", "https://t.me/surpassinggoogle"],
                    ["GitHub · source", "https://github.com/toteonsol/baserider"],
                    ["How it works", "/about"],
                  ] as const
                ).map(([t, h]) => (
                  <a key={h} href={h} target={h.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="display border border-steel px-3 py-1.5 font-bold uppercase tracking-wide text-flat hover:border-papaya hover:text-papaya">
                    {t}
                  </a>
                ))}
              </div>
              <p className="mx-auto mt-3 max-w-[560px] text-center text-[10.5px] leading-relaxed text-flat-dim">
                Independent project, not affiliated with or endorsed by Base or Coinbase. Live trading is not available to users in the United States. Not advice.
              </p>
            </div>
          </div>
        )}

        {tab === "trade" && <TradeCockpit bridge={bridge} asset={asset} setAsset={setAsset} onRide={() => setPicker(true)} onMoney={() => openMoney("wallet")} />}
        {tab === "money" &&
          (moneyLens === "history" ? (
            <div className="mx-auto w-full max-w-4xl px-4 py-4">
              <Logbook owner={wallet.owner} />
            </div>
          ) : (
            <MoneyScreen />
          ))}
        {tab === "you" && (
          <div className="mx-auto w-full max-w-[1100px] px-4">
            <div className="mt-6">
              <Logbook owner={wallet.owner} />
            </div>
          </div>
        )}
      </main>

      <MobileTabs tab={tab} onHome={() => go("home")} onTrade={() => go("trade")} onMoney={() => openMoney("wallet")} onYou={() => go("you")} />

      {picker && (
        <GamePicker
          armed={bridge.armed}
          onPick={(g) => {
            setPicker(false);
            setWorld(g);
          }}
          onClose={() => setPicker(false)}
          onGoLive={() => {
            setPicker(false);
            go("trade");
          }}
        />
      )}
      {hub && <RiderHubPanel onClose={() => setHub(false)} />}
      {bridge.receipt && !bridge.armed && (
        <ReceiptSheet
          receipt={bridge.receipt}
          onClose={bridge.dismissReceipt}
        />
      )}
    </div>
  );
}

/** the wallet is the showcase: Connect wallet, then short address and USDC on Base */
function WalletButton({ onMoney, compact = false }: { onMoney: () => void; compact?: boolean }) {
  const w = useWallet();
  if (w.owner) {
    return (
      <button
        onClick={onMoney}
        className={`display flex items-center whitespace-nowrap border-2 border-[#0052FF] bg-[#0052FF]/10 font-bold uppercase text-bone hover:bg-[#0052FF]/25 ${compact ? "gap-1.5 px-2 py-1.5 text-[10px]" : "gap-2 px-2.5 py-1.5 text-[11px]"}`}
        title="your wallet on Base"
        data-testid="wallet-button"
      >
        <span className="h-2 w-2 rounded-full bg-chart" />
        <span className="font-telemetry normal-case text-flat">{compact ? `${w.owner.slice(0, 4)}..${w.owner.slice(-2)}` : `${w.owner.slice(0, 6)}...${w.owner.slice(-4)}`}</span>
        <span className="tabular-nums">{w.usdc == null ? "reading" : compact ? `${w.usdc.toFixed(2)} USDC` : `${usd(w.usdc)} USDC`}</span>
      </button>
    );
  }
  return (
    <button
      onClick={() => (w.hasWallet ? void w.connect() : onMoney())}
      disabled={!!w.busy}
      className="display flex items-center gap-2 whitespace-nowrap border-2 border-[#0052FF] bg-[#0052FF] px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85 disabled:opacity-60"
      data-testid="wallet-button"
    >
      {w.busy ? "connecting" : "Connect wallet"}
    </button>
  );
}

/** the whole story in three numbered steps · one primary move */
function HowItWorks({ connected, onRide, onLive }: { connected: boolean; onRide: () => void; onLive: () => void }) {
  const steps: [Parameters<typeof Icon>[0]["name"], string, string][] = [
    ["arcade", "Ride a live stock", "Pick a tokenized stock. Its live price drives the road. No wallet needed."],
    ["flag", "Dare a friend", "Send your score. They race the same stock, right now."],
    connected
      ? ["shield", "You're connected", "Pick Live and your lane trades: it buys or sells small, capped amounts with your USDC on Base. Not for US users."]
      : ["shield", "Go live with your wallet", "When you are ready, connect your own wallet and add USDC on Base. Your lane then buys or sells small, capped amounts. Not for US users."],
  ];
  return (
    <div className="gp-e2 relative mx-auto mt-6 w-full max-w-[560px] overflow-hidden border-2 border-steel bg-ink-soft/80 text-left" role="region" aria-label="how it works" data-testid="how-it-works">
      <div className="checker h-[6px] w-full opacity-80" aria-hidden />
      <div className="p-4">
        <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-papaya">How it works</div>
        <ol className="mt-3 space-y-3">
          {steps.map(([icon, title, line], i) => (
            <li key={title} className="flex gap-3">
              <span className="display grid h-8 w-8 shrink-0 place-items-center border-2 border-papaya bg-ink text-[14px] font-black text-papaya">{i + 1}</span>
              <span className="min-w-0">
                <span className="display flex items-center gap-1.5 text-[14px] font-bold text-bone">
                  {title}
                  <Icon name={icon} size={14} className="text-flat" />
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-flat">{line}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={onRide}
            className="gp-btn gp-btn-primary display w-full border-2 border-papaya bg-papaya px-4 py-3 text-[13px] font-black uppercase tracking-wide text-white min-[480px]:w-auto"
          >
            ▶ Start riding
          </button>
          <button
            onClick={onLive}
            className="gp-btn display w-full border-2 border-steel px-4 py-3 text-[12px] font-bold uppercase tracking-wide text-flat transition hover:border-papaya hover:text-papaya min-[480px]:w-auto"
          >
            Set up a live ride
          </button>
        </div>
      </div>
    </div>
  );
}

/** the paddock's ambience · night light behind the hero */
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

/** what exists here and nowhere else · every card is a door */
function Sellers({ onPassenger, onYou }: { onPassenger: () => void; onYou: () => void }) {
  const cards: [Parameters<typeof Icon>[0]["name"], string, string, string | (() => void)][] = [
    ["flag", "A lane is an order", "right buys a tokenized stock with USDC, centre and left sell it back, each a Base transaction you can open", "/about"],
    ["shield", "Your wallet signs", "exact-amount approvals only, a fixed router address, and nothing moves without your confirmation", "/about"],
    ["spark", "Passenger", "follows the pool's price and flow inside your rails; you still confirm every swap", onPassenger],
    ["trophy", "Receipts", "every live swap on the receipt carries its Base transaction", onYou],
    ["wallet", "Practice is free", "every world runs on a live pool price with no wallet at all", "/about"],
    ["scale", "Small by design", "a size cap, a slippage cap, a stop, a max loss and a timer on every ride", "/about"],
  ];
  return (
    <div className="mt-9 w-full">
      <div className="display text-[19px] font-black uppercase text-bone min-[900px]:text-[22px]">What you get</div>
      <p className="mt-1 text-[12.5px] text-flat">every card is a door</p>
      <div className="mt-3 grid grid-cols-1 border-2 border-steel min-[640px]:grid-cols-2 min-[980px]:grid-cols-3">
        {cards.map(([icon, title, line, dest], i) => {
          const inner = (
            <>
              <span className="grid h-9 w-9 shrink-0 place-items-center border border-steel bg-ink">
                <Icon name={icon} size={18} className="text-papaya" />
              </span>
              <span>
                <span className="display block text-[13.5px] font-bold text-bone">{title}</span>
                <span className="mt-1 block text-[11.5px] leading-snug text-flat">{line}</span>
              </span>
            </>
          );
          const cls = `flex items-start gap-3 bg-ink-soft/60 px-4 py-4 text-left transition hover:bg-ink-soft ${
            i < 5 ? "border-b-2 border-dashed border-hairline" : ""
          } min-[640px]:[&:nth-child(odd)]:border-r-2 min-[640px]:[&:nth-child(odd)]:border-dashed min-[640px]:[&:nth-child(odd)]:border-hairline min-[640px]:[&:nth-child(n+5)]:border-b-0 min-[980px]:[&:nth-child(3n)]:border-r-0 min-[980px]:[&:nth-child(n+4)]:border-b-0 min-[980px]:[&:not(:nth-child(3n))]:border-r-2 min-[980px]:[&:not(:nth-child(3n))]:border-dashed min-[980px]:[&:not(:nth-child(3n))]:border-hairline`;
          return typeof dest === "string" ? (
            <a key={title} href={dest} className={cls}>
              {inner}
            </a>
          ) : (
            <button key={title} onClick={dest} className={cls}>
              {inner}
            </button>
          );
        })}
      </div>
    </div>
  );
}
