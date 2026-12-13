"use client";
/**
 * DARE A FRIEND · on the ride result. Shows the verdict against an incoming
 * dare (same stock), and builds the rider's own dare link to send.
 */
import { useState } from "react";
import { isStock } from "@/lib/base/config";
import { bannerLine, buildChallengeUrl, compareChallenge, postText, type Challenge } from "@/lib/game/challenge";
import { me } from "@/lib/cup/store";
import { myCode } from "@/lib/game/referral";
import { postChallengeToX, shareLink } from "@/lib/share";

export function ChallengeCard({ points, stock, challenge }: { points: number; stock: string; challenge?: Challenge | null }) {
  const [note, setNote] = useState<string | null>(null);
  if (!isStock(stock)) return null;
  const code = myCode();
  const url = buildChallengeUrl(location.origin, { name: me().name, pts: points, stock }, code);
  if (!url) return null;
  const vs = challenge && challenge.stock === stock ? compareChallenge(challenge, points) : null;
  const text = postText(points, stock);
  const send = async () => {
    const r = await shareLink(url, text);
    setNote(r === "copied" ? "link copied" : r === "shared" ? "sent" : null);
    if (r !== "failed") setTimeout(() => setNote(null), 2200);
  };
  return (
    <div className="mt-4 border-2 border-[#0052FF]/70 bg-[#0052FF]/5 p-3 text-left" data-testid="challenge-card">
      {vs && (
        <div className={`display text-[14px] font-black uppercase tracking-wide ${vs.won ? "text-bone" : "text-flat"}`}>
          {vs.line}
        </div>
      )}
      <p className={`${vs ? "mt-1 " : ""}text-[12px] leading-snug text-flat`}>
        {vs ? `Same stock for them. Their move.` : `Send your ${points.toLocaleString("en-US")} Cup points on ${stock.replace(/c$/, "")} to a friend. They ride it live, right now, and try to beat it.`}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          onClick={() => void send()}
          className="gp-btn display border-2 border-[#0052FF] bg-[#0052FF] px-3.5 py-2 text-[11.5px] font-black uppercase tracking-wide text-white hover:bg-[#0052FF]/85"
        >
          {note ?? (vs ? "Send it back" : "Dare a friend")}
        </button>
        <button
          onClick={() => postChallengeToX(text, url)}
          className="gp-btn display border-2 border-steel px-3.5 py-2 text-[11.5px] font-bold uppercase tracking-wide text-flat hover:border-papaya hover:text-papaya"
        >
          Post dare on X
        </button>
      </div>
    </div>
  );
}

/** On the home screen when someone opened a dare link. Every ride is live, so
 *  a visitor without a connected wallet connects first. */
export function ChallengeBanner({
  challenge,
  connected,
  blocked,
  onRide,
  onConnect,
}: {
  challenge: Challenge;
  connected: boolean;
  blocked: boolean;
  onRide: () => void;
  onConnect: () => void;
}) {
  return (
    <div className="relative z-10 mx-auto mt-2 w-full border-2 border-[#0052FF] bg-ink-soft/95 p-4 text-left" role="region" aria-label="dare" data-testid="challenge-banner">
      <div className="display text-[11px] font-bold uppercase tracking-[0.16em] text-[#4d8bff]">You were dared</div>
      <p className="mt-1.5 text-[15px] font-bold leading-snug text-bone">{bannerLine(challenge)}</p>
      {blocked ? (
        <p className="mt-2 text-[12.5px] text-flat">Live riding isn&apos;t available in your region, so this dare stays closed here.</p>
      ) : connected ? (
        <>
          <p className="mt-1 text-[12px] text-flat">A live ride from your own wallet. Beat it and the win adds Cup points.</p>
          <button onClick={onRide} className="gp-btn gp-btn-primary display mt-3 border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase tracking-wide text-white">
            Take the dare
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-[12px] text-flat">Every ride is live, from your own wallet on Base.</p>
          <button onClick={onConnect} className="gp-btn gp-btn-primary display mt-3 border-2 border-[#0052FF] bg-[#0052FF] px-4 py-2 text-[12px] font-black uppercase tracking-wide text-white">
            Connect your wallet to take the challenge
          </button>
        </>
      )}
    </div>
  );
}
