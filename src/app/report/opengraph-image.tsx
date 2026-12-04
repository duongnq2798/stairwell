import { OG_SIZE, OG_TYPE, Pitch, renderCard } from "@/components/og-card";

export const alt =
  'Stairwell share card: "How well did the sale go?" Every fill measured against CoinGecko candles, beside a drawing of a straight drop next to a staircase.';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

/** The /report share card: no numbers (they would not match what the page shows). */
export default function OpengraphImage() {
  return renderCard(["How well did", "the sale go?"], <Pitch lines={["Every fill measured against", "CoinGecko candles."]} />);
}
