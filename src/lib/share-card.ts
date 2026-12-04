/**
 * Pure helpers for the home-page share card (src/app/opengraph-image.tsx).
 * The card shows live figures only when the live example plan's own verdict is "take the stairs" and it has both
 * a jump and a stairs quote with the stairs paying more; otherwise it falls back to a card with no numbers.
 */
import type { Plan } from "./types";

/** The live data path is given this long before the card gives up and draws the number-free version. */
export const CARD_TIMEOUT_MS = 8_000;

export interface CardFigures {
  symbol: string;
  /** Example position size in USD (EXAMPLES[0].usd: an example size, not anyone's holding). */
  sizeUsd: number;
  /** Proceeds of selling it all at once: plan.options[slices = 1].proceedsUsd (Jupiter quote, less fees). */
  jumpUsd: number;
  /** Proceeds of the picked stairs plan: plan.options[slices = plan.pick].proceedsUsd. */
  stairsUsd: number;
  steps: number;
  /** plan.generatedAt: when the quotes were taken. */
  at: string;
}

/** The numbers for the card, or null when the card must not show any. */
export function cardFigures(plan: Pick<Plan, "options" | "pick" | "generatedAt" | "verdict">, example: { symbol: string; usd: number }): CardFigures | null {
  // The site only recommends the stairs on a "stairs" verdict; on "close" or "jump" the card must not headline them.
  if (plan.verdict.kind !== "stairs") return null;
  const jump = plan.options.find((o) => o.slices === 1);
  const stairs = plan.pick === null ? undefined : plan.options.find((o) => o.slices === plan.pick);
  if (!jump || !stairs || stairs.slices < 2) return null;
  const j = jump.proceedsUsd;
  const s = stairs.proceedsUsd;
  if (j === null || s === null || !Number.isFinite(j) || !Number.isFinite(s) || j <= 0 || s <= j) return null;
  if (Number.isNaN(Date.parse(plan.generatedAt))) return null;
  return { symbol: example.symbol, sizeUsd: example.usd, jumpUsd: j, stairsUsd: s, steps: stairs.slices, at: plan.generatedAt };
}

/** Short money for a card read at thumbnail size: "$89k", "$246k", "$1.2M", "$8.9k", "$950". */
export function cardMoney(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "n/a";
  if (n >= 999_500) return `$${(n / 1_000_000).toFixed(n >= 9_950_000 ? 0 : 1)}M`;
  if (n >= 9_950) return `$${Math.round(n / 1_000)}k`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${Math.round(n)}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** When the quotes were taken, in UTC: "4 Dec 2026, 13:05 UTC", or "4 Dec, 13:05 UTC" with `{ year: false }`. */
export function cardStamp(iso: string, opts: { year?: boolean } = {}): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const year = opts.year === false ? "" : ` ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}, ${hh}:${mm} UTC`;
}

/** Resolves like `p`, or rejects once `ms` pass. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
