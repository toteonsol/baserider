/**
 * Base executor. "Open" buys a capped USDC amount of the stock; "close" sells
 * exactly what this ride bought back to USDC. Spot only: there is no short.
 * Stock you held before the ride is never touched.
 */
import { formatUnits, parseUnits, type Address } from "viem";
import type { ExecResult, Executor } from "./engine";
import { swap } from "@/lib/base/swap";
import { balanceOf } from "@/lib/wallet/base";
import { MAX_BUY_USD, STOCKS, STOCK_DECIMALS, USDC, USDC_DECIMALS, type Stock } from "@/lib/base/config";

export class BaseExecutor implements Executor {
  readonly kind = "base" as const;
  private held = BigInt(0);
  private cost = 0;

  constructor(
    private owner: Address,
    private stock: Stock,
  ) {}

  async open(side: 1 | -1, usd: number): Promise<ExecResult> {
    try {
      if (side !== 1) return { ok: false, error: "Spot only: there is no short." };
      if (this.held > BigInt(0)) return { ok: false, error: "This ride already holds stock." };
      const amount = parseUnits(Math.min(usd, MAX_BUY_USD).toFixed(2), USDC_DECIMALS);
      if ((await balanceOf(USDC, this.owner)) < amount) return { ok: false, error: "Not enough USDC on Base for this buy." };
      const r = await swap("buy", this.stock, amount, this.owner);
      this.held = r.stockUnits;
      this.cost = r.usd;
      return { ok: true, px: r.px, size: Number(formatUnits(r.stockUnits, STOCK_DECIMALS)), fee: r.gasUsd, txid: r.hash };
    } catch (e) {
      return { ok: false, error: short(e) };
    }
  }

  async close(mid: number): Promise<ExecResult> {
    try {
      const have = await balanceOf(STOCKS[this.stock] as Address, this.owner);
      const amount = have < this.held ? have : this.held;
      if (amount === BigInt(0)) {
        // sold outside the game: nothing left for this ride to sell
        this.held = BigInt(0);
        return { ok: true, px: mid, size: 0, fee: 0, netPnl: 0 };
      }
      const r = await swap("sell", this.stock, amount, this.owner);
      const netPnl = r.usd - this.cost;
      this.held = BigInt(0);
      this.cost = 0;
      return { ok: true, px: r.px, size: Number(formatUnits(r.stockUnits, STOCK_DECIMALS)), fee: r.gasUsd, netPnl, txid: r.hash };
    } catch (e) {
      return { ok: false, error: short(e) };
    }
  }
}

function short(e: unknown): string {
  const m = (e as { shortMessage?: string })?.shortMessage || (e instanceof Error ? e.message : String(e));
  return /rejected|denied/i.test(m) ? "You declined it in your wallet." : m.split("\n")[0].slice(0, 220);
}
