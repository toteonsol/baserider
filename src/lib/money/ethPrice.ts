"use client";
/**
 * ETH in dollars, for "about $1 of ETH" on Money. Read from Chainlink's
 * ETH / USD feed on Base (8 decimals). Null until read, or if the read fails:
 * Money then names the amount in ETH only.
 */
import { useEffect, useState } from "react";
import { parseEther } from "viem";
import { publicClient } from "@/lib/wallet/base";

const ETH_USD_FEED = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70" as const;
const ABI = [
  {
    type: "function",
    name: "latestRoundData",
    stateMutability: "view",
    inputs: [],
    outputs: [
      { name: "roundId", type: "uint80" },
      { name: "answer", type: "int256" },
      { name: "startedAt", type: "uint256" },
      { name: "updatedAt", type: "uint256" },
      { name: "answeredInRound", type: "uint80" },
    ],
  },
] as const;

export function useEthUsd(): number | null {
  const [px, setPx] = useState<number | null>(null);
  useEffect(() => {
    let off = false;
    publicClient
      .readContract({ address: ETH_USD_FEED, abi: ABI, functionName: "latestRoundData" })
      .then(([, answer, , updatedAt]) => {
        const p = Number(answer) / 1e8;
        // a stale or silly answer is no answer
        if (!off && p > 100 && p < 100_000 && Date.now() / 1000 - Number(updatedAt) < 86_400) setPx(p);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, []);
  return px;
}

/** About `usd` dollars of ETH, rounded to 6 decimals, as text for the amount box. */
export function ethForUsd(usd: number, ethUsd: number | null, fallback = "0.0004"): string {
  if (!ethUsd) return fallback;
  return (usd / ethUsd).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

export const weiOf = (text: string) => {
  try {
    return parseEther(text);
  } catch {
    return null;
  }
};
