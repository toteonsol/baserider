/**
 * LiveFeed: the pool's live data to the game's price and flow signal.
 *
 * Same contract the RIDE / SURFER / PULSE worlds use (mid, flow in [-1, 1],
 * connected, onTape, onTrade), fed by DexScreener pool reads. Flow is the pool's
 * five-minute buy and sell counts, leaned by the five-minute price change.
 *
 * The worlds construct `new LiveFeed(...)`; the stock the rider picked
 * (setRideAsset) decides which pool every world rides.
 */
import { fetchPools, poolFlow, type Pool } from "@/lib/base/market";
import { DEFAULT_STOCK, isStock } from "@/lib/base/config";

export interface FeedTape {
  msg: string;
  cls: "sell" | "buy" | "";
}

export interface MarketFeed {
  connected: boolean;
  mid: number;
  flow: number;
  /** kept for the worlds' contract; spot pools have no funding, so always 0 */
  funding: number;
}

let rideAsset: string | null = null;
export const setRideAsset = (a: string) => {
  rideAsset = a;
};
export const getRideAsset = () => rideAsset ?? DEFAULT_STOCK;
/** the ridden stock's latest pool read (price, 5 min and 24h move, 5 min buys and sells) */
let ridePool: Pool | null = null;
export const getRidePool = () => ridePool;
/** "TSLAc" reads as "TSLA" in every in-ride line */
export const rideTicker = () => getRideAsset().replace(/c$/, "");

export class LiveFeed implements MarketFeed {
  coin: string;
  mid = 0;
  flow = 0;
  funding = 0;
  connected = false;
  onTrade?: (signedSize: number, scale: number) => void;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastCounts = "";
  private onTape?: (e: FeedTape) => void;

  constructor(_coin?: string, onTape?: (e: FeedTape) => void) {
    this.coin = getRideAsset();
    this.onTape = onTape;
  }

  async start() {
    if (this.timer) return;
    const read = async () => {
      const all = await fetchPools();
      const p = isStock(this.coin) ? all[this.coin] : undefined;
      this.connected = !!p;
      if (!p) return;
      ridePool = p;
      this.mid = p.mid;
      this.flow = Math.max(-1, Math.min(1, poolFlow(p) * 0.8 + Math.tanh(p.move5m / 0.5) * 0.5));
      const counts = `${p.buys5m}/${p.sells5m}`;
      if (counts !== this.lastCounts && Math.abs(this.flow) > 0.4) {
        const t = this.coin.replace(/c$/, "");
        this.onTape?.(
          this.flow < 0
            ? { msg: `${t} sellers lead the pool: ${p.sells5m} sells vs ${p.buys5m} buys in 5 min`, cls: "sell" }
            : { msg: `${t} buyers lead the pool: ${p.buys5m} buys vs ${p.sells5m} sells in 5 min`, cls: "buy" },
        );
      }
      this.lastCounts = counts;
    };
    this.timer = setInterval(read, 3000);
    await read();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.connected = false;
  }
}
