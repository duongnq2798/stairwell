import { OG_SIZE, OG_TYPE, Pitch, renderCard } from "@/components/og-card";

export const alt =
  'Stairwell share card: "Method and limits." Which API call each number comes from, and where the method stops, beside a drawing of a straight drop next to a staircase.';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** The /method share card: no numbers (they would not match what the page shows). */
export default function OpengraphImage() {
  return renderCard(["Method", "and limits."], <Pitch lines={["Which API call each number comes from,", "and where the method stops."]} />);
}
