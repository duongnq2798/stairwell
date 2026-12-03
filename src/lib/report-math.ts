/**
 * Execution report card maths (pure, unit-tested). A seller's fills are measured against CoinGecko candles
 * of the pool they traded in:
 *  - arrival price: the market when the first fill happened (the candle it fell in);
 *  - market at each fill: the typical price (high + low + close) / 3 of the candle the fill fell in;
 *  - interval VWAP: every candle from the first fill to the last, weighted by its USD volume.
 * Costs are positive when the seller got less.
 */

/** [unix seconds, open, high, low, close, volume USD] as CoinGecko's onchain OHLCV returns them. */
export type Candle = [number, number, number, number, number, number];

export interface Fill {
  sig: string;
  /** Unix ms. */
  at: number;
  /** Token units sold. */
  sold: number;
  /** USD received (USDC, or the trade's USD value from CoinGecko). */
  receivedUsd: number;
}

export interface FillRow extends Fill {
  price: number;
  market: number | null;
  /** 1 − price / market: what this fill gave up against the market at that moment. */
  slip: number | null;
}

export interface Report {
  fills: FillRow[];
  totalSold: number;
  receivedUsd: number;
  avgPrice: number;
  firstAt: number;
  lastAt: number;
  arrivalPrice: number | null;
  endPrice: number | null;
  vwap: number | null;
  /** 1 − received / (sold × arrival): everything, market move included. */
  shortfall: number | null;
  /** 1 − received / Σ(sold × market at fill): spread and price impact only. */
  impact: number | null;
  /** Σ(sold × market at fill) / (sold × arrival) − 1: how the market moved while selling (positive helped). */
  timing: number | null;
  /** avg price / VWAP − 1 (positive beat the VWAP). */
  vsVwap: number | null;
  /** Fills with a market price to compare against (the impact and timing use only these). */
  marked: number;
  /** USD sold as a share of the pool's USD volume over the window. */
  participation: number | null;
  windowVolumeUsd: number | null;
  grade: Grade | null;
}

export type Grade = "A" | "B" | "C" | "D" | "F";

/** Our rule, on impact (spread + price impact against the market at each fill). Labelled as ours in the UI. */
export const GRADE_BANDS: Array<[Grade, number]> = [
  ["A", 0.003],
  ["B", 0.01],
  ["C", 0.025],
  ["D", 0.05],
];

export function gradeFor(impact: number | null): Grade | null {
  if (impact === null || !Number.isFinite(impact)) return null;
  for (const [g, max] of GRADE_BANDS) if (impact <= max) return g;
  return "F";
}

export function typical(c: Candle): number {
  return (c[2] + c[3] + c[4]) / 3;
}

/** Seconds per candle, from the spacing of the first two (60 when unknown). */
export function candleSeconds(candles: Candle[]): number {
  const s = [...candles].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < s.length; i++) if (s[i][0] > s[i - 1][0]) return s[i][0] - s[i - 1][0];
  return 60;
}

/** The candle a time (ms) falls in, or the nearest one within two candles. */
export function candleAt(candles: Candle[], atMs: number): Candle | null {
  if (!candles.length) return null;
  const step = candleSeconds(candles);
  const t = atMs / 1000;
  let best: Candle | null = null;
  let bestD = Infinity;
  for (const c of candles) {
    if (t >= c[0] && t < c[0] + step) return c;
    const d = Math.min(Math.abs(t - c[0]), Math.abs(t - (c[0] + step)));
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return bestD <= 2 * step ? best : null;
}

/**
 * The market at a moment: the typical price of the candle it falls in. A pool prints no candle in a minute
 * without trades, so otherwise the last close before it (the price stood there) within `maxGapSec`, else the
 * next open within it. Null when the pool was silent for longer.
 */
export function marketAt(candles: Candle[], atMs: number, maxGapSec = 6 * 3600): number | null {
  const c = candleAt(candles, atMs);
  const step = candleSeconds(candles);
  const t = atMs / 1000;
  if (c && t >= c[0] && t < c[0] + step) return typical(c);
  let before: Candle | null = null;
  let after: Candle | null = null;
  for (const k of candles) {
    if (k[0] + step <= t && (!before || k[0] > before[0])) before = k;
    if (k[0] > t && (!after || k[0] < after[0])) after = k;
  }
  if (before && t - (before[0] + step) <= maxGapSec) return before[4];
  if (after && after[0] - t <= maxGapSec) return after[1];
  return null;
}

/** USD-volume-weighted average price of the candles in [fromMs, toMs]: Σ vol / Σ (vol / price). */
export function vwapOf(candles: Candle[], fromMs: number, toMs: number): { vwap: number | null; volumeUsd: number } {
  const step = candleSeconds(candles);
  let vol = 0;
  let qty = 0;
  for (const c of candles) {
    const start = c[0] * 1000;
    const end = (c[0] + step) * 1000;
    if (end <= fromMs || start > toMs) continue;
    const p = typical(c);
    if (!(p > 0) || !(c[5] > 0)) continue;
    vol += c[5];
    qty += c[5] / p;
  }
  return { vwap: qty > 0 ? vol / qty : null, volumeUsd: vol };
}

export function buildReport(fillsIn: Fill[], candles: Candle[]): Report | null {
  const fills = fillsIn.filter((f) => f.sold > 0 && f.receivedUsd > 0).sort((a, b) => a.at - b.at);
  if (!fills.length) return null;
  const rows: FillRow[] = fills.map((f) => {
    const market = marketAt(candles, f.at);
    const price = f.receivedUsd / f.sold;
    return { ...f, price, market, slip: market ? 1 - price / market : null };
  });
  const totalSold = fills.reduce((a, f) => a + f.sold, 0);
  const receivedUsd = fills.reduce((a, f) => a + f.receivedUsd, 0);
  const firstAt = fills[0].at;
  const lastAt = fills[fills.length - 1].at;
  const first = candleAt(candles, firstAt);
  const last = candleAt(candles, lastAt);
  const arrivalPrice = first ? first[1] : null;
  const endPrice = last ? last[4] : null;
  const markedRows = rows.filter((r) => r.market !== null);
  const markedSold = markedRows.reduce((a, r) => a + r.sold, 0);
  const markedReceived = markedRows.reduce((a, r) => a + r.receivedUsd, 0);
  const marketValue = markedRows.length ? markedRows.reduce((a, r) => a + r.sold * (r.market as number), 0) : null;
  const { vwap, volumeUsd } = vwapOf(candles, firstAt, lastAt);
  const avgPrice = receivedUsd / totalSold;
  const impact = marketValue ? 1 - markedReceived / marketValue : null;
  return {
    fills: rows,
    totalSold,
    receivedUsd,
    avgPrice,
    firstAt,
    lastAt,
    arrivalPrice,
    endPrice,
    vwap,
    shortfall: arrivalPrice ? 1 - receivedUsd / (totalSold * arrivalPrice) : null,
    impact,
    timing: marketValue && arrivalPrice ? marketValue / (markedSold * arrivalPrice) - 1 : null,
    marked: markedRows.length,
    vsVwap: vwap ? avgPrice / vwap - 1 : null,
    participation: volumeUsd > 0 ? receivedUsd / volumeUsd : null,
    windowVolumeUsd: volumeUsd > 0 ? volumeUsd : null,
    grade: gradeFor(impact),
  };
}

/** Candle size and count that cover a window with some margin: 5-minute candles up to ~3 days, else hourly. */
export function candlePlan(firstMs: number, lastMs: number): { timeframe: "minute" | "hour"; aggregate: number; limit: number; beforeSec: number } {
  const span = Math.max(0, lastMs - firstMs) / 1000;
  const minute = span <= 70 * 3600;
  const step = minute ? 300 : 3600;
  const limit = Math.min(1000, Math.ceil(span / step) + 8);
  return { timeframe: minute ? "minute" : "hour", aggregate: minute ? 5 : 1, limit, beforeSec: Math.ceil(lastMs / 1000) + 2 * step };
}
