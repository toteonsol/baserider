"use client";
import { useWallet } from "@/lib/wallet/base";

/** Connect the rider's own browser wallet. */
export function LoginCard({ compact = false }: { compact?: boolean }) {
  const w = useWallet();
  return (
    <section className={`card px-5 ${compact ? "py-4" : "py-6"}`}>
      <div className="label">Base wallet</div>
      <h2 className="font-display mt-1 text-2xl font-bold">Connect your browser wallet</h2>
      <p className="mt-1 text-sm text-lavender/80">
        Base Rider never holds a key or your funds. Your wallet shows every approval and every swap, and nothing moves unless you confirm it.
      </p>
      <div className="mt-4">
        {w.hasWallet ? (
          <button className="btn btn-primary glow w-full !py-4" disabled={!!w.busy} onClick={() => void w.connect()}>
            {w.busy ? "Waiting for your wallet…" : "Connect wallet"}
          </button>
        ) : (
          <p className="border-2 border-steel px-3 py-3 text-sm text-flat">
            No browser wallet found here. Open this page in a browser with a wallet that supports Base, such as Coinbase Wallet. Every ride trades from your own wallet.
          </p>
        )}
      </div>
      {w.error && <p className="mt-2 text-sm text-pink">{w.error}</p>}
    </section>
  );
}
