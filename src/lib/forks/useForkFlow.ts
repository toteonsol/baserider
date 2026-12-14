"use client";
/**
 * useForkFlow · from "Ride a stock" to the road and back. The same gates as
 * every live ride:
 *
 *   open(stock)  the fork ride setup sheet
 *   approve()    one Base Account approval: the ride budget as a spend
 *                permission that ends with the ride window (openRide). Then
 *                the ride starts with no popups, through the LiveDriver.
 *   startQa()    localhost ?qa=1 only: the same ride on the PaperDriver.
 *                ?qaforks=1 walks the price through waves so every fork
 *                type shows; ?qadrift=up|down walks it one way; ?qafail=1
 *                refuses every move; ?qacheap=1 makes moves free.
 *   after the ride: everything the ride account holds goes home and the
 *                permission is revoked (closeRide). A kept fee lane is an
 *                NFT, so it stays with the ride account, earning while the
 *                price is in range.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { DEFAULT_BUDGET_USD, MAX_BUDGET_USD, MIN_BUDGET_USD, USDC_DECIMALS, isStock, type Stock } from "@/lib/base/config";
import { closeRide, errLine, openRide, type OpenStep, type RideGrant } from "@/lib/ride/rideAccount";
import { useWallet, publicClient } from "@/lib/wallet/base";
import { qaAllowed } from "@/lib/cup/useQaRide";
import { usePools } from "@/lib/usePools";
import { useEthUsd } from "@/lib/money/ethPrice";
import { useMinBuy } from "@/lib/ride/useMinBuy";
import { COSTS } from "@/lib/modes/config";
import { LiveDriver, PaperDriver } from "@/lib/modes/drivers";
import { widthPresets } from "@/lib/modes/range";
import { gateError } from "@/lib/modes/drive";
import { useForkRide, type ForkSettings } from "./useForkRide";

export const FORK_DEFAULTS: Omit<ForkSettings, "stock"> = {
  budgetUsd: DEFAULT_BUDGET_USD,
  buyUsd: 2,
  dipUsd: 1,
  laneUsd: 5,
  width: 0.005,
  gate: null,
  durationSec: 180,
  autopilot: false,
  minIntervalSec: 60,
};

export function useForkFlow(region: { blocked: boolean; checked: boolean }) {
  const wallet = useWallet();
  const pools = usePools();
  const ethUsd = useEthUsd() ?? COSTS.ethUsd;
  const ride = useForkRide();
  const [sheet, setSheet] = useState(false);
  const [convoy, setConvoy] = useState(false);
  const [settings, setSettings] = useState<ForkSettings>({ ...FORK_DEFAULTS, stock: "TSLAc" });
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
  const minBuy = useMinBuy(settings.stock, wallet.sub, sheet && !region.blocked && region.checked);

  const open = useCallback((stock?: string) => {
    setError("");
    setSheet(true);
    if (stock && isStock(stock)) setSettings((s) => ({ ...s, stock: stock as Stock, gate: null }));
  }, []);

  const update = useCallback((p: Partial<ForkSettings>) => {
    setSettings((s) => {
      const n = { ...s, ...p };
      if (p.stock && p.stock !== s.stock) n.gate = null;
      n.budgetUsd = Math.min(MAX_BUDGET_USD, Math.max(MIN_BUDGET_USD, Math.round(n.budgetUsd)));
      n.buyUsd = Math.min(n.budgetUsd, Math.max(1, Math.round(n.buyUsd)));
      n.dipUsd = Math.min(n.budgetUsd, Math.max(1, Math.round(n.dipUsd)));
      n.laneUsd = n.laneUsd > 0 ? Math.min(n.budgetUsd, Math.max(2, Math.round(n.laneUsd))) : 0;
      if (n.gate) n.gate = { ...n.gate, usd: Math.min(n.budgetUsd, Math.max(1, Math.round(n.gate.usd))) };
      return n;
    });
  }, []);

  /** A gate set in advance, checked against the price now. Returns the problem in words, or null. */
  const setGate = useCallback(
    (g: ForkSettings["gate"]) => {
      if (!g) return void update({ gate: null });
      const mid = pools[settings.stock]?.mid ?? 0;
      const err = gateError(g.side, g.px, mid);
      if (err) return err;
      update({ gate: g });
      return null;
    },
    [pools, settings.stock, update],
  );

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
      const s: ForkSettings = {
        ...settings,
        budgetUsd: Math.min(settings.budgetUsd, budget),
        buyUsd: Math.min(settings.buyUsd, budget),
        dipUsd: Math.min(settings.dipUsd, budget),
        laneUsd: Math.min(settings.laneUsd, budget),
      };
      const d = new LiveDriver(g, s.stock);
      const gwei = await gasNow();
      if (gwei) d.setPrices(gwei, ethUsd);
      setSheet(false);
      setIsQa(false);
      setRiding(true);
      void ride.start(s, d, { gwei, ethUsd, move1h: pool?.move1h, move24: pool?.move24 });
    } catch (e) {
      setStep(null);
      const msg = errLine(e);
      setError((e as { code?: number })?.code === 4001 || /reject|denied|declin|closed/i.test(msg) ? "You closed the Coinbase window before approving. Nothing moved." : `The ride did not start: ${msg}`);
      void wallet.refresh();
    }
  }, [canLive, wallet, settings, why, ride, ethUsd, pool]);

  /** The localhost paper ride (?qa=1). */
  const startQa = useCallback(() => {
    if (!qa) return;
    const q = new URLSearchParams(location.search);
    const drift = q.get("qadrift") === "up" ? 1 : q.get("qadrift") === "down" ? -1 : 0;
    const d = new PaperDriver(settings.stock, settings.budgetUsd, q.get("qafail") ? "Quote refused: 3.4% worse than the pool price. Nothing was sent." : null, q.get("qacheap") === "1");
    grant.current = null;
    closed.current = true;
    setSheet(false);
    setIsQa(true);
    setRiding(true);
    const dur = Number(q.get("qadur"));
    void ride.start(dur > 0 ? { ...settings, durationSec: dur } : settings, d, {
      drift,
      wave: q.get("qaforks") === "1",
      freeMoves: q.get("qacheap") === "1",
      move1h: pool?.move1h,
      move24: pool?.move24,
    });
  }, [qa, settings, ride, pool]);

  // the ride is over: send everything home and revoke the permission (a kept fee lane stays with the ride account)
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

  return { sheet, setSheet, convoy, setConvoy, open, settings, update, setGate, presets, minBuy, approve, startQa, qa, isQa, canLive, why, step, error, riding, ride, exit, closing, grant, pool };
}

export type ForkFlow = ReturnType<typeof useForkFlow>;
