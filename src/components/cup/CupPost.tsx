"use client";
/**
 * Putting a live ride on the shared Cup board: one Base Account signature
 * (EIP-191, no gas, no money moves), the ride's Base tx hashes and the ride
 * account that sent them. The server checks every swap on Base, and that the
 * ride account belongs to the Base Account, before it counts.
 *
 *   useCupPost   the result screen: files the ride and asks for the signature once
 *   PendingPosts the Cup panel: this week's rides still waiting for a signature
 *   WalletLink   a rider's wallet, short, opening on BaseScan
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { addressUrl, isStock } from "@/lib/base/config";
import { CUP_SHARED, ownerWallet, postQueued, queueRide, rideAccountWallet, type PostState } from "@/lib/cup/store";
import { SIGN_RIDE_LINE, type PendingRide } from "@/lib/cup/shared";
import { tickerOf } from "@/lib/usePools";

export function WalletLink({ wallet, className = "" }: { wallet: string; className?: string }) {
  return (
    <a
      href={addressUrl(wallet)}
      target="_blank"
      rel="noreferrer"
      title="This rider's wallet on BaseScan: every trade is there"
      className={`font-telemetry text-[11px] font-normal text-flat-dim underline decoration-flat-dim/40 underline-offset-2 hover:text-bone ${className}`}
    >
      {wallet.slice(0, 6)}…{wallet.slice(-4)} ↗
    </a>
  );
}

/**
 * The ride just ended: file it for the board and ask for the one signature.
 * Nothing happens for a QA ride, a ride with no confirmed swap, or with no shared board.
 */
export function useCupPost(r: {
  live: boolean;
  qa: boolean;
  stock: string;
  txHashes: string[];
  /** Range Rider collect transactions, scored by the server from their fees */
  lpTxHashes?: string[];
  clientPoints: number;
  dare?: { key: string; pts: number };
}) {
  const [state, setState] = useState<PostState>({ k: "idle" });
  const [id, setId] = useState<string | null>(null);
  const started = useRef(false);
  const eligible = CUP_SHARED && r.live && !r.qa && (r.txHashes.length > 0 || (r.lpTxHashes?.length ?? 0) > 0) && isStock(r.stock);

  const post = useCallback(async (pid: string) => {
    setState({ k: "signing" });
    setState(await postQueued(pid));
  }, []);

  useEffect(() => {
    if (!eligible || started.current) return;
    started.current = true;
    const owner = ownerWallet();
    if (!owner || !isStock(r.stock)) return;
    const sub = rideAccountWallet();
    const item = queueRide({ owner, ...(sub ? { sub } : {}), stock: r.stock, txHashes: r.txHashes, ...(r.lpTxHashes?.length ? { lpTxHashes: r.lpTxHashes } : {}), clientPoints: Math.max(0, Math.round(r.clientPoints)), dare: r.dare });
    if (!item) return;
    setId(item.id);
    void post(item.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible]);

  return { eligible, state, retry: () => id && void post(id) };
}

/** The result screen's block: what signing does, where the ride stands, and a retry. */
export function CupPostBlock({ post }: { post: ReturnType<typeof useCupPost> }) {
  if (!post.eligible) return null;
  const s = post.state;
  return (
    <div className="mt-3 border-2 border-[#0052FF] bg-[#0052FF]/10 px-3 py-2.5" data-testid="cup-post">
      <div className="display text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#4d8bff]">Cup board</div>
      {s.k === "posted" ? (
        <p className="mt-0.5 text-[12.5px] leading-snug text-bone" data-testid="cup-post-done">
          On the board: <b>+{s.points.toLocaleString("en-US")}</b> Cup points from {s.verified} verified {s.verified === 1 ? "transaction" : "transactions"}
          {s.dare ? `, dare win included` : ""}.
          {s.rejected.length > 0 && <span className="text-flat"> {s.rejected.length} did not count ({s.rejected[0].reason}).</span>}
        </p>
      ) : s.k === "refused" ? (
        <p className="mt-0.5 text-[12.5px] leading-snug text-bone">{s.reason}</p>
      ) : (
        <>
          <p className="mt-0.5 text-[12.5px] leading-snug text-bone">{SIGN_RIDE_LINE}</p>
          {s.k === "signing" && <p className="mt-1 text-[11.5px] text-flat">Waiting for your wallet, then the board checks each swap on Base.</p>}
          {s.k === "waiting" && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] text-flat">{s.reason}</span>
              <button
                onClick={post.retry}
                className="gp-btn display border-2 border-[#0052FF] bg-[#0052FF] px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-white"
                data-testid="cup-post-retry"
              >
                Sign and post
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** This week's rides that are not on the shared board yet. One signature each. */
export function PendingPosts({ pending }: { pending: PendingRide[] }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!pending.length) return null;
  const next = pending[0];
  return (
    <div className="mt-2 border border-[#0052FF] bg-[#0052FF]/10 px-3 py-2" data-testid="cup-pending">
      <p className="text-[12px] leading-snug text-bone">
        {pending.length === 1 ? `Your ${tickerOf(next.stock)} ride is` : `${pending.length} of your rides are`} not on the board yet. {SIGN_RIDE_LINE}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await postQueued(next.id);
            setBusy(false);
            setNote(r.k === "posted" ? `Posted: +${r.points.toLocaleString("en-US")} Cup points.` : r.k === "refused" || r.k === "waiting" ? r.reason : null);
          }}
          className="gp-btn display border-2 border-[#0052FF] bg-[#0052FF] px-3 py-1.5 text-[11px] font-black uppercase tracking-wide text-white disabled:opacity-50"
        >
          {busy ? "Check your wallet" : "Sign and post"}
        </button>
        {note && <span className="text-[11.5px] text-flat">{note}</span>}
      </div>
    </div>
  );
}
