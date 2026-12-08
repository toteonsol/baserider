/** A small neutral road mark for the venue. */
import type { VenueId } from "@/lib/game/venues";

const PATHS: Record<VenueId, React.ReactNode> = {
  base: <path d="M5 21 10 3M19 21 14 3M12 6v3M12 13v3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
};

export default function VenueMark({
  venue,
  size = 20,
  className = "",
}: {
  venue: VenueId;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role="img"
      aria-label={venue}
    >
      {PATHS[venue]}
    </svg>
  );
}
