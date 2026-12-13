"use client";
/**
 * useModeFlow · from a Modes card to the road and back, for the experimental
 * modes. The same gates as every live ride:
 *
 *   open(mode)   the mode's setup sheet (Convoy opens its preview instead)
 *   approve()    one Base Account approval: the ride budget as a spend
 *                permission that ends with the ride window (openRide). Then
 *                the ride starts with no popups, through the LiveDriver.
 *   qa()         localhost ?qa=1 only: the same ride on the PaperDriver
 *   after()      the ride's end: everything the ride account holds goes
 *                home and the permission is revoked (closeRide). A kept
 *                road is an NFT, not a token, so it stays with the ride
 *                account, earning while the price is on it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { DEFAULT_BUDGET_USD, MAX_BUDGET_USD, MIN_BUDGET_USD, USDC_DECIMALS, isStock, type Stock } from "@/lib/base/config";
import { closeRide, errLine, openRide, type OpenStep, type RideGrant } from "@/lib/ride/rideAccount";
import { useWallet, publicClient } from "@/lib/wallet/base";
import { qaAllowed } from "@/lib/cup/useQaRide";
import { usePools } from "@/lib/usePools";
import { useEthUsd } from "@/lib/money/ethPrice";
import { COSTS } from "./config";
import { LiveDriver, PaperDriver } from "./drivers";
import { widthPresets } from "./range";
import { useModeRide, type ModeSettings } from "./useModeRide";
import type { ModeId } from "./config";

export const MODE_DEFAULTS: Omit<ModeSettings, "mode" | "stock"> = {
  budgetUsd: DEFAULT_BUDGET_USD,
  durationSec: 300,
  width: 0.01,
  autopilot: true,
  offRoad: "exit",
  offRoadSec: 30,
  minIntervalSec: 60,
  maxLossUsd: 2,
  gateUsd: 2,
};

export function useModeFlow(region: { blocked: boolean; checked: boolean }) {
  const wallet = useWallet();
  const pools = usePools();
  const ethUsd = useEthUsd() ?? COSTS.ethUsd;
  const ride = useModeRide();
  const [sheet, setSheet] = useState<ModeId | null>(null);
  const [settings, setSettings] = useState<ModeSettings>({ ...MODE_DEFAULTS, mode: "range", stock: "TSLAc" });
  const [step, setStep] = useState<OpenStep | null>(null);
  const [error, setError] = useState("");
  const [riding, setRiding] = useState(false);
  const [qa, setQa] = useState(false);
  const [isQa, setIsQa] = useState(false);
  const grant = useRef<RideGrant | null>(null);
  const closed = useRef(false);
  const [closing, setClosing] = useState<string | null>(null);
  useEffect(() => setQa(qaAllowed()), []);

  const pool = pools[settings.stock];
  const presets = widthPresets(pool?.move1h ?? 0, pool?.move24 ?? 0);

  const open = useCallback((mode: ModeId, stock?: Stock) => {
    setError("");
    setSheet(mode);
    if (mode !== "convoy") setSettings((s) => ({ ...s, mode, ...(stock && isStock(stock) ? { stock } : {}), budgetUsd: mode === "range" ? Math.max(5, s.budgetUsd) : s.budgetUsd }));
  }, []);

  const update = useCallback((p: Partial<ModeSettings>) => {
    setSettings((s) => {
      const n = { ...s, ...p };
      n.budgetUsd = Math.min(MAX_BUDGET_USD, Math.max(MIN_BUDGET_USD, Math.round(n.budgetUsd)));
      n.maxLossUsd = Math.min(n.budgetUsd, Math.max(0.5, n.maxLossUsd));
      n.gateUsd = Math.min(n.budgetUsd, Math.max(1, Math.round(n.gateUsd)));
      return n;
    });
  }, []);

  const gasNow = async () => {
    const fees = await publicClient.estimateFeesPerGas().catch(() => null);
    return fees?.maxFeePerGas ? Number(fees.maxFeePerGas) / 1e9 : undefined;
  };

  const canLive = wallet.kind === "base" && !!wallet.owner && !!wallet.sub && !region.blocked && region.checked;
  const why = !region.checked
    ? "Checking your region."
    : region.blocked
      ? "Live riding isn't available in your region."
      : wallet.kind !== "base" || !wallet.owner
        ? "Sign in with Base to ride live."
        : !wallet.sub
          ? "Your ride account is not set up yet. Sign in with Base again."
          : null;

  /** Approve and ride: the one Base Account approval, then the road. */
  const approve = useCallback(async () => {
    if (!canLive || !wallet.owner || !wallet.sub) return setError(why ?? "Sign in with Base first.");
    setError("");
    try {
      const g = await openRide({ owner: wallet.owner, sub: wallet.sub, budgetUsd: settings.budgetUsd, durationSec: settings.durationSec, onStep: setStep });
      setStep(null);
      grant.current = g;
      closed.current = false;
      const budget = Number(formatUnits(g.budget, USDC_DECIMALS));
      const s = { ...settings, budgetUsd: Math.min(settings.budgetUsd, budget), maxLossUsd: Math.min(settings.maxLossUsd, budget) };
      const d = new LiveDriver(g, s.stock);
      const gwei = await gasNow();
      if (gwei) d.setPrices(gwei, ethUsd);
      setSheet(null);
      setIsQa(false);
      setRiding(true);
      void ride.start(s, d, { gwei, ethUsd });
    } catch (e) {
      setStep(null);
      const msg = errLine(e);
      setError((e as { code?: number })?.code === 4001 || /reject|denied|declin|closed/i.test(msg) ? "You closed the Coinbase window before approving. Nothing moved." : `The ride did not start: ${msg}`);
      void wallet.refresh();
    }
  }, [canLive, wallet, settings, why, ride, ethUsd]);

  /** The localhost paper ride (?qa=1). ?qadrift=up|down walks the price; ?qafail=1 refuses every move; ?qacheap=1 makes moves free (to watch a recenter). */
  const startQa = useCallback(() => {
    if (!qa) return;
    const q = new URLSearchParams(location.search);
    const drift = q.get("qadrift") === "up" ? 1 : q.get("qadrift") === "down" ? -1 : 0;
    const d = new PaperDriver(settings.stock, settings.budgetUsd, q.get("qafail") ? "Quote refused: 3.4% worse than the pool price. Nothing was sent." : null, q.get("qacheap") === "1");
    grant.current = null;
    closed.current = true;
    setSheet(null);
    setIsQa(true);
    setRiding(true);
    void ride.start(settings, d, { drift, freeMoves: q.get("qacheap") === "1" });
  }, [qa, settings, ride]);

  // the ride is over: send everything home and revoke the permission (a kept road stays with the ride account)
  useEffect(() => {
    if (ride.state?.status !== "done" || closed.current || !grant.current) return;
    closed.current = true;
    const g = grant.current;
    setClosing("Sending everything home to your Base Account, no popup.");
    void closeRide(g)
      .then((c) =>
        setClosing(
          c.status === "failed"
            ? `Send home did not go through: ${c.error}. Money has a Move it home button.`
            : `${c.tx ? "Everything is home in your Base Account." : "Nothing left to send home."} ${c.revoked ? "The ride's permission is revoked." : "The ride's permission ends by itself shortly."}`,
        ),
      )
      .catch((e) => setClosing(`Send home did not go through: ${errLine(e)}. Money has a Move it home button.`))
      .finally(() => void wallet.refresh());
  }, [ride.state?.status, wallet]);

  const exit = useCallback(() => {
    setRiding(false);
    setClosing(null);
    ride.reset();
  }, [ride]);

  return { sheet, setSheet, open, settings, update, presets, approve, startQa, qa, isQa, canLive, why, step, error, riding, ride, exit, closing, grant };
}

export type ModeFlow = ReturnType<typeof useModeFlow>;
