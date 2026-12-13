import type { Metadata } from "next";
import { Roadmap } from "@/components/Roadmap";
import { PointsRules } from "@/components/cup/PointsRules";
import { addressUrl, LIFI_DIAMOND, MAX_BUY_USD, STOCKS, USDC } from "@/lib/base/config";
import { CUP_SHARED_CONFIGURED } from "@/lib/cup/shared";
import { EXPERIMENTAL_LINE } from "@/lib/modes/config";

export const metadata: Metadata = {
  title: "How it works · BASE RIDER",
  description:
    "Ride tokenized stocks on Base, climb the Weekly Stock Cup, bring your crew. Sign in once, set a budget, then ride with no popups. Every ride is a small, capped spot trade from your own Base Account. Only live rides score.",
};

const STEPS = [
  { k: "Sign in with Base", v: "Your Base Account, a passkey wallet, with a little USDC to trade and a little ETH for gas. The app never holds a key or your funds." },
  { k: "Set a budget", v: "Before each ride you approve one budget in Base Account, for example $10. It ends when the ride ends. Then you ride with no popups: your lane trades within that budget." },
  { k: "Ride a stock", v: "Pick TSLA, GOOGL, MSTR or NFLX. Two meanings only: the right lane is HOLD (you own the stock), the left two lanes are CASH." },
  { k: "Earn Cup points on every live trade", v: "Every live trade earns Cup points. The Weekly Stock Cup resets every Monday at 00:00 UTC." },
  { k: "Bring your crew", v: "Start or join a crew with a short code. Crew points are the sum of the members' Cup points this week." },
];

const FLOW = [
  { k: "Lane change", v: "Moving into the right lane buys one buy size of the stock; staying there keeps holding. Moving into either left lane sells everything. Red cars never trade: hitting one only costs Cup points. There is no short." },
  { k: "Quote", v: "The app asks LI.FI for a route and refuses it if the router, tokens, amount or slippage are off." },
  { k: "Send", v: "Your ride account sends one batch with no popup: it takes what the buy still needs from your budget, approves the exact amount and swaps. The batch is simulated first; if it would fail, nothing is sent, the ride stays in cash and says why." },
  { k: "Receipt", v: "Each swap links to its transaction on BaseScan, on your result and in your logbook." },
];

const NOTES = [
  ["Live scenery", "Price, liquidity, volume and buy and sell counts come from DexScreener's public data for each stock's deepest USDC pool."],
  ["Spot, not perps", "You own the token you buy. There is no leverage and no short."],
  ["Token, not share", "One token is not always one share, and the issuer's terms and on-chain restrictions apply."],
  ["Your keys", "The app never holds a key or your funds. Your Base Account keeps its passkey. The ride account is a Sub Account of your Base Account, made for this app: its signing key lives in this browser and it can only spend what the ride's budget allows."],
  ["After the ride", "Everything left in the ride account, USDC and any stock, goes home to your Base Account, and the ride's spend permission is revoked. If the revoke cannot go through, the permission still ends by itself at the end of the ride window."],
  ["Other wallets", "Rabby, MetaMask and other browser wallets can fund your Base Account and receive withdrawals in Money. Riding needs Base Account, because other wallets ask you to approve every lane change."],
];

const MODE_LEARN = [
  {
    id: "range",
    k: "Range Rider",
    how: "The road's edges are a price range, the car is the stock's price in its Aerodrome pool on Base. Your small budget becomes a liquidity position in that pool, split into USDC and the stock, owned by your ride account. While the price stays between the edges, every swap through the pool pays your position a small share of its fee. Off the road it earns nothing and holds only one of the two: all USDC above the road, all stock below it.",
    limits: "Smart Drive suggests the road's width from recent moves (Calm, Normal, Wild). If the price leaves the road for the seconds you choose, it exits to USDC or recenters, your choice. A recenter goes only when the last one was at least a minute ago and it costs no more than the fees it is likely to earn; otherwise it holds and says why. Your max loss always exits. The screen shows what you would get if you exited now, and how much price moves cost you against just holding (impermanent loss).",
    risks: "At ride sizes the fees are tiny: last week a $10 road earned well under a cent an hour, while opening and closing cost a few cents in network fees and LI.FI's 0.25% swap fee. Keeping the road open after the ride is how fees add up, and it keeps the same risks. A price that runs away leaves you holding the side that lost. The position does not earn AERO: that goes to staked positions, and the gauge takes back AERO from anything unstaked within about 50 minutes.",
  },
  {
    id: "miles",
    k: "Miles buy stock",
    how: "Drive, and the distance buys the stock: every 100 m owes 10 cents. Cents are batched into buys of at least $1, at most one every 10 seconds, so costs stay sane. Speed sets the pace. The screen shows what you bought and your average price.",
    limits: "Smart Drive can set the speed: slower when the price runs above its recent line, faster below it. The budget caps the total; your max loss stops the buying.",
    risks: "Each buy pays LI.FI's 0.25% and about a third of a cent of network fee. Buying slowly does not protect you from the price falling afterwards.",
  },
  {
    id: "gates",
    k: "Gates",
    how: "Drop a buy gate below the price or a sell gate above it on the road ahead. Each shows its distance in dollars and in road meters. When the price reaches a gate during the ride, it fills through the same checked swap as every ride.",
    limits: "Smart Drive spaces the gate choices by how much the stock has been moving. Four open gates at most; buy gates spend a set size each, inside the budget; sell gates sell only what this ride bought; max loss ends the ride.",
    risks: "Gates fill only while the ride is open, a price can pass a gate and keep going, and a gate fills at the price when the swap lands, not exactly the gate's price.",
  },
  {
    id: "convoy",
    k: "Convoy (preview)",
    how: "Riders who buy and sell the same stock within a few seconds could trade with each other instead of the pool, skipping the router and pool fees on the matched part. The preview works one batch window through on example orders.",
    limits: "It would settle both sides in one transaction or not at all, at the pool's own price, with each rider's signed worst price and deadline.",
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
        stock&apos;s live pool draws the road, and every ride is a real trade from your own Base Account. Sign in once, set a budget, then ride with no popups. Your lane trades within that budget. Every live trade earns Cup points on the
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

      <Section title="Modes · experimental" id="modes">
        <div className="card border-2 border-[#ffd166]/60 px-5 py-4 text-sm text-lavender/90">
          <p>
            <b className="text-[#ffd166]">{EXPERIMENTAL_LINE}</b> Four new ways to ride. You do not need trading skill: Smart Drive suggests the settings, draws a line on the road
            showing where it would steer, and can steer for you. Every mode has limits built in and never sells by itself at the end: you choose to keep or sell.
          </p>
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {MODE_LEARN.map((m) => (
            <div key={m.k} className="card px-4 py-3" data-testid={`learn-${m.id}`}>
              <div className="font-display font-bold">{m.k}</div>
              <p className="mt-1 text-sm text-lavender/80">{m.how}</p>
              <p className="mt-1.5 text-sm text-lavender/80">
                <b className="text-papaya">Built-in limits:</b> {m.limits}
              </p>
              <p className="mt-1.5 text-sm text-lavender/80">
                <b className="text-blood">Risks:</b> {m.risks}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-sm text-lavender/70">
          Points in the modes come from good decisions and real fees, not from how much you trade: staying on the road, holding when a recenter would cost more than it earns,
          gates that filled, miles that bought below the ride&apos;s average price, and Range Rider fees the Cup server reads from your collect transaction on Base (10 points a cent,
          up to 150 a ride). Nothing here is advice or a promise of returns.
        </p>
      </Section>

      <Section title="Rails on every ride">
        <ul className="card space-y-1.5 px-5 py-4 text-sm text-lavender/90">
          <li>Take profit and stop: you set them before every ride, for example sell if the stock rises 2% or falls 1.5% from your buy price. On the road they are two gates, green and red, that move with the real price.</li>
          <li>Size cap: no buy can spend more than ${MAX_BUY_USD}.</li>
          <li>Ride budget: one spend permission in USDC, from $2 to ${MAX_BUY_USD}, that ends with the ride. The ride cannot take more than that from your Base Account.</li>
          <li>Max loss: the ride sells and ends, with no popup. Timer and Exit: the ride ends and nothing sells by itself. You choose Keep holding or Sell.</li>
          <li>Slippage: quotes ask for 0.5% and anything over 1% is refused, as is a price 3% worse than the pool.</li>
          <li>Approvals: exactly the amount of one swap, never unlimited.</li>
          <li>Only the ride&apos;s own stock: what you held before is left alone, unless you press Sell all in Money.</li>
          <li>The rails work only while the page is open. If a sell fails or you close the tab, the stock stays in your ride account, which is yours: Money moves it home.</li>
          <li>A failed swap never hangs: nothing is sent, the screen says you are in cash and one line says why.</li>
        </ul>
        <p className="mt-2 text-sm text-lavender/70">
          This is a game on a real market. Trades can lose money, every swap has costs, and a past move says nothing about the next one. Nothing
          here is advice or a promise of returns.
        </p>
      </Section>

      <Section title="One lane change, end to end">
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

      <Section title="Race the market">
        <p className="card px-5 py-4 text-sm text-lavender/90">
          Every ride has a market car: a blue ghost that follows the stock&apos;s real price during your ride. It speeds up while the stock is
          above its price at your start and slows below it. Stay ahead of it. Nobody to dare? You always race the market, the board and your own
          best ride on each stock.
        </p>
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
