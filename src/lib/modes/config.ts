/**
 * EXPERIMENTAL MODES · the on-chain facts they stand on, read on Base mainnet
 * on Dec 13 2026 (pool, factory and gauge reads, Sourcify-verified sources,
 * and feeGrowthGlobal / rewardGrowthGlobal 1 and 7 days apart).
 *
 * Each stock's deepest USDC pool is an Aerodrome Slipstream (concentrated
 * liquidity) pool from the CLFactory 0x9CB2...7a76, with USDC as token0 and
 * the stock as token1, tick spacing 10, a dynamic swap fee set by the
 * DynamicSwapFeeHook 0xC0ed...e434, and a gauge that pays AERO to staked
 * positions only. Positions are NFTs of the Slipstream
 * NonfungiblePositionManager 0x4857...C60b.
 *
 * A position that is NOT staked in the gauge earns the pool's swap fees, less
 * the pool's unstaked fee (5% today). A staked position earns AERO instead,
 * and the gauge takes back every AERO of a position unstaked within 1,500
 * blocks (about 50 minutes) of staking: a ride is shorter than that, so Range
 * Rider never stakes.
 */
import type { Address } from "viem";
import type { Stock } from "@/lib/base/config";

export const SLIPSTREAM_FACTORY = "0x9CB220581b91b0C83223012FE69688b92aD07a76" as const;
export const SLIPSTREAM_NFPM = "0x4857DB576eE0e45F10525eC59527BfD10beeC60b" as const;
export const SWAP_FEE_HOOK = "0xC0ed888AfE87ed1AcF01D9f19bB850159e3ce434" as const;
export const TICK_SPACING = 10;

export interface PoolInfo {
  pool: Address;
  gauge: Address;
  /** swap fees paid to unstaked liquidity, USD per unit of liquidity per day, 7-day average read on Dec 13 2026 (feeGrowthGlobal) */
  feePerLDay: number;
}

export const POOLS: Record<Stock, PoolInfo> = {
  TSLAc: { pool: "0x7A33000372f3F028f074182CCb9d16cBEEfBF920", gauge: "0x9d32ce3252b817BA708E959562c1a43ffE70C893", feePerLDay: 2.129e-12 },
  GOOGLc: { pool: "0x16c70F04C3080a127486Cdf5a4C33c066bBF47C3", gauge: "0x89D6eEF2f1403a4Bc045dC9F994e30F518ECbfe4", feePerLDay: 1.44e-12 },
  MSTRc: { pool: "0x66DCd42E6314B287110922AE36cB2a8bdEECc153", gauge: "0xa958059616fAE8Cc0778662b3F033AFa582d7576", feePerLDay: 7.56e-12 },
  NFLXc: { pool: "0x67Ba8dBeDC6D7f93f0F5967Aa2420715f1edC756", gauge: "0x4B04159458e5dB5F5ff18FC05c9d16da583dA2F5", feePerLDay: 4.265e-13 },
};

export type ModeId = "range" | "convoy" | "miles" | "gates";

export const EXPERIMENTAL_LINE = "Experimental. We are evolving this; use small amounts.";

/** Cost model for a ride account batch, used before sending to decide whether a move is worth it. Measured Dec 13 2026. */
export const COSTS = {
  /** gas a LI.FI swap call carries (LI.FI's own limit for these routes was ~870k) */
  swapGas: 900_000,
  /** a Slipstream mint plus its two exact approvals */
  mintGas: 450_000,
  /** decrease + collect + burn */
  closeGas: 350_000,
  /** what a Base Account user operation adds on top of its calls */
  opGas: 120_000,
  /** LI.FI's fixed fee on every swap */
  lifiFee: 0.0025,
  /** fallback when no gas price or ETH price can be read */
  gasPriceGwei: 0.01,
  ethUsd: 1500,
};

/** Dollars of network fee for `gas` at `gwei` and an ETH price. */
export const gasUsd = (gas: number, gwei: number, ethUsd: number) => (gas * gwei * 1e-9) * ethUsd;
