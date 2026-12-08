/** One venue: spot swaps of tokenized stocks on Base. */
export type VenueId = "base";

export interface VenueMeta {
  label: string;
  kind: "perps" | "spot";
  chain: string;
  appUrl: string;
  what: string;
}

export const VENUES: Record<VenueId, VenueMeta> = {
  base: { label: "Base", kind: "spot", chain: "base", appUrl: "https://basescan.org", what: "tokenized stocks swapped against USDC" },
};

export const VENUE_COUNT = 1;
export const venueMeta = (v: VenueId) => VENUES[v];
