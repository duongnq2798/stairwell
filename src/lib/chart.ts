/**
 * Geometry for the stairwell chart (pure, unit-tested). Coordinates are fractions of the plot box:
 * x = 0 is now, x = 1 is the end of the time axis; y = 0 is the top (the position's full screen value), y = 1 is zero.
 *
 * The staircase is the value you still hold at today's price: each step down is one slice sold.
 * The fog is that remaining value at the 90% price band (no-trend estimate from hourly volatility),
 * so it is widest mid-way and closes as the position runs out.
 */
import { Z90 } from "./plan";

export interface StairsInput {
  slices: number;
  gapHours: number;
  durationHours: number;
}

export interface StairsGeometry {
  /** Hours the x axis spans. */
  tMax: number;
  /** Staircase polyline. */
  stairs: Array<[number, number]>;
  /** Fog polygon (upper edge left→right, then lower edge right→left); empty without volatility. */
  fog: Array<[number, number]>;
  /** x of each sale. */
  sales: number[];
}

export function stairsGeometry(o: StairsInput, sigmaHourly: number | null, samples = 96): StairsGeometry {
  const n = Math.max(1, o.slices);
  const tMax = n === 1 ? 1 : o.durationHours + Math.max(o.gapHours, o.durationHours * 0.04);
  const x = (t: number) => t / tMax;
  // y for "held after k sales" = 1 − (n − k)/n = k/n.
  const stairs: Array<[number, number]> = [[0, 0]];
  const sales: number[] = [];
  for (let k = 1; k <= n; k++) {
    const t = (k - 1) * o.gapHours;
    const xi = x(t);
    sales.push(xi);
    stairs.push([xi, (k - 1) / n], [xi, k / n]);
  }
  stairs.push([1, 1]);

  const fog: Array<[number, number]> = [];
  if (sigmaHourly !== null && sigmaHourly > 0 && n > 1) {
    const upper: Array<[number, number]> = [];
    const lower: Array<[number, number]> = [];
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) * tMax;
      // Sales completed by time t (a sale at exactly t counts), then held share at today's price.
      const done = Math.min(n, Math.floor(t / (o.gapHours || Infinity) + 1e-9) + 1);
      const held = (n - done) / n;
      const s = sigmaHourly * Math.sqrt(t);
      const hi = held * Math.exp(Z90 * s);
      const lo = held * Math.exp(-Z90 * s);
      upper.push([x(t), 1 - hi]);
      lower.push([x(t), 1 - lo]);
    }
    fog.push(...upper, ...lower.reverse());
  }
  return { tMax, stairs, fog, sales };
}

/** Clamp y into the plot (the fog above the full value is cut at the top edge). */
export function clampY(points: Array<[number, number]>, min = -0.08): Array<[number, number]> {
  return points.map(([a, b]) => [a, Math.max(min, Math.min(1, b))]);
}

export function toPath(points: Array<[number, number]>, w: number, h: number, close = false): string {
  if (!points.length) return "";
  const d = points.map(([a, b], i) => `${i ? "L" : "M"}${(a * w).toFixed(2)} ${(b * h).toFixed(2)}`).join(" ");
  return close ? `${d} Z` : d;
}

/** Nice round ticks for a time axis in hours. */
export function timeTicks(tMax: number): number[] {
  const steps = [5 / 60, 0.25, 0.5, 1, 2, 3, 6, 12, 24, 48, 72, 168, 336];
  const step = steps.find((s) => tMax / s <= 5) ?? 720;
  const out: number[] = [];
  for (let t = 0; t <= tMax + 1e-9; t += step) out.push(t);
  return out;
}

/** Bar heights for the daily volume strip: fraction of the tallest day. */
export function barHeights(values: number[]): number[] {
  const max = Math.max(0, ...values);
  return values.map((v) => (max > 0 ? v / max : 0));
}
