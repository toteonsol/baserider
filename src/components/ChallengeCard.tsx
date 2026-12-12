"use client";
/**
 * CHALLENGE A FRIEND · on the practice run-over card only. Shows the verdict
 * against an incoming challenge (same market), and builds the rider's own
 * challenge link to send. Never touches live trading.
 */
import { useState } from "react";
import { isStock } from "@/lib/base/config";
import { bannerLine, buildChallengeUrl, compareChallenge, postText, type Challenge } from "@/lib/game/challenge";
import { riderAlias } from "@/lib/game/riderName";
import { myCode } from "@/lib/game/referral";
import { postChallengeToX, shareLink } from "@/lib/share";

export function ChallengeCard({ points, stock, challenge }: { points: number; stock: string; challenge?: Challenge | null }) {
  const [note, setNote] = useState<string | null>(null);
  if (!isStock(stock)) return null;
  const code = myCode();
  const url = buildChallengeUrl(location.origin, { name: riderAlias(code).name, pts: points, stock }, code);
  if (!url) return null;
  const vs = challenge && challenge.stock === stock ? compareChallenge(challenge, points) : null;
  const text = postText(points, stock);
  const send = async () => {
    const r = await shareLink(url, text);
    setNote(r === "copied" ? "link copied" : r === "shared" ? "sent" : null);
    if (r !== "failed") setTimeout(() => setNote(null), 2200);
  };
  return (
    <div className="mt-3 border-2 border-sky/60 bg-sky/5 p-3 text-left" data-testid="challenge-card">
      {vs && (
        <div className={`display text-[14px] font-black uppercase tracking-wide ${vs.won ? "text-chart" : "text-amber"}`}>
          {vs.line}
        </div>
      )}
      <p className={`${vs ? "mt-1 " : ""}text-[12px] leading-snug text-flat`}>
        {vs ? "Same market for them. Their move." : "Send this exact market to a friend. They ride it right now and try to beat your score."}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          onClick={() => void send()}
          className="gp-btn display border-2 border-sky bg-sky/15 px-3.5 py-2 text-[11.5px] font-black uppercase tracking-wide text-sky hover:bg-sky hover:text-ink"
        >
          {note ?? (vs ? "Send it back" : "Challenge a friend")}
        </button>
        <button
          onClick={() => postChallengeToX(text, url)}
          className="gp-btn display border-2 border-steel px-3.5 py-2 text-[11.5px] font-bold uppercase tracking-wide text-flat hover:border-papaya hover:text-papaya"
        >
          Post challenge on X
        </button>
      </div>
    </div>
  );
}

/** Above the start button when someone opened a challenge link. */
export function ChallengeBanner({ challenge, onRide }: { challenge: Challenge; onRide: () => void }) {
  return (
    <div className="gp-e2 mx-auto mt-6 w-full max-w-[560px] border-2 border-sky bg-ink-soft/90 p-4 text-left" role="region" aria-label="challenge" data-testid="challenge-banner">
      <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-sky">You were challenged</div>
      <p className="mt-1.5 text-[14px] font-bold leading-snug text-bone">{bannerLine(challenge)}</p>
      <p className="mt-1 text-[11.5px] text-flat">Practice ride, free. No wallet, no money.</p>
      <button
        onClick={onRide}
        className="gp-btn gp-btn-primary display mt-3 border-2 border-sky bg-sky px-4 py-2 text-[12px] font-black uppercase tracking-wide text-ink"
      >
        ▶ Take the challenge
      </button>
    </div>
  );
}
