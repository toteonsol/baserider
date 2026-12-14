"use client";
/**
 * MODE DRIVERS · what a mode can do with money, live or on paper.
 *
 *   LiveDriver   the ride account on Base: Range Rider through lpChain
 *                (openRoad, closeRoad, pendingFees), Miles and Gates through
 *                swapFromRideAccount, inside the ride's spend permission.
 *   PaperDriver  the localhost QA ride: the same calls filled at the pool's
 *                own price, fees accrued at the pool's measured fee rate
 *                while on the road, costs booked from the same cost model.
 *                No wallet, no transaction, nothing sent anywhere.
 *
 * A failure is thrown with a plain sentence; the mode says it on the road and
 * keeps riding.
 */
import { formatUnits, parseUnits, type Address } from "viem";
import { STOCKS, STOCK_DECIMALS, USDC_DECIMALS, type Stock } from "@/lib/base/config";
import { swapFromRideAccount } from "@/lib/base/swap";
import { balanceOf } from "@/lib/wallet/base";
import type { RideGrant } from "@/lib/ride/rideAccount";
import { COSTS, POOLS, gasUsd } from "./config";
import { closeRoad, openRoad, pendingFees } from "./lpChain";
import { amountsFor, feesPerHour, liquidityFor, stockShare, type Range } from "./range";

export interface RoadOpen {
  tokenId: bigint | null;
  L: number;
  in0: number;
  in1: number;
  /** costs paid to open: network fees and the swap's router fee, dollars */
  cost: number;
  tx: string | null;
  /** USDC this open took from the budget (pulled), dollars */
  pulledUsd: number;
}

export interface RoadClosed {
  got0: number;
  got1: number;
  fees: number;
  cost: number;
  tx: string | null;
}

export interface Fill {
  px: number;
  stock: number;
  usd: number;
  cost: number;
  tx: string | null;
}

export interface ModeDriver {
  readonly kind: "live" | "paper";
  openRoad(range: Range, budgetUsd: number, px: number, useHeld: boolean): Promise<RoadOpen>;
  closeRoad(px: number): Promise<RoadClosed>;
  /** uncollected fees of the open road, dollars */
  roadFees(px: number): Promise<number>;
  buy(usd: number, px: number): Promise<Fill>;
  /** sell `stock` whole tokens, or everything the ride holds when null */
  sell(stock: number | null, px: number): Promise<Fill>;
  /** stock the ride account holds, whole tokens */
  held(): Promise<number>;
}

const ETH_USD = COSTS.ethUsd;

export class LiveDriver implements ModeDriver {
  readonly kind = "live" as const;
  private tokenId: bigint | null = null;
  constructor(
    readonly grant: RideGrant,
    readonly stock: Stock,
    private gwei = COSTS.gasPriceGwei,
    private ethUsd = ETH_USD,
  ) {}

  setPrices(gwei: number, ethUsd: number) {
    this.gwei = gwei;
    this.ethUsd = ethUsd;
  }

  async openRoad(range: Range, budgetUsd: number, _px: number, useHeld: boolean): Promise<RoadOpen> {
    const budget = parseUnits(budgetUsd.toFixed(2), USDC_DECIMALS);
    const r = await openRoad({ stock: this.stock, range, budget, grant: useHeld ? null : this.grant, sub: this.grant.sub });
    this.tokenId = r.tokenId;
    const net = gasUsd(COSTS.mintGas + COSTS.opGas, this.gwei, this.ethUsd) + r.gasUsd + r.swapUsd * COSTS.lifiFee;
    return { tokenId: r.tokenId, L: Number(r.liquidity), in0: r.in0, in1: r.in1, cost: net, tx: r.hash, pulledUsd: Number(formatUnits(r.pulled, USDC_DECIMALS)) };
  }

  async closeRoad(px: number): Promise<RoadClosed> {
    if (this.tokenId == null) throw new Error("No road is open.");
    const r = await closeRoad({ sub: this.grant.sub, tokenId: this.tokenId, stock: this.stock });
    this.tokenId = null;
    return { got0: r.got0, got1: r.got1, fees: r.fee0 + r.fee1 * px, cost: gasUsd(COSTS.closeGas + COSTS.opGas, this.gwei, this.ethUsd), tx: r.hash };
  }

  async roadFees(px: number): Promise<number> {
    if (this.tokenId == null) return 0;
    const f = await pendingFees(this.grant.sub, this.tokenId);
    return f.usdc + f.stock * px;
  }

  /** a road kept from this ride stays with the ride account (You and Money list it) */
  keptTokenId() {
    return this.tokenId;
  }

  async buy(usd: number): Promise<Fill> {
    const r = await swapFromRideAccount("buy", this.stock, parseUnits(usd.toFixed(2), USDC_DECIMALS), this.grant);
    return { px: r.px, stock: Number(formatUnits(r.stockUnits, STOCK_DECIMALS)), usd: r.usd, cost: r.gasUsd + r.usd * COSTS.lifiFee, tx: r.hash };
  }

  async sell(stock: number | null): Promise<Fill> {
    const have = await balanceOf(STOCKS[this.stock] as Address, this.grant.sub);
    const want = stock == null ? have : parseUnits(stock.toFixed(STOCK_DECIMALS), STOCK_DECIMALS);
    const amount = want < have ? want : have;
    if (amount === BigInt(0)) throw new Error("Nothing to sell: the ride holds no stock.");
    const r = await swapFromRideAccount("sell", this.stock, amount, this.grant);
    return { px: r.px, stock: Number(formatUnits(r.stockUnits, STOCK_DECIMALS)), usd: r.usd, cost: r.gasUsd + r.usd * COSTS.lifiFee, tx: r.hash };
  }

  async held(): Promise<number> {
    return Number(formatUnits(await balanceOf(STOCKS[this.stock] as Address, this.grant.sub), STOCK_DECIMALS));
  }
}

/** The QA paper driver. `fail` makes every money move fail with that sentence, to check how a refusal reads. */
export class PaperDriver implements ModeDriver {
  readonly kind = "paper" as const;
  /** USDC in the paper ride account */
  private usdc = 0;
  /** budget not yet pulled from the Base Account */
  private budget: number;
  private stockHeld = 0;
  private road: { range: Range; L: number; fees: number; at: number } | null = null;
  constructor(
    readonly stock: Stock,
    budgetUsd: number,
    private fail: string | null = null,
    private cheap = false,
    private gwei = 0.006,
    private ethUsd = 1470,
  ) {
    this.budget = budgetUsd;
  }
  /** pull what a move needs from the budget into the ride account, as the live spend permission does */
  private pull(usd: number) {
    const need = Math.max(0, usd - this.usdc);
    const take = Math.min(need, this.budget);
    this.budget -= take;
    this.usdc += take;
  }
  private wait = () => new Promise((r) => setTimeout(r, 1200));
  private tx = () => `0x${Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("")}`;
  private cost(gas: number, swapUsd: number) {
    return this.cheap ? 0 : gasUsd(gas, this.gwei, this.ethUsd) + swapUsd * COSTS.lifiFee;
  }

  /** accrue fees while the price is on the road, at the pool's measured fee rate */
  private accrue(px: number) {
    const r = this.road;
    if (!r) return;
    const now = Date.now();
    const on = px > r.range.lo && px < r.range.hi;
    if (on) r.fees += (feesPerHour(r.L, POOLS[this.stock].feePerLDay) * (now - r.at)) / 3_600_000;
    r.at = now;
  }

  async openRoad(range: Range, budgetUsd: number, px: number, useHeld: boolean): Promise<RoadOpen> {
    await this.wait();
    if (this.fail) throw new Error(this.fail);
    if (!useHeld) this.pull(budgetUsd);
    const usdc = useHeld ? this.usdc : Math.min(this.usdc, budgetUsd);
    const total = usdc + this.stockHeld * px;
    const share = stockShare(range, px);
    const swapUsd = Math.abs(total * share - this.stockHeld * px);
    const a0 = total * (1 - share) * 10 ** 6;
    const a1 = ((total * share) / px) * 10 ** 8;
    const L = liquidityFor(a0, a1, range, px);
    const used = amountsFor(L, range, px);
    const in0 = used.a0 / 1e6;
    const in1 = used.a1 / 1e8;
    const cost = this.cost(COSTS.mintGas + COSTS.opGas + (swapUsd > 0.1 ? COSTS.swapGas : 0), swapUsd > 0.1 ? swapUsd : 0);
    this.usdc = Math.max(0, this.usdc - (total - this.stockHeld * px) + (total - in0 - in1 * px) - cost);
    this.stockHeld = 0;
    this.road = { range, L, fees: 0, at: Date.now() };
    return { tokenId: null, L, in0, in1, cost, tx: this.tx(), pulledUsd: useHeld ? 0 : usdc };
  }

  async closeRoad(px: number): Promise<RoadClosed> {
    await this.wait();
    const r = this.road;
    if (!r) throw new Error("No road is open.");
    this.accrue(px);
    const got = amountsFor(r.L, r.range, px);
    const got0 = got.a0 / 1e6 + r.fees;
    const got1 = got.a1 / 1e8;
    const cost = this.cost(COSTS.closeGas + COSTS.opGas, 0);
    this.usdc += got0 - cost;
    this.stockHeld += got1;
    this.road = null;
    return { got0, got1, fees: r.fees, cost, tx: this.tx() };
  }

  async roadFees(px: number): Promise<number> {
    this.accrue(px);
    return this.road?.fees ?? 0;
  }

  async buy(usd: number, px: number): Promise<Fill> {
    await this.wait();
    if (this.fail) throw new Error(this.fail);
    this.pull(usd);
    const spend = Math.min(usd, this.usdc);
    if (spend < 0.5) throw new Error(`Ride budget used up: $${(this.usdc + this.budget).toFixed(2)} left.`);
    const cost = this.cost(COSTS.swapGas + COSTS.opGas, spend);
    const stock = (spend - spend * COSTS.lifiFee) / px;
    this.usdc -= spend;
    this.stockHeld += stock;
    return { px, stock, usd: spend, cost, tx: this.tx() };
  }

  async sell(stock: number | null, px: number): Promise<Fill> {
    await this.wait();
    if (this.fail) throw new Error(this.fail);
    const q = Math.min(stock ?? this.stockHeld, this.stockHeld);
    if (q <= 0) throw new Error("Nothing to sell: the ride holds no stock.");
    const gross = q * px;
    const usd = gross - gross * COSTS.lifiFee;
    this.stockHeld -= q;
    this.usdc += usd;
    return { px, stock: q, usd, cost: this.cost(COSTS.swapGas + COSTS.opGas, gross), tx: this.tx() };
  }

  async held(): Promise<number> {
    return this.stockHeld;
  }
}
