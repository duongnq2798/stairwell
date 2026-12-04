/**
 * Pure planner math (no I/O, unit-tested). Every input is a measured number:
 *  - slice proceeds come from live Jupiter quotes for that exact slice size;
 *  - the pace comes from CoinGecko daily DEX volume and the participation cap the user picks;
 *  - timing risk comes from CoinGecko hourly price history.
 * The only modelling choices are named here and on /method.
 */
import type { PlanOption, ReplayStats } from "./types";

/** Slice counts we quote, doubling. A plan with slices smaller than MIN_SLICE_USD is not offered. */
export const SLICE_LADDER = [1, 2, 4, 8, 16, 32, 64, 128, 256] as const;
export const MIN_SLICE_USD = 20;
export const MAX_OPTIONS = 8;
/** The most steps any plan offers (the ladder is cut at MAX_OPTIONS entries). Copy on / and /method uses this. */
export const MAX_SLICES = SLICE_LADDER[MAX_OPTIONS - 1];
/** Never plan two slices closer than this: gives arbitrage time to refill the pools between slices. */
export const MIN_GAP_HOURS = 5 / 60;
/** Per-slice network cost we charge: base fee + the priority-fee ceiling the swap builder allows (lamports). */
export const BASE_FEE_LAMPORTS = 5_000;
export const PRIORITY_CAP_LAMPORTS = 200_000;
export const DEFAULT_PARTICIPATION = 0.1;
export const PARTICIPATION_CHOICES = [0.05, 0.1, 0.2] as const;

/** Our pick: the fewest slices whose proceeds are within this share of the screen value of the best quote we found. */
export const KNEE_TOLERANCE = 0.005;
/** Z for a two-sided 90% band. */
export const Z90 = 1.645;

export function sliceCounts(screenUsd: number): number[] {
  if (!(screenUsd > 0)) return [1];
  return SLICE_LADDER.filter((n) => n === 1 || screenUsd / n >= MIN_SLICE_USD).slice(0, MAX_OPTIONS);
}

/** Raw amount of one slice (floor). The last slice also takes the remainder. */
export function sliceRaw(amountRaw: string, n: number): string {
  return (BigInt(amountRaw) / BigInt(n)).toString();
}

/** Proceeds of `n` slices when one slice of `sliceRawAmt` returns `sliceOut`, scaled for the remainder. */
export function totalFromSlice(sliceOut: number, sliceRawAmt: string, amountRaw: string): number {
  const s = Number(sliceRawAmt);
  if (!(s > 0)) return 0;
  return sliceOut * (Number(amountRaw) / s);
}

export function feesUsd(n: number, solPriceUsd: number | null): number {
  if (!solPriceUsd) return 0;
  return (n * (BASE_FEE_LAMPORTS + PRIORITY_CAP_LAMPORTS) * solPriceUsd) / 1e9;
}

/**
 * Hours between slices so that each slice is at most `participation` of the volume that trades in that gap,
 * at a typical day's pace (spread evenly over 24 h). Never below MIN_GAP_HOURS.
 */
export function gapHours(sliceUsd: number, typicalDayUsd: number | null, participation: number): number {
  if (!typicalDayUsd || typicalDayUsd <= 0 || participation <= 0) return MIN_GAP_HOURS;
  const perHour = typicalDayUsd / 24;
  return Math.max(MIN_GAP_HOURS, sliceUsd / (participation * perHour));
}

/** Slice size as a share of the volume that trades during one gap. */
export function participationOf(sliceUsd: number, gapH: number, typicalDayUsd: number | null): number | null {
  if (!typicalDayUsd || typicalDayUsd <= 0) return null;
  return sliceUsd / ((typicalDayUsd / 24) * gapH);
}

/**
 * Standard deviation (log) of the average price of `n` equal slices sold `gapH` hours apart, when hourly
 * log returns have standard deviation `sigmaH` and no trend: σ·√(Δ·(n−1)(2n−1)/(6n)). The first slice is
 * sold at today's quote, so a single sale has no timing risk.
 */
export function averagePriceSd(sigmaH: number, gapH: number, n: number): number {
  if (n <= 1) return 0;
  return sigmaH * Math.sqrt((gapH * (n - 1) * (2 * n - 1)) / (6 * n));
}

/** Standard deviation of hourly log returns. Null with fewer than 24 returns. */
export function hourlySigma(prices: number[]): number | null {
  const r: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i] > 0 && prices[i - 1] > 0) r.push(Math.log(prices[i] / prices[i - 1]));
  }
  if (r.length < 24) return null;
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v);
}

/** Price at a fractional hour index, linear between hourly points. */
function at(prices: number[], x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  if (i >= prices.length - 1) return prices[prices.length - 1];
  return prices[i] * (1 - f) + prices[i + 1] * f;
}

/**
 * Replays the schedule over an hourly price series: for every start hour that leaves room for the whole
 * schedule, the average sale price of the `n` slices divided by the price at the start. Null when fewer
 * than 24 starts fit (not enough history for a schedule that long). `breakEven` is the factor below which
 * the plan would have paid less than selling at once; `belowBreakEven` is the share of starts that did.
 */
export function replaySchedule(prices: number[], gapH: number, n: number, breakEven: number | null = null): ReplayStats | null {
  if (n <= 1) return null;
  const span = (n - 1) * gapH;
  const last = Math.floor(prices.length - 1 - span);
  if (last < 23) return null;
  const factors: number[] = [];
  for (let s = 0; s <= last; s++) {
    const p0 = prices[s];
    if (!(p0 > 0)) continue;
    let sum = 0;
    for (let k = 0; k < n; k++) sum += at(prices, s + k * gapH);
    factors.push(sum / n / p0);
  }
  if (factors.length < 24) return null;
  factors.sort((a, b) => a - b);
  const q = (p: number) => factors[Math.min(factors.length - 1, Math.max(0, Math.round(p * (factors.length - 1))))];
  return {
    starts: factors.length,
    worst: factors[0],
    p5: q(0.05),
    median: q(0.5),
    p95: q(0.95),
    best: factors[factors.length - 1],
    belowBreakEven: breakEven === null ? null : factors.filter((f) => f < breakEven).length / factors.length,
  };
}

/** Resamples [ms, price] points to a regular hourly grid (linear), oldest first. */
export function toHourly(points: Array<[number, number]>): number[] {
  const pts = points.filter((p) => p[1] > 0).sort((a, b) => a[0] - b[0]);
  if (pts.length < 2) return pts.map((p) => p[1]);
  const H = 3_600_000;
  const out: number[] = [];
  let j = 0;
  for (let t = pts[0][0]; t <= pts[pts.length - 1][0]; t += H) {
    while (j < pts.length - 2 && pts[j + 1][0] < t) j++;
    const [t0, p0] = pts[j];
    const [t1, p1] = pts[j + 1];
    const f = t1 === t0 ? 0 : Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    out.push(p0 + (p1 - p0) * f);
  }
  return out;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Sums several pools' daily candles by UTC day and drops the day in progress.
 * Each candle is [unix s, o, h, l, c, volume USD].
 */
export function sumDailyVolume(
  pools: Array<Array<[number, number, number, number, number, number]>>,
  nowMs: number,
): Array<{ t: number; usd: number }> {
  const todayStart = Math.floor(nowMs / 86_400_000) * 86_400;
  const byDay = new Map<number, number>();
  for (const rows of pools) {
    for (const r of rows) {
      const t = Math.floor(r[0] / 86_400) * 86_400;
      if (t >= todayStart) continue;
      byDay.set(t, (byDay.get(t) ?? 0) + (Number.isFinite(r[5]) ? r[5] : 0));
    }
  }
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([t, usd]) => ({ t, usd }));
}

/** Picks pools by 24 h volume until they carry `target` of the token's 24 h volume (max `max` pools). */
export function choosePools<T extends { volume24hUsd: number | null }>(pools: T[], tokenVolume24h: number | null, target = 0.9, max = 3): T[] {
  const sorted = pools.filter((p) => (p.volume24hUsd ?? 0) > 0).sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0));
  const total = tokenVolume24h && tokenVolume24h > 0 ? tokenVolume24h : sorted.reduce((a, p) => a + (p.volume24hUsd ?? 0), 0);
  const out: T[] = [];
  let sum = 0;
  for (const p of sorted) {
    if (out.length >= max) break;
    out.push(p);
    sum += p.volume24hUsd ?? 0;
    if (total > 0 && sum / total >= target) break;
  }
  return out;
}

/**
 * Our pick (a rule, not advice): among plans with more than one slice, the fewest slices whose proceeds are
 * within KNEE_TOLERANCE of the screen value of the best proceeds we were quoted. More slices than that add
 * transactions to sign for little gain.
 */
export function pickOption(options: PlanOption[], screenUsd: number): number | null {
  const multi = options.filter((o) => o.slices > 1 && o.proceedsUsd !== null);
  if (!multi.length) return null;
  const best = Math.max(...multi.map((o) => o.proceedsUsd!));
  const tol = Math.max(1, KNEE_TOLERANCE * screenUsd);
  return multi.filter((o) => o.proceedsUsd! >= best - tol).sort((a, b) => a.slices - b.slices)[0].slices;
}

/** Plan proceeds factor at which the plan pays the same as selling at once. */
export function breakEvenFactor(onceUsd: number | null, planUsd: number | null): number | null {
  if (onceUsd === null || planUsd === null || !(planUsd > 0)) return null;
  return onceUsd / planUsd;
}

/** P(average-price factor < f) for a no-trend lognormal with log sd `sd`. */
export function chanceBelow(f: number, sd: number): number {
  if (!(f > 0)) return 0;
  if (sd <= 0) return f > 1 ? 1 : 0;
  return normCdf(Math.log(f) / sd);
}

function normCdf(x: number): number {
  // Abramowitz–Stegun 7.1.26 on erf, |error| < 1.5e-7.
  const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-((x / Math.SQRT2) ** 2));
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

export interface Verdict {
  kind: "jump" | "close" | "stairs" | "no-jump" | "no-route";
  title: string;
  detail: string;
}

/** Below this saving (share of screen value) a staircase is never worth the extra transactions. */
export const CLOSE_CALL_FLOOR = 0.0025;

/**
 * Plain-language verdict (our rule, stated on /method):
 *  - stairs: the plan's saving is at least one standard deviation of its proceeds over the schedule;
 *  - close:  the saving is smaller than that swing but above 0.25% of the screen value;
 *  - jump:   otherwise, selling at once is fine.
 */
export function verdictFor(options: PlanOption[], pickSlices: number | null, screenUsd: number, fmt: (n: number) => string): Verdict {
  const one = options.find((o) => o.slices === 1);
  const quoted = options.filter((o) => o.proceedsUsd !== null);
  if (!quoted.length) {
    return { kind: "no-route", title: "No way down right now", detail: "Jupiter found no route to USDC for any slice size we tried." };
  }
  const pick = options.find((o) => o.slices === pickSlices && o.proceedsUsd !== null) ?? null;
  if (!one || one.proceedsUsd === null) {
    const best = pick ?? quoted[quoted.length - 1];
    return {
      kind: "no-jump",
      title: "You can't jump. Take the stairs",
      detail: `Jupiter has no route for the whole position at once. In ${best.slices} steps it pays about ${fmt(best.proceedsUsd!)}.`,
    };
  }
  const jumpCost = screenUsd - one.proceedsUsd;
  const jumpTitle = jumpCost > 0 ? `Jump. Selling at once costs about ${fmt(jumpCost)}` : "Jump. Selling at once costs nothing extra";
  if (!pick) return { kind: "jump", title: jumpTitle, detail: "The position is too small to split into sales worth their network fees." };
  const saving = pick.proceedsUsd! - one.proceedsUsd;
  const swing = pick.riskSd === null ? null : pick.proceedsUsd! * pick.riskSd;
  if (saving <= 0 || saving < CLOSE_CALL_FLOOR * screenUsd) {
    return {
      kind: "jump",
      title: jumpTitle,
      detail: saving > 0 ? `The stairs would save only ${fmt(saving)}, not worth ${pick.slices} transactions.` : "Selling in pieces wouldn't pay more: the market can take this size in one sale.",
    };
  }
  if (swing !== null && saving < swing) {
    return {
      kind: "close",
      title: `Close call: the stairs save about ${fmt(saving)}`,
      detail: `But over the ${duration(pick.durationHours)} it takes, the price usually moves by about ${fmt(swing)}, more than the saving. Selling at once removes that risk.`,
    };
  }
  return {
    kind: "stairs",
    title: `Take the stairs: ${pick.slices} steps save about ${fmt(saving)}`,
    detail: `Selling it all now pays ${fmt(one.proceedsUsd)}. Selling it in ${pick.slices} smaller pieces over ${duration(pick.durationHours)} pays about ${fmt(pick.proceedsUsd!)}, if the price holds while you sell.`,
  };
}

/** Human duration: "now", "35 min", "6 h", "2.5 days". */
export function duration(hours: number): string {
  if (hours <= 0) return "now";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
  const d = hours / 24;
  return `${d < 10 ? Math.round(d * 10) / 10 : Math.round(d)} days`;
}
