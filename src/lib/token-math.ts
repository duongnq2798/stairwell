/** Pure helpers for the token page (no I/O, unit-tested). */

/** Sale sizes for the depth ladder, in USD at the CoinGecko market price. */
export const LADDER_USD = [100, 1_000, 10_000, 100_000, 1_000_000] as const;

/** Raw token amount worth `sizeUsd` at `priceUsd` (rounded: float error must not drop a unit). "0" when unusable. */
export function rawForUsdAtPrice(sizeUsd: number, priceUsd: number, decimals: number): string {
  if (!(priceUsd > 0) || !(sizeUsd > 0)) return "0";
  const raw = Math.round((sizeUsd / priceUsd) * 10 ** decimals);
  return Number.isFinite(raw) && raw > 0 ? BigInt(raw).toString() : "0";
}

/** "1234.5678" with 6 decimals → "1234567800". Exact string math, truncates extra digits. */
export function decimalToRaw(amount: string, decimals: number): string {
  const m = amount.trim().match(/^(\d+)(?:\.(\d+))?$/);
  if (!m) return "0";
  const frac = (m[2] ?? "").slice(0, decimals).padEnd(decimals, "0");
  return BigInt(m[1] + frac).toString();
}

/** Holder count now vs the first point in the window. */
export function holderTrend(points: Array<[string, number]>): { now: number; then: number; changePct: number; days: number } | null {
  if (points.length < 2) return null;
  const [t0, then] = points[0];
  const [t1, now] = points[points.length - 1];
  if (!(then > 0)) return null;
  const days = Math.round((Date.parse(t1) - Date.parse(t0)) / 86_400_000);
  return { now, then, changePct: (now - then) / then, days };
}

export type HolderKind = "wallet" | "program";

/**
 * A holder is a "wallet" when the System Program owns it (or it does not exist and is on the ed25519 curve).
 * Anything else (owned by another program, or an off-curve PDA) is a pool, vault, lock or escrow.
 */
export function classifyHolder(owner: string | null | undefined, exists: boolean, onCurve: boolean): HolderKind {
  if (exists) return owner === "11111111111111111111111111111111" ? "wallet" : "program";
  return onCurve ? "wallet" : "program";
}

const NOT_A_SELLER = /\b(lp|pool|amm|vault|lock(ed)?|vesting|escrow|burn|dead)\b/i;

/** The whale scenario only uses ordinary wallets, and skips any whose label says pool, lock, vesting or burn. */
export function isWhaleCandidate(h: { kind: HolderKind; label: string | null }): boolean {
  return h.kind === "wallet" && !(h.label && NOT_A_SELLER.test(h.label));
}

/** The page and card headline, from the headroom bracket (sizes in USD). */
export function tokenHeadline(symbol: string, h: { okUsd: number | null; capped: boolean }, fmt: (n: number) => string): string {
  if (h.capped) return `You could sell over ${fmt(h.okUsd ?? 1_000_000)} of ${symbol} at once and keep 95%.`;
  if (h.okUsd === null) return `There is almost no clean exit for ${symbol}.`;
  return `The ice under ${symbol} holds about ${fmt(h.okUsd)} at once.`;
}
