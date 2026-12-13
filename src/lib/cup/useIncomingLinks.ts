"use client";
/**
 * The links people send each other: a dare (?vs=…) preselects its stock and
 * shows the dare banner; a crew card (?crew=…) files the crewmate's numbers or
 * becomes a join invite (src/lib/cup/store.ts acceptCrewCard). Both parse
 * strictly; anything off is ignored.
 */
import { useEffect, useState } from "react";
import { parseChallenge, type Challenge } from "@/lib/game/challenge";
import { setRideAsset } from "@/lib/game/liveFeed";
import { parseCrewCard } from "./crew";
import { acceptCrewCard } from "./store";

export function useIncomingLinks(setAsset: (s: string) => void) {
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [crewNote, setCrewNote] = useState<null | "member" | "invite" | "rival" | "self">(null);
  useEffect(() => {
    const ch = parseChallenge(location.search);
    if (ch) {
      setChallenge(ch);
      setAsset(ch.stock);
      setRideAsset(ch.stock);
    }
    const card = parseCrewCard(location.search);
    if (card) setCrewNote(acceptCrewCard(card));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { challenge, crewNote };
}
