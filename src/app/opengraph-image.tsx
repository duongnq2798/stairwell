import { Comparison, OG_SIZE, OG_TYPE, Pitch, renderCard } from "@/components/og-card";
import { liveCardFigures } from "@/lib/share-card-data";

// True for both states (live figures or the number-free fallback).
export const alt =
  'Stairwell share card: "Jump, or take the stairs?" Selling a Solana token position all at once versus in steps, priced with live Jupiter quotes, beside a drawing of a straight drop next to a staircase.';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/**
 * Home share card. Live: the home page's example plan (EXAMPLES[0] through buildPlan), cached for an hour, as jump
 * proceeds vs stairs proceeds, shown only on a "stairs" verdict. Otherwise (a failure, over 8 s, or another verdict)
 * the same card with no numbers.
 */
export default async function OpengraphImage() {
  const figures = await liveCardFigures();
  return renderCard(
    ["Jump, or take", "the stairs?"],
    figures ? <Comparison f={figures} /> : <Pitch lines={["Both ways out of a Solana position,", "priced with live Jupiter quotes."]} />,
    { headSize: figures ? 84 : 92 },
  );
}
