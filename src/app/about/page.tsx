import type { Metadata } from "next";
import { Roadmap } from "@/components/Roadmap";
import { PointsRules } from "@/components/cup/PointsRules";
import { addressUrl, LIFI_DIAMOND, MAX_BUY_USD, STOCKS, USDC } from "@/lib/base/config";
import { CUP_SHARED_CONFIGURED } from "@/lib/cup/shared";
import { EXPERIMENTAL_LINE } from "@/lib/modes/config";
import { DIP_SIGMA_MINUTES, FORK_GAP_SEC, MAX_REAL_FORKS } from "@/lib/forks/forks";

export const metadata: Metadata = {
  title: "How it works · BASE RIDER",
  description:
    "Ride tokenized stocks on Base, climb the Weekly Stock Cup, bring your crew. Sign in once, set a budget, then ride with no popups. The drive is the game; every fork is a real trade from your own Base Account. Only live rides score.",
};

const STEPS = [
  { k: "Sign in with Base", v: "Your Base Account, a passkey wallet, with a little USDC to trade and a little ETH for gas. The app never holds a key or your funds." },
  { k: "Set a budget", v: "Before each ride you approve one budget in Base Account, for example $10. It ends when the ride ends. Then you ride with no popups: forks trade within that budget." },
  { k: "Ride a stock", v: "Pick TSLA, GOOGL, MSTR or NFLX. The road climbs and drops with the live price. Dodge, collect and chain your speed for score. Real money moves only at forks: you steer into the branch you want." },
  { k: "Earn Cup points", v: "A ride with at least one real trade at a fork counts on the Cup, with your drive's score. The Weekly Stock Cup resets every Monday at 00:00 UTC." },
  { k: "Bring your crew", v: "Start or join a crew with a short code. Crew points are the sum of the members' Cup points this week." },
];

const FLOW = [
  { k: "Fork", v: "A loud cue says Real fork ahead and a sign over each branch states the stakes with real numbers. The branch your car is in at the split is your choice. Do nothing, or ride on autopilot, and you take the default. Traffic and crashes never trade. There is no short." },
  { k: "Quote", v: "The app asks LI.FI for a route and refuses it if the router, tokens, amount or slippage are off." },
  { k: "Send", v: "Your ride account sends one batch with no popup: it takes what the buy still needs from your budget, approves the exact amount and swaps. The batch is simulated first; if it would fail, nothing is sent and the road says why." },
  { k: "Receipt", v: "Each swap links to its transaction on BaseScan, on your result and in your logbook." },
];

const NOTES = [
  ["Live scenery", "Price, liquidity, volume and buy and sell counts come from DexScreener's public data for each stock's deepest USDC pool."],
  ["Spot, not perps", "You own the token you buy. There is no leverage and no short."],
  ["Token, not share", "One token is not always one share, and the issuer's terms and on-chain restrictions apply."],
  ["Your keys", "The app never holds a key or your funds. Your Base Account keeps its passkey. The ride account is a Sub Account of your Base Account, made for this app: its signing key lives in this browser and it can only spend what the ride's budget allows."],
  ["After the ride", "Everything left in the ride account, USDC and any stock, goes home to your Base Account, and the ride's spend permission is revoked. If the revoke cannot go through, the permission still ends by itself at the end of the ride window."],
  ["Other wallets", "Rabby, MetaMask and other browser wallets can fund your Base Account and receive withdrawals in Money. Riding needs Base Account, because other wallets ask you to approve every trade."],
];

const FORK_LEARN = [
  {
    id: "opening",
    k: "Opening fork",
    how: "Every ride starts with it: Buy a set amount of the stock, Open a fee lane, or Just drive. Just drive is the default: no trade, play for score only.",
    risks: "A buy pays LI.FI's 0.25% and a fraction of a cent of network fee, and the price can fall after you buy.",
  },
  {
    id: "dip",
    k: "Dip fork",
    how: `The price falls from its recent high by about ${DIP_SIGMA_MINUTES === 1 ? "one minute" : `${DIP_SIGMA_MINUTES} minutes`} of its own usual movement, measured during your ride: Buy $1 more, or Keep driving (the default). Smart Drive marks the buy only when the price is under what you paid on average. This replaces Miles.`,
    risks: "A dip can keep dipping. Each buy has the same costs as any buy.",
  },
  {
    id: "profit",
    k: "Profit fork",
    how: "What the ride holds is worth more than it cost, after the costs of selling: Take profit, or Let it ride (the default). The sign shows the gain after costs, live.",
    risks: "Small rides need a real move to clear the costs, so this fork is rarer than a dip.",
  },
  {
    id: "gate",
    k: "Gate fork",
    how: "Before the ride you can set a buy gate below the price or a sell gate above it. When the price reaches it, it arrives as a fork. Because you set it in advance, the gate is the default; steer to Skip it. This replaces Gates.",
    risks: "A gate fills at the price when the swap lands, not exactly the gate's price, and a sell gate sells what the ride holds even if that is less than it cost: the sign says so.",
  },
  {
    id: "lane",
    k: "Fee lane fork (experimental)",
    how: "A fee lane is a small liquidity position in the stock's Aerodrome pool on Base, owned by your ride account. While the price is in its range the road glows gold and a fee counter ticks. When the price leaves it: Move my lane, with its cost on the sign, or Exit with fees. Smart Drive marks the branch that earns more than it costs, and that branch is the default. This replaces Range Rider.",
    risks: "At ride sizes the fees are tiny: last week a $10 lane earned well under a cent an hour, while opening and closing cost a few cents. Out of range it holds only one of the two tokens, and price moves can leave you with less than you put in (impermanent loss). It does not earn AERO.",
  },
  {
    id: "finish",
    k: "Finish forks",
    how: "At the end: Collect fees or Keep lane open, then Keep holding or Sell. Nothing sells by itself: the defaults are Collect fees and Keep holding. Everything else goes home to your Base Account.",
    risks: "A kept lane stays in your ride account and keeps the same risks. Withdraw it any time from You or Money.",
  },
  {
    id: "convoy",
    k: "Convoy (preview)",
    how: "Riders who buy and sell the same stock within a few seconds could trade with each other instead of the pool, skipping the router and pool fees on the matched part. The preview works one batch window through on example orders.",
    risks: "It needs a small settlement contract that has not been written or audited, so today it is a preview and moves no money.",
  },
] as const;

export default function About() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-[calc(24px+var(--safe-top))]">
      <a href="/" className="label hover:text-lavender">
        Back to Base Rider
      </a>
      <h1 className="font-display mt-4 text-4xl font-bold leading-tight sm:text-5xl">
        Ride stocks.
        <br />
        <span className="br-grad">Climb the weekly board.</span>
      </h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-lavender/90">
        Base Rider is a driving game on live tokenized stocks: TSLA, GOOGL, MSTR and NFLX, as TSLAc, GOOGLc, MSTRc and NFLXc on Base. The
        stock&apos;s live pool draws the road, and every ride is a real trade from your own Base Account. Sign in once, set a budget, then ride with no popups. The drive is the game, and every fork is a real trade within that budget. Rides with a real trade earn Cup points on the
        Weekly Stock Cup, and prizes will be paid in tokenized stock once the prize pool starts. Bring your friends.
      </p>

      <Section title="How it works">
        <ol className="grid gap-2 sm:grid-cols-2">
          {STEPS.map((f, i) => (
            <li key={f.k} className="card px-4 py-3">
              <div className="num text-xs text-papaya">0{i + 1}</div>
              <div className="font-display mt-1 font-bold">{f.k}</div>
              <p className="mt-1 text-sm text-lavender/80">{f.v}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Cup points">
        <PointsRules />
      </Section>

      <Section title="The Weekly Stock Cup">
        <div className="grid gap-2 sm:grid-cols-2">
          <Card k="The board" v="One board for all stocks and one per stock. It resets every Monday at 00:00 UTC, with a live countdown on the home screen." />
          <Card k="Prize pool starts soon" v="Prizes will be paid in tokenized stock, funded by a small fee on live trades. That fee is not switched on yet, so there is no prize pool and no amount to show." />
          <Card k="Free to enter" v="Nobody stakes against anyone. You trade your own stock from your own Base Account; the Cup only keeps score." />
          {CUP_SHARED_CONFIGURED ? (
            <Card
              k="One board for every rider"
              v="Every rider's live rides land on one shared board. A trade counts only after the game server checks it on Base: a confirmed swap through LI.FI from the rider's Base Account or its ride account (checked on chain to belong to that Base Account), inside this Cup week, counted once. Each wallet on the board opens on BaseScan. Putting a ride on the board takes one Base Account signature: no gas, no money moves."
            />
          ) : (
            <Card k="Where the board lives today" v="On your device: your own live rides, plus the crewmates whose crew card you opened, as of that card. A shared board for every rider comes later." />
          )}
        </div>
      </Section>

      <Section title="Forks · every fork is a real trade" id="forks">
        <div className="card border-2 border-[#ffd166]/60 px-5 py-4 text-sm text-lavender/90" id="modes">
          <p>
            The drive is a game: the road&apos;s slope follows the live price, and you dodge traffic, collect coins and chain your speed for a score. Money moves only at a fork, a visible split in the
            road with a sign on each branch. Smart Drive glows on the wiser branch; ignore the fork, or ride on autopilot, and you take the default. Forks come at least {FORK_GAP_SEC} seconds apart, at most{" "}
            {MAX_REAL_FORKS} a ride beyond the opening one, and never in the last seconds. In a 3 minute ride at US market hours you usually meet one or two. When the market is quiet or closed the road
            says &quot;Market quiet: game ride&quot;: the price barely moves, so forks are rare.
          </p>
          <p className="mt-2">
            <b className="text-[#ffd166]">Fee lanes are experimental.</b> {EXPERIMENTAL_LINE}
          </p>
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {FORK_LEARN.map((m) => (
            <div key={m.k} className="card px-4 py-3" data-testid={`learn-${m.id}`}>
              <div className="font-display font-bold">{m.k}</div>
              <p className="mt-1 text-sm text-lavender/80">{m.how}</p>
              <p className="mt-1.5 text-sm text-lavender/80">
                <b className="text-blood">Risks:</b> {m.risks}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-sm text-lavender/70">
          Cup points come from your drive&apos;s score on a ride with at least one real trade, a little for steering into Smart Drive&apos;s branch, and fee lane fees the Cup server reads from your collect
          transaction on Base (10 points a cent, up to 150 a ride). Nothing here is advice or a promise of returns.
        </p>
      </Section>

      <Section title="Limits on every ride">
        <ul className="card space-y-1.5 px-5 py-4 text-sm text-lavender/90">
          <li>Money moves only at a fork, and only on the branch your car is in at the split. The default branch never sells, except a sell gate you set before the ride.</li>
          <li>Autopilot takes the default at every fork, so it never buys or sells by itself.</li>
          <li>Ride budget: one spend permission in USDC, from $2 to ${MAX_BUY_USD}, that ends with the ride. The ride cannot take more than that from your Base Account.</li>
          <li>The end never sells by itself: you choose Keep holding or Sell, and Collect fees or Keep lane open.</li>
          <li>Slippage: quotes ask for 0.5% and anything over 1% is refused, as is a price 3% worse than the pool.</li>
          <li>Approvals: exactly the amount of one swap, never unlimited.</li>
          <li>Only the ride&apos;s own stock: what you held before is left alone, unless you press Sell all in Money.</li>
          <li>A ride works only while the page is open. A fork nobody reaches takes its default. If you close the tab, what the ride holds stays in your ride account, which is yours: Money moves it home.</li>
          <li>A failed swap never hangs: nothing is sent and one line on the road says why.</li>
        </ul>
        <p className="mt-2 text-sm text-lavender/70">
          This is a game on a real market. Trades can lose money, every swap has costs, and a past move says nothing about the next one. Nothing
          here is advice or a promise of returns.
        </p>
      </Section>

      <Section title="One fork, end to end">
        <ol className="grid gap-2 sm:grid-cols-4">
          {FLOW.map((f, i) => (
            <li key={f.k} className="card px-4 py-3">
              <div className="num text-xs text-papaya">0{i + 1}</div>
              <div className="font-display mt-1 font-bold">{f.k}</div>
              <p className="mt-1 text-sm text-lavender/80">{f.v}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Good to know">
        <div className="grid gap-2 sm:grid-cols-2">
          {NOTES.map(([k, v]) => (
            <div key={k} className="card px-4 py-3">
              <div className="font-display font-bold text-papaya">{k}</div>
              <p className="mt-1 text-sm text-lavender/80">{v}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-sm text-lavender/80">Surfer and Pulse, two more worlds on the same engine, are coming soon.</p>
      </Section>

      <Roadmap />

      <Section title="Follow and contact">
        <div className="card flex flex-wrap gap-2 px-5 py-4 text-sm">
          <a href="https://x.com/web3wikis" target="_blank" rel="noreferrer" className="btn btn-ghost">
            X · @web3wikis
          </a>
          <a href="https://t.me/surpassinggoogle" target="_blank" rel="noreferrer" className="btn btn-ghost">
            Telegram · @surpassinggoogle
          </a>
        </div>
      </Section>

      <Section title="Addresses on Base">
        <div className="card divide-y divide-line px-5 text-sm">
          <Row k="LI.FI router" a={LIFI_DIAMOND} />
          <Row k="USDC" a={USDC} />
          {Object.entries(STOCKS).map(([k, a]) => (
            <Row key={k} k={k} a={a} />
          ))}
        </div>
      </Section>

      <p className="mt-8 text-xs leading-relaxed text-mute">
        Base Rider is an independent project, not affiliated with or endorsed by Base or Coinbase. Live riding is not available to users in
        the United States. Tokenized stocks are limited to eligible jurisdictions; checking that you are eligible is on you.
      </p>
    </main>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section className="mt-10 scroll-mt-6" id={id}>
      <h2 className="label mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Card({ k, v }: { k: string; v: string }) {
  return (
    <div className="card px-4 py-3">
      <div className="font-display font-bold">{k}</div>
      <p className="mt-1 text-sm text-lavender/80">{v}</p>
    </div>
  );
}

function Row({ k, a }: { k: string; a: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span>{k}</span>
      <a href={addressUrl(a)} target="_blank" rel="noreferrer" className="num truncate text-cyan">
        {a.slice(0, 10)}…{a.slice(-6)} ↗
      </a>
    </div>
  );
}
