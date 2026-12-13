"use client";
import { useWallet } from "@/lib/wallet/base";
import { NO_POPUPS_LINE } from "@/lib/cup/gate";

/** Sign in with Base (rides) first; another wallet (fund and withdraw) second. */
export function LoginCard({ compact = false }: { compact?: boolean }) {
  const w = useWallet();
  return (
    <section className={`card px-5 ${compact ? "py-4" : "py-6"}`} data-testid="login-card">
      <div className="label">Base Account</div>
      <h2 className="font-display mt-1 text-2xl font-bold">Sign in with Base</h2>
      <p className="mt-1 text-sm text-lavender/80">{NO_POPUPS_LINE}</p>
      <p className="mt-1 text-sm text-lavender/80">
        Base Account is a passkey wallet: no extension, no seed phrase. Base Rider never holds a key or your funds. The ride account that trades is part of your
        Base Account, and every trade is on BaseScan.
      </p>
      <div className="mt-4">
        <button className="btn btn-primary glow w-full !py-4" disabled={!!w.busy} onClick={() => void w.signIn()} data-testid="login-signin">
          {w.busy === "signing in" ? "Waiting for Base Account…" : "Sign in with Base"}
        </button>
      </div>
      <div className="mt-4 border-t-2 border-steel pt-3">
        <div className="label !text-[10px]">Use another wallet</div>
        <p className="mt-1 text-xs text-mute">
          Rabby, MetaMask or another browser wallet can fund your Base Account and receive withdrawals. Riding needs Base Account: other wallets would ask you to
          approve every lane change.
        </p>
        {w.funder || (w.kind === "injected" && w.owner) ? (
          <p className="num mt-2 text-xs text-lavender">Connected: {(w.funder ?? w.owner)!.slice(0, 6)}…{(w.funder ?? w.owner)!.slice(-4)}</p>
        ) : w.hasWallet ? (
          <button className="btn btn-ghost mt-2 w-full" disabled={!!w.busy} onClick={() => void w.connect()} data-testid="login-other">
            {w.busy === "connecting" ? "Waiting for your wallet…" : "Use another wallet"}
          </button>
        ) : (
          <p className="mt-2 text-xs text-flat">No browser wallet on this page. You can still sign in with Base above.</p>
        )}
      </div>
      {w.error && <p className="mt-2 text-sm text-pink">{w.error}</p>}
    </section>
  );
}
