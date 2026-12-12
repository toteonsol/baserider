import type { Metadata } from "next";
import { Roadmap } from "@/components/Roadmap";
import { addressUrl, LIFI_DIAMOND, MAX_BUY_USD, STOCKS, USDC } from "@/lib/base/config";

export const metadata: Metadata = {
  title: "How it works · BASE RIDER",
  description: "A driving game on live tokenized stock prices. Practice free; live, the lanes are small spot swaps on Base.",
};

const FLOW = [
  { k: "Wallet", v: "Connect your own browser wallet on Base, holding a little USDC and ETH." },
  { k: "Lane change", v: "Right buys a capped amount of the stock. Centre and left sell it back. There is no short." },
  { k: "Quote", v: "The app asks LI.FI for a route and refuses it if the router, tokens, amount or slippage are off." },
  { k: "Sign", v: "Your wallet approves the exact amount, then confirms the swap." },
  { k: "Receipt", v: "Each swap links to its transaction on BaseScan." },
];

const NOTES = [
  ["Live scenery", "Price, liquidity, volume and buy and sell counts come from DexScreener's public data for each stock's deepest USDC pool."],
  ["Spot, not perps", "You own the token you buy. There is no leverage and no short."],
  ["Token, not share", "One token is not always one share, and the issuer's terms and on-chain restrictions apply."],
  ["Your keys", "The app never holds a key or your funds."],
];

export default function About() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-[calc(24px+var(--safe-top))]">
      <a href="/" className="label hover:text-lavender">
        ← Back to Base Rider
      </a>
      <h1 className="font-display mt-4 text-4xl font-bold leading-tight sm:text-5xl">
        Race real stocks
        <br />
        <span className="br-grad">on Base.</span>
      </h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-lavender/90">
        Base Rider is a driving game on live tokenized stocks: TSLA, GOOGL, MSTR and NFLX, as TSLAc, GOOGLc, MSTRc and NFLXc on Base.
        The stock&apos;s live pool draws the road. Riding needs no wallet. Dare a friend to beat your score on the same stock, right now.
        When you are ready, go live with your own wallet: the right lane buys the stock with USDC, and centre or left sells it back.
      </p>

      <Section title="One lane change, end to end">
        <ol className="grid gap-2 sm:grid-cols-5">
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
      </Section>

      <Section title="Three worlds, one engine">
        <div className="grid gap-2 sm:grid-cols-3">
          <Card k="Ride" v="The 3D night drive. Red trucks are sellers pushing; green cars gather where buyers push." />
          <Card k="Surfer" v="Carve the live price swell. The lip buys, the line and trough hold cash." />
          <Card k="Pulse" v="The rhythm tunnel. Its tempo follows the pool's live flow." />
        </div>
        <p className="mt-2 text-sm text-lavender/80">Passenger mode steers from the pool's price and flow. Live, you still confirm every swap.</p>
      </Section>

      <Section title="Rails on every ride">
        <ul className="card space-y-1.5 px-5 py-4 text-sm text-lavender/90">
          <li>· Size cap: no buy can spend more than ${MAX_BUY_USD}.</li>
          <li>· Slippage: quotes ask for 0.5% and anything over 1% is refused, as is a price 3% worse than the pool.</li>
          <li>· Approvals: exactly the amount of one swap, never unlimited.</li>
          <li>· Stop, take profit, max loss and timer: they ask your wallet to sell. They work only while the page is open.</li>
          <li>· Only the ride's own stock: what you held before is left alone, unless you press Sell all in Money.</li>
          <li>· If you decline a sell or close the tab, the stock stays in your wallet.</li>
        </ul>
        <p className="mt-2 text-sm text-lavender/70">
          This is a game on a real market. Trades can lose money, every swap has costs, and nothing here is advice or a promise of returns.
        </p>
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
        Base Rider is an independent project, not affiliated with or endorsed by Base or Coinbase. Live trading is not available to users
        in the United States. Tokenized stocks are limited to eligible jurisdictions; checking that you are eligible is on you.
      </p>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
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
