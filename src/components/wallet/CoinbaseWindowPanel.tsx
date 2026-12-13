"use client";
/**
 * THE COINBASE WINDOW PANEL · on screen whenever Base Account's own window is
 * open (sign in, the ride approval, a Money withdrawal), so a rider who went
 * to fetch their email code is never left looking at nothing.
 *
 *   Bring it back   focuses the Coinbase window again
 *   Start over      closes it; then one tap opens a fresh one
 */
import { useEffect, useState } from "react";
import { cancelPopup, dismissRestart, focusPopup, restartPopup, simulatePopup, usePopupState } from "@/lib/wallet/popup";
import { qaAllowed } from "@/lib/cup/useQaRide";

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function CoinbaseWindowPanel() {
  const p = usePopupState();
  const [now, setNow] = useState(() => Date.now());
  // localhost QA (?qa=1): window.__brQa.popup("signin") shows the panel for a window that never answers
  useEffect(() => {
    if (qaAllowed()) (window as unknown as { __brQa?: object }).__brQa = { popup: simulatePopup };
  }, []);
  useEffect(() => {
    if (!p.kind) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [p.kind]);

  if (!p.kind && !p.restart) return null;

  if (!p.kind && p.restart) {
    return (
      <Shell testid="cb-window-restart">
        <div className="display text-[15px] font-black uppercase text-bone">Closed. Nothing changed.</div>
        <p className="mt-1 text-[13px] leading-snug text-flat">
          {!p.canRetry
            ? "The Coinbase window is closed. Try again when you are ready."
            : p.restart === "signin"
              ? "Open a fresh Coinbase window to sign in. A new email code will arrive."
              : "Open a fresh Coinbase window to approve your ride budget."}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {p.canRetry && (
            <button onClick={restartPopup} className="gp-btn display flex-1 border-2 border-[#0052FF] bg-[#0052FF] px-4 py-3 text-[12.5px] font-black uppercase tracking-wide text-white" data-testid="cb-window-reopen">
              {p.restart === "signin" ? "Sign in with Base" : "Approve again"}
            </button>
          )}
          <button onClick={dismissRestart} className={`gp-btn display border-2 border-steel px-4 py-3 text-[12px] font-bold uppercase text-flat hover:text-bone ${p.canRetry ? "" : "flex-1"}`}>
            {p.canRetry ? "Not now" : "OK"}
          </button>
        </div>
      </Shell>
    );
  }

  const signin = p.kind === "signin";
  return (
    <Shell testid="cb-window-panel">
      <div className="flex items-center gap-2.5">
        <span className="relative grid h-7 w-7 shrink-0 place-items-center" aria-hidden>
          <span className="absolute inset-0 animate-ping rounded-full bg-[#0052FF]/40" />
          <span className="h-3.5 w-3.5 rounded-[3px] bg-[#0052FF]" />
        </span>
        <div className="min-w-0">
          <div className="display text-[16px] font-black uppercase leading-tight text-bone">
            {p.closed ? "The Coinbase window closed" : "Your Coinbase window is open"}
          </div>
          <div className="font-telemetry text-[11.5px] text-flat">Waiting {clock(now - p.since)}</div>
        </div>
      </div>
      {p.closed ? (
        <p className="mt-2 text-[13.5px] leading-snug text-bone">It closed before it finished. Start over to open a fresh one.</p>
      ) : signin ? (
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13.5px] leading-snug text-bone">
          <li>Type your email in the Coinbase window.</li>
          <li>
            Check your email for the code. <span className="text-flat">Your phone is easiest, so this page stays put.</span>
          </li>
          <li>Type the code in the Coinbase window, then come back here.</li>
        </ol>
      ) : (
        <p className="mt-2 text-[13.5px] leading-snug text-bone">
          Approve there. If it asks for a code, check your email <span className="text-flat">(your phone is easiest)</span>, then come back here.
        </p>
      )}
      {p.lost && <p className="mt-2 text-[12.5px] font-bold text-amber">Could not bring it to the front. Start over to open a fresh one.</p>}
      <div className="mt-3 text-[12px] font-bold uppercase tracking-[0.08em] text-flat">{p.closed ? "" : "Can't see the window?"}</div>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {!p.closed && (
          <button onClick={() => focusPopup()} className="gp-btn display flex-1 border-2 border-[#0052FF] bg-[#0052FF] px-4 py-3 text-[12.5px] font-black uppercase tracking-wide text-white" data-testid="cb-window-focus">
            Bring it back
          </button>
        )}
        <button
          onClick={cancelPopup}
          className={`gp-btn display px-4 py-3 text-[12.5px] font-black uppercase tracking-wide ${p.closed ? "flex-1 border-2 border-[#0052FF] bg-[#0052FF] text-white" : "border-2 border-steel text-bone hover:border-[#4d8bff]"}`}
          data-testid="cb-window-restart-btn"
        >
          Start over
        </button>
      </div>
    </Shell>
  );
}

function Shell({ children, testid }: { children: React.ReactNode; testid: string }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[130] flex justify-center p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:bottom-4 sm:justify-end sm:pr-6" role="status" aria-live="polite">
      <div className="pointer-events-auto w-full max-w-[440px] border-2 border-[#0052FF] bg-ink-soft p-4 shadow-[0_18px_60px_rgba(0,0,0,.65)]" data-testid={testid}>
        {children}
      </div>
    </div>
  );
}
