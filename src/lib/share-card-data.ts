import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheLife } from "next/cache";
import { buildPlan } from "./build-plan";
import { EXAMPLES } from "./examples";
import { CARD_TIMEOUT_MS, cardFigures, withTimeout, type CardFigures } from "./share-card";

/**
 * The live example on the home page (EXAMPLES[0], same buildPlan call), cut down to the card's numbers.
 * Cached for an hour when it works; a failure or a slow answer (over 8 s) returns null, cached for five minutes,
 * so the card draws its number-free version and tries again soon.
 */
export async function liveCardFigures(): Promise<CardFigures | null> {
  "use cache";
  const ex = EXAMPLES[0];
  try {
    const plan = await withTimeout(buildPlan({ mint: ex.mint, usd: ex.usd }), CARD_TIMEOUT_MS);
    const figures = cardFigures(plan, ex);
    if (figures) cacheLife("hours");
    else cacheLife(RETRY_SOON);
    return figures;
  } catch {
    cacheLife(RETRY_SOON);
    return null;
  }
}

const RETRY_SOON = { stale: 60, revalidate: 300, expire: 3600 };

type OgFont = { name: string; data: ArrayBuffer; weight: 500 | 600 | 700 | 800 | 900; style: "normal" };

/**
 * The site's own type, as static OFL .woff files (satori can't read the variable .woff2 the site uses).
 * Cached so a card's prerender does no uncached file IO: otherwise whether a card route builds static or dynamic
 * depends on which build worker drew a card first.
 */
export async function ogFonts(): Promise<OgFont[]> {
  "use cache";
  cacheLife("max");
  return Promise.all(
    (
      [
        ["Overpass", "overpass-latin-600-normal.woff", 600],
        ["Overpass", "overpass-latin-800-normal.woff", 800],
        ["Overpass", "overpass-latin-900-normal.woff", 900],
        ["Mono", "jetbrains-mono-latin-500-normal.woff", 500],
        ["Mono", "jetbrains-mono-latin-700-normal.woff", 700],
      ] as const
    ).map(async ([name, file, weight]) => {
      const b = await readFile(join(process.cwd(), "assets/fonts", file));
      const data = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      return { name, data, weight, style: "normal" as const };
    }),
  );
}
