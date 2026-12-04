import { OG_SIZE, OG_TYPE, Pitch, renderCard } from "@/components/og-card";

export const alt =
  'Stairwell share card: "One big sale can cost you." A 2-minute story of when selling in steps pays more, beside a drawing of a straight drop next to a staircase.';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** The /story share card: no numbers (they would not match what the page shows). */
export default function OpengraphImage() {
  return renderCard(["One big sale", "can cost you."], <Pitch lines={["A 2-minute story of when selling", "in steps pays more."]} />);
}
