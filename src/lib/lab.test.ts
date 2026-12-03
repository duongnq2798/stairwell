import { describe, expect, it } from "vitest";
import { frontier, impactCurve, keepAt, logReturns, proceedsSd, rng, schedule, seedFrom, simulate, underMove, weights } from "./lab";
import { averagePriceSd, gapHours } from "./plan";

const curve = impactCurve([
  { sliceUsd: 100_000, sliceOutUsd: 60_000 },
  { sliceUsd: 50_000, sliceOutUsd: 45_000 },
  { sliceUsd: 12_500, sliceOutUsd: 12_400 },
  { sliceUsd: 25_000, sliceOutUsd: null },
]);

describe("impact curve", () => {
  it("keeps quoted points, sorted, and skips missing quotes", () => {
    expect(curve.map((c) => c.sizeUsd)).toEqual([12_500, 50_000, 100_000]);
    expect(keepAt(curve, 50_000)).toBeCloseTo(0.9);
  });
  it("interpolates in log size and clamps outside", () => {
    // 25k is halfway (in log) between 12.5k and 50k.
    expect(keepAt(curve, 25_000)).toBeCloseTo((0.992 + 0.9) / 2, 6);
    expect(keepAt(curve, 1_000)).toBeCloseTo(0.992);
    expect(keepAt(curve, 1e9)).toBeCloseTo(0.6);
    expect(keepAt([], 10)).toBeNull();
  });
});

describe("weights", () => {
  it("sum to one; front-loaded first is 3× last", () => {
    for (const n of [2, 5, 16]) {
      const f = weights(n, "front");
      expect(f.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
      expect(f[0] / f[n - 1]).toBeCloseTo(3);
      expect(weights(n, "even").every((x) => Math.abs(x - 1 / n) < 1e-12)).toBe(true);
    }
    expect(weights(1, "front")).toEqual([1]);
  });
});

describe("schedule", () => {
  const base = { screenUsd: 100_000, curve, typicalDayUsd: 240_000, participation: 0.1, sigmaHourly: 0.01, solPriceUsd: null };
  it("even steps match the main planner's pace and closed-form risk", () => {
    const s = schedule({ ...base, n: 8, shape: "even" })!;
    const gap = gapHours(12_500, 240_000, 0.1);
    expect(s.steps[1].t).toBeCloseTo(gap);
    expect(s.durationHours).toBeCloseTo(7 * gap);
    // Equal outs: SD of the sum = proceeds × closed-form SD of the average price.
    expect(s.riskSdUsd).toBeCloseTo(s.proceedsUsd * averagePriceSd(0.01, gap, 8), 6);
    expect(s.interpolated).toBe(false);
  });
  it("front-loading finishes sooner but sells bigger first steps", () => {
    const even = schedule({ ...base, n: 8, shape: "even" })!;
    const front = schedule({ ...base, n: 8, shape: "front" })!;
    expect(front.steps[0].sizeUsd).toBeGreaterThan(even.steps[0].sizeUsd);
    expect(front.interpolated).toBe(true);
    expect(front.riskSdUsd).toBeLessThan(even.riskSdUsd);
  });
  it("one step has no timing risk", () => {
    const s = schedule({ ...base, n: 1, shape: "even" })!;
    expect(s.riskSdUsd).toBe(0);
    expect(s.proceedsUsd).toBeCloseTo(60_000);
  });
});

describe("proceedsSd", () => {
  it("equals a brute-force covariance sum", () => {
    const steps = [
      { t: 0, sizeUsd: 1, outUsd: 3 },
      { t: 2, sizeUsd: 1, outUsd: 2 },
      { t: 5, sizeUsd: 1, outUsd: 1 },
    ];
    // Σ outᵢ outⱼ min(tᵢ,tⱼ) = 2·2·2 + 2·(2·1·2) + 1·1·5 = 8 + 8 + 5 = 21
    expect(proceedsSd(steps, 0.1)).toBeCloseTo(0.1 * Math.sqrt(21));
  });
});

describe("frontier", () => {
  it("drops points beaten on both cost and risk", () => {
    const pts = [
      { id: "a", costUsd: 10, riskSdUsd: 5 },
      { id: "b", costUsd: 8, riskSdUsd: 6 },
      { id: "c", costUsd: 12, riskSdUsd: 6 },
      { id: "d", costUsd: 20, riskSdUsd: 0 },
    ];
    expect(frontier(pts).map((p) => p.id)).toEqual(["a", "b", "d"]);
  });
});

describe("underMove", () => {
  const s = schedule({ screenUsd: 100_000, curve, typicalDayUsd: 240_000, participation: 0.1, sigmaHourly: 0.01, solPriceUsd: null, n: 4, shape: "even" })!;
  it("is the hold value at zero move and falls with the price", () => {
    expect(underMove(s, 0)).toBeCloseTo(s.proceedsUsd);
    expect(underMove(s, -0.3)).toBeLessThan(s.proceedsUsd);
    // The first step sells now, the last at the full move.
    const out = s.steps[0].outUsd;
    expect(underMove(s, -0.5)).toBeCloseTo(out * (1 + Math.pow(0.5, 1 / 3) + Math.pow(0.5, 2 / 3) + 0.5));
  });
});

describe("simulate", () => {
  const s = schedule({ screenUsd: 100_000, curve, typicalDayUsd: 240_000, participation: 0.1, sigmaHourly: 0.01, solPriceUsd: null, n: 8, shape: "even" })!;
  const returns = Array.from({ length: 24 * 60 }, (_, i) => 0.01 * Math.sin(i * 1.7) + 0.002);
  it("is deterministic for a seed and ordered", () => {
    const a = simulate({ s, returns, seed: 7, benchmarkUsd: 60_000, screenUsd: 100_000, paths: 400 })!;
    const b = simulate({ s, returns, seed: 7, benchmarkUsd: 60_000, screenUsd: 100_000, paths: 400 })!;
    expect(a.p50).toBe(b.p50);
    expect(a.p5).toBeLessThanOrEqual(a.p50);
    expect(a.p50).toBeLessThanOrEqual(a.p95);
    expect(a.hist.counts.reduce((x, y) => x + y, 0)).toBe(400);
    expect(a.fan[0].p50).toBeCloseTo(s.steps.reduce((x, st) => x + st.outUsd, 0), 6);
  });
  it("removes the trend unless asked", () => {
    const flat = simulate({ s, returns, seed: 1, benchmarkUsd: null, screenUsd: 100_000, paths: 400 })!;
    const trend = simulate({ s, returns, seed: 1, benchmarkUsd: null, screenUsd: 100_000, paths: 400, keepTrend: true })!;
    expect(trend.p50).toBeGreaterThan(flat.p50);
  });
  it("needs history and more than one step", () => {
    expect(simulate({ s, returns: [0.01, 0.02], seed: 1, benchmarkUsd: null, screenUsd: 1 })).toBeNull();
  });
});

describe("helpers", () => {
  it("rng is in [0,1) and seeds differ", () => {
    const r = rng(seedFrom("x"));
    for (let i = 0; i < 100; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(seedFrom("a")).not.toBe(seedFrom("b"));
    expect(logReturns([1, 2, 0, 4])).toEqual([Math.log(2)]);
  });
});
