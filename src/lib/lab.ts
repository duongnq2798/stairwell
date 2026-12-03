/**
 * Risk lab: pure maths over a plan that was already built (no I/O, unit-tested).
 *
 *  - The impact curve is measured, not modelled: each quoted option gives one point (step size → share of
 *    the CoinGecko value that Jupiter returns). Sizes between two quotes are interpolated in log size.
 *  - Timing risk is the variance of the sum of each step's proceeds when hourly log returns have SD σ and no
 *    trend: Var = σ²·Σᵢ Σⱼ aᵢ aⱼ min(tᵢ, tⱼ). For equal steps this is the closed form in plan.ts.
 *  - The Monte Carlo resamples real hourly CoinGecko returns in 24-hour blocks (keeps calm and wild days
 *    together), with the window's own trend removed unless asked to keep it.
 */
import { feesUsd, MIN_GAP_HOURS } from "./plan";
import type { PlanOption } from "./types";

export type Shape = "even" | "front";

/** One measured point of the impact curve: a step of `sizeUsd` (at the CoinGecko price) returns `keep` of it. */
export interface CurvePoint {
  sizeUsd: number;
  keep: number;
}

export function impactCurve(options: Pick<PlanOption, "sliceUsd" | "sliceOutUsd">[]): CurvePoint[] {
  return options
    .filter((o) => o.sliceOutUsd !== null && o.sliceUsd > 0)
    .map((o) => ({ sizeUsd: o.sliceUsd, keep: (o.sliceOutUsd as number) / o.sliceUsd }))
    .sort((a, b) => a.sizeUsd - b.sizeUsd);
}

/**
 * Share kept by a step of `sizeUsd`, linear in log size between the two nearest quotes. Outside the quoted
 * range the nearest quote is used (for steps smaller than the smallest quote that slightly understates what
 * they keep). Null without quotes.
 */
export function keepAt(curve: CurvePoint[], sizeUsd: number): number | null {
  if (!curve.length || !(sizeUsd > 0)) return null;
  if (sizeUsd <= curve[0].sizeUsd) return curve[0].keep;
  const last = curve[curve.length - 1];
  if (sizeUsd >= last.sizeUsd) return last.keep;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1];
    const b = curve[i];
    if (sizeUsd <= b.sizeUsd) {
      const f = (Math.log(sizeUsd) - Math.log(a.sizeUsd)) / (Math.log(b.sizeUsd) - Math.log(a.sizeUsd));
      return a.keep + f * (b.keep - a.keep);
    }
  }
  return last.keep;
}

/** Step weights summing to 1. "front" sells the first step three times the size of the last, shrinking evenly in ratio. */
export function weights(n: number, shape: Shape): number[] {
  if (n <= 1) return [1];
  if (shape === "even") return Array.from({ length: n }, () => 1 / n);
  const q = Math.pow(1 / 3, 1 / (n - 1));
  const raw = Array.from({ length: n }, (_, i) => Math.pow(q, i));
  const s = raw.reduce((a, b) => a + b, 0);
  return raw.map((x) => x / s);
}

export interface Step {
  /** Hours from now. The first step sells now. */
  t: number;
  sizeUsd: number;
  outUsd: number;
}

export interface Schedule {
  n: number;
  shape: Shape;
  steps: Step[];
  durationHours: number;
  feesUsd: number;
  /** Σ step proceeds − fees, if the price holds. */
  proceedsUsd: number;
  costUsd: number;
  /** SD of proceeds in USD from price moves alone (no trend). */
  riskSdUsd: number;
  /** True when some step size falls between quotes (its proceeds are interpolated). */
  interpolated: boolean;
}

/**
 * The schedule for `n` steps of the given shape. After each step the wait is long enough that the step was at
 * most `participation` of what trades meanwhile on a typical day (the same pace rule as the main plan).
 */
export function schedule(args: {
  n: number;
  shape: Shape;
  screenUsd: number;
  curve: CurvePoint[];
  typicalDayUsd: number | null;
  participation: number;
  sigmaHourly: number | null;
  solPriceUsd: number | null;
}): Schedule | null {
  const { n, shape, screenUsd, curve, typicalDayUsd, participation, sigmaHourly, solPriceUsd } = args;
  const w = weights(n, shape);
  const perHour = typicalDayUsd && typicalDayUsd > 0 ? typicalDayUsd / 24 : null;
  const steps: Step[] = [];
  let t = 0;
  let interpolated = false;
  for (let i = 0; i < n; i++) {
    const sizeUsd = screenUsd * w[i];
    const keep = keepAt(curve, sizeUsd);
    if (keep === null) return null;
    if (!curve.some((c) => Math.abs(c.sizeUsd - sizeUsd) / c.sizeUsd < 1e-6)) interpolated = true;
    steps.push({ t, sizeUsd, outUsd: sizeUsd * keep });
    const gap = perHour && participation > 0 ? Math.max(MIN_GAP_HOURS, sizeUsd / (participation * perHour)) : MIN_GAP_HOURS;
    if (i < n - 1) t += gap;
  }
  const fees = feesUsd(n, solPriceUsd);
  const gross = steps.reduce((a, s) => a + s.outUsd, 0);
  const proceedsUsd = gross - fees;
  return {
    n,
    shape,
    steps,
    durationHours: t,
    feesUsd: fees,
    proceedsUsd,
    costUsd: screenUsd - proceedsUsd,
    riskSdUsd: sigmaHourly === null ? 0 : proceedsSd(steps, sigmaHourly),
    interpolated,
  };
}

/** SD of Σ outᵢ·e^{X(tᵢ)} to first order, X a driftless walk with hourly SD σ: σ·√(Σᵢ Σⱼ outᵢ outⱼ min(tᵢ,tⱼ)). */
export function proceedsSd(steps: Step[], sigmaH: number): number {
  let v = 0;
  for (let i = 0; i < steps.length; i++) {
    for (let j = 0; j < steps.length; j++) v += steps[i].outUsd * steps[j].outUsd * Math.min(steps[i].t, steps[j].t);
  }
  return sigmaH * Math.sqrt(Math.max(0, v));
}

/** Points on the lower-left edge: no other point is both cheaper and less risky. Input order is kept. */
export function frontier<T extends { costUsd: number; riskSdUsd: number }>(points: T[]): T[] {
  return points.filter((p) => !points.some((q) => q !== p && q.costUsd <= p.costUsd && q.riskSdUsd <= p.riskSdUsd && (q.costUsd < p.costUsd || q.riskSdUsd < p.riskSdUsd)));
}

/** What the schedule pays if the price moves by `move` (e.g. −0.3) in a straight line (in log) over the walk. */
export function underMove(s: Schedule, move: number): number {
  if (move <= -1) return -s.feesUsd;
  const T = s.durationHours;
  const g = Math.log(1 + move);
  return s.steps.reduce((a, st) => a + st.outUsd * Math.exp(T > 0 ? (g * st.t) / T : 0), 0) - s.feesUsd;
}

/** Deterministic PRNG (mulberry32), so a plan's simulation is the same for everyone who opens it. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface Simulation {
  paths: number;
  /** Final proceeds percentiles (USD). */
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
  /** Share of paths that paid less than `benchmarkUsd` (the jump). */
  belowBenchmark: number | null;
  /** Fan over time: hours, and p5/p50/p95 of what the position is worth then (USDC received + rest at that price). */
  fan: Array<{ t: number; p5: number; p50: number; p95: number }>;
  /** Final proceeds histogram: bucket lower edges and counts. */
  hist: { edges: number[]; counts: number[] };
}

/**
 * Block-bootstrap Monte Carlo over real hourly log returns. Each path strings together random 24-hour blocks
 * of history until it covers the schedule; step i sells at the price reached at its hour.
 */
export function simulate(args: {
  s: Schedule;
  returns: number[];
  paths?: number;
  keepTrend?: boolean;
  seed: number;
  benchmarkUsd: number | null;
  screenUsd: number;
  block?: number;
  fanPoints?: number;
}): Simulation | null {
  const { s, returns, seed, benchmarkUsd, screenUsd } = args;
  const paths = args.paths ?? 2000;
  const block = args.block ?? 24;
  const fanPoints = args.fanPoints ?? 40;
  const H = Math.ceil(s.durationHours) + 1;
  if (returns.length < block * 2 || s.n <= 1) return null;
  const mean = args.keepTrend ? 0 : returns.reduce((a, b) => a + b, 0) / returns.length;
  const r = returns.map((x) => x - mean);
  const rand = rng(seed);
  const finals: number[] = [];
  const fanT = Array.from({ length: fanPoints }, (_, k) => (s.durationHours * k) / (fanPoints - 1));
  const fanVals: number[][] = fanT.map(() => []);
  const logp = new Float64Array(H + 1);
  for (let p = 0; p < paths; p++) {
    // Build a log-price path, hour by hour, from random blocks.
    logp[0] = 0;
    let h = 0;
    while (h < H) {
      const start = Math.floor(rand() * (r.length - block));
      for (let k = 0; k < block && h < H; k++, h++) logp[h + 1] = logp[h] + r[start + k];
    }
    const priceAt = (t: number) => {
      const i = Math.floor(t);
      const f = t - i;
      return Math.exp(logp[Math.min(i, H)] * (1 - f) + logp[Math.min(i + 1, H)] * f);
    };
    let total = -s.feesUsd;
    for (const st of s.steps) total += st.outUsd * priceAt(st.t);
    finals.push(total);
    // Worth at time t: proceeds of steps already sold + the unsold size at that time's price (kept share of the next step size).
    for (let k = 0; k < fanT.length; k++) {
      const t = fanT[k];
      const pr = priceAt(t);
      let w = 0;
      for (const st of s.steps) w += st.t <= t + 1e-9 ? st.outUsd * priceAt(st.t) : st.outUsd * pr;
      fanVals[k].push(w);
    }
  }
  finals.sort((a, b) => a - b);
  const q = (arr: number[], x: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(x * (arr.length - 1))))];
  const fan = fanT.map((t, k) => {
    const v = fanVals[k].sort((a, b) => a - b);
    return { t, p5: q(v, 0.05), p50: q(v, 0.5), p95: q(v, 0.95) };
  });
  const lo = Math.min(finals[0], benchmarkUsd ?? finals[0]);
  const hi = Math.max(finals[finals.length - 1], screenUsd);
  const bins = 28;
  const width = (hi - lo) / bins || 1;
  const counts = new Array(bins).fill(0);
  for (const f of finals) counts[Math.min(bins - 1, Math.floor((f - lo) / width))]++;
  return {
    paths,
    p5: q(finals, 0.05),
    p25: q(finals, 0.25),
    p50: q(finals, 0.5),
    p75: q(finals, 0.75),
    p95: q(finals, 0.95),
    belowBenchmark: benchmarkUsd === null ? null : finals.filter((f) => f < benchmarkUsd).length / finals.length,
    fan,
    hist: { edges: counts.map((_, i) => lo + i * width), counts },
  };
}

/** Hourly log returns from an hourly price series. */
export function logReturns(prices: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i++) if (prices[i] > 0 && prices[i - 1] > 0) out.push(Math.log(prices[i] / prices[i - 1]));
  return out;
}
