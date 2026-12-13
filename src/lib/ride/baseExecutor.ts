/**
 * Base executor. "Open" buys a capped USDC amount of the stock; "close" sells
 * exactly what this ride bought back to USDC. Spot only: there is no short.
 *
 * Every swap is sent by the ride account (the Base Account's Sub Account)
 * with no popup, inside the ride's spend permission (swapFromRideAccount).
 * Stock the ride account held before the ride is never touched. A failure is
 * returned, never thrown, so the engine stays honest about what it holds and
 * says why.
 */
import { formatUnits, parseUnits, type Address } from "viem";
import type { ExecResult, Executor } from "./engine";
import { swapFromRideAccount } from "@/lib/base/swap";
import { balanceOf } from "@/lib/wallet/base";
import { MAX_BUY_USD, MIN_CLIP_USD, STOCKS, STOCK_DECIMALS, USDC_DECIMALS, type Stock } from "@/lib/base/config";
import type { RideGrant } from "./rideAccount";

export class BaseExecutor implements Executor {
  readonly kind = "base" as const;
  private held = BigInt(0);
  private cost = 0;
  /** USDC this ride has pulled from the Base Account so far (smallest units) */
  pulled = BigInt(0);
  /** USDC in the ride account from this ride's sells, in dollars: the next buy uses it first */
  private rideCash = 0;

  constructor(
    readonly grant: RideGrant,
    private stock: Stock,
    private onFunds?: (cashLeft: number) => void,
  ) {}

  /** What the budget still allows the ride to take from the Base Account, in dollars. */
  get budgetLeft(): number {
    const left = this.grant.budget - this.pulled;
    return Number(formatUnits(left > BigInt(0) ? left : BigInt(0), USDC_DECIMALS));
  }

  /** What the ride can still spend on buys: the budget left plus the cash its sells brought back. */
  cash(): number {
    return this.budgetLeft + this.rideCash;
  }

  async open(side: 1 | -1, usd: number): Promise<ExecResult> {
    try {
      if (side !== 1) return { ok: false, error: "Spot only: there is no short." };
      if (this.held > BigInt(0)) return { ok: false, error: "This ride already holds stock." };
      if (Date.now() >= this.grant.endsAt) return { ok: false, error: "The ride's spend permission has ended. Nothing was sent." };
      if (this.cash() < MIN_CLIP_USD) return { ok: false, error: `Ride budget used up: $${this.cash().toFixed(2)} left, under the $${MIN_CLIP_USD} floor.` };
      const amount = parseUnits(Math.min(usd, MAX_BUY_USD).toFixed(2), USDC_DECIMALS);
      const r = await swapFromRideAccount("buy", this.stock, amount, this.grant);
      const pulled = r.pulled ?? BigInt(0);
      this.pulled += pulled;
      this.rideCash = Math.max(0, this.rideCash + Number(formatUnits(pulled, USDC_DECIMALS)) - r.usd);
      this.held = r.stockUnits;
      this.cost = r.usd;
      this.onFunds?.(this.cash());
      return { ok: true, px: r.px, size: Number(formatUnits(r.stockUnits, STOCK_DECIMALS)), usd: r.usd, fee: r.gasUsd, txid: r.hash };
    } catch (e) {
      return { ok: false, error: `Buy did not go through: ${short(e)}` };
    }
  }

  async close(mid: number): Promise<ExecResult> {
    const once = async (): Promise<ExecResult> => {
      const have = await balanceOf(STOCKS[this.stock] as Address, this.grant.sub);
      const amount = have < this.held ? have : this.held;
      if (amount === BigInt(0)) {
        // nothing left for this ride to sell
        this.held = BigInt(0);
        return { ok: true, px: mid, size: 0, fee: 0, netPnl: 0 };
      }
      const r = await swapFromRideAccount("sell", this.stock, amount, this.grant);
      const netPnl = r.usd - this.cost;
      this.held = BigInt(0);
      this.cost = 0;
      this.rideCash += r.usd;
      this.onFunds?.(this.cash());
      return { ok: true, px: r.px, size: Number(formatUnits(r.stockUnits, STOCK_DECIMALS)), usd: r.usd, fee: r.gasUsd, netPnl, txid: r.hash };
    };
    try {
      return await once();
    } catch {
      // one fresh quote and one more try: a price can move between quote and send
      try {
        return await once();
      } catch (e) {
        return { ok: false, error: `Sell did not go through: ${short(e)}` };
      }
    }
  }
}

function short(e: unknown): string {
  const m = (e as { shortMessage?: string })?.shortMessage || (e instanceof Error ? e.message : String(e));
  // long enough to keep the decoded on-chain reason and the tx hash (why.ts reads both back)
  return m.split("\n")[0].slice(0, 400);
}
