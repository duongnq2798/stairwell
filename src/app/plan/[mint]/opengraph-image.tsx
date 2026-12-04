import { OG_SIZE, OG_TYPE, Pitch, renderCard } from "@/components/og-card";

export const alt =
  'Stairwell share card: "Jump, or take the stairs?" An exit plan for one Solana token, priced with live Jupiter quotes, beside a drawing of a straight drop next to a staircase.';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** The /plan/[mint] share card: no numbers (they would not match what the page shows). */
export default function OpengraphImage() {
  return renderCard(["Jump, or take", "the stairs?"], <Pitch lines={["An exit plan for one Solana token,", "priced with live Jupiter quotes."]} />);
}
