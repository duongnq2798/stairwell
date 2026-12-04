import { describe, expect, it } from "vitest";
import {
  averagePriceSd,
  breakEvenFactor,
  chanceBelow,
  choosePools,
  duration,
  feesUsd,
  gapHours,
  hourlySigma,
  median,
  MAX_SLICES,
  MIN_GAP_HOURS,
  participationOf,
  pickOption,
  replaySchedule,
  sliceCounts,
  sliceRaw,
  sumDailyVolume,
  toHourly,
  totalFromSlice,
  verdictFor,
} from "./plan";
import type { PlanOption } from "./types";

const fmt = (n: number) => `$${Math.round(n)}`;

function opt(p: Partial<PlanOption> & { slices: number }): PlanOption {
  return {
    sliceRaw: "1",
    sliceUsd: 0,
    sliceOutUsd: null,
    sliceMinOutUsd: null,
    slicePriceImpactPct: null,
    route: [],
    quoteSourceId: "s1",
    proceedsUsd: null,
    costUsd: null,
    costPct: null,
    feesUsd: 0,
    gapHours: 0,
    durationHours: 0,
    participation: null,
    riskSd: 0,
    replay: null,
    breakEven: null,
    chanceWorseThanOnce: null,
    sellsAtLeastSlice: null,
    ...p,
  };
}

describe("sliceCounts", () => {
  it("doubles and stops before slices get smaller than $20", () => {
    expect(sliceCounts(100)).toEqual([1, 2, 4]);
    expect(sliceCounts(10)).toEqual([1]);
  });
  it("offers at most 8 options", () => {
    expect(sliceCounts(10_000_000)).toEqual([1, 2, 4, 8, 16, 32, 64, 128]);
  });
  it("names the most steps any plan can offer, for the copy on / and /method", () => {
    expect(MAX_SLICES).toBe(128);
    expect(Math.max(...sliceCounts(1e15))).toBe(MAX_SLICES);
  });
});

describe("slice amounts", () => {
  it("floors the slice and scales the total for the remainder", () => {
    expect(sliceRaw("1001", 4)).toBe("250");
    // 4 slices of 250 pay $10 each: 1001 raw pays 10 × 1001/250.
    expect(totalFromSlice(10, "250", "1001")).toBeCloseTo(40.04, 6);
  });
  it("handles amounts beyond Number precision for the slice itself", () => {
    expect(sliceRaw("100000000000000000000", 8)).toBe("12500000000000000000");
  });
});

describe("fees", () => {
  it("charges base fee + priority cap per slice", () => {
    // 205,000 lamports × 4 slices at $200/SOL = $0.164
    expect(feesUsd(4, 200)).toBeCloseTo(0.164, 6);
    expect(feesUsd(4, null)).toBe(0);
  });
});

describe("pace", () => {
  it("spaces slices so each is the chosen share of the volume in its gap", () => {
    // $2.4M a day = $100k an hour. A $5k slice at 10% needs $50k of volume: half an hour.
    expect(gapHours(5_000, 2_400_000, 0.1)).toBeCloseTo(0.5, 9);
    expect(participationOf(5_000, 0.5, 2_400_000)).toBeCloseTo(0.1, 9);
  });
  it("never goes below the minimum gap, and falls back to it without volume data", () => {
    expect(gapHours(1, 2_400_000, 0.1)).toBe(MIN_GAP_HOURS);
    expect(gapHours(5_000, null, 0.1)).toBe(MIN_GAP_HOURS);
  });
});

describe("averagePriceSd", () => {
  it("is zero for one sale", () => {
    expect(averagePriceSd(0.01, 1, 1)).toBe(0);
  });
  it("matches the direct sum for two slices: average of W(0) and W(Δ) has variance Δ/4", () => {
    expect(averagePriceSd(1, 4, 2)).toBeCloseTo(Math.sqrt(4 / 4), 9);
  });
  it("matches a brute-force covariance sum", () => {
    const n = 7;
    const gap = 3;
    let s = 0;
    for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) s += Math.min(j, k) * gap;
    expect(averagePriceSd(0.02, gap, n)).toBeCloseTo(0.02 * Math.sqrt(s / (n * n)), 12);
  });
  it("grows towards σ√(T/3) for many slices", () => {
    const T = 30;
    const n = 3001;
    expect(averagePriceSd(0.01, T / (n - 1), n)).toBeCloseTo(0.01 * Math.sqrt(T / 3), 4);
  });
});

describe("hourlySigma", () => {
  it("measures the spread of log returns", () => {
    const p = [100];
    for (let i = 0; i < 48; i++) p.push(p[p.length - 1] * (i % 2 ? 1.01 : 1 / 1.01));
    expect(hourlySigma(p)).toBeCloseTo(Math.log(1.01) * Math.sqrt(48 / 47), 6);
  });
  it("needs 24 returns", () => {
    expect(hourlySigma([1, 2, 3])).toBeNull();
  });
});

describe("replaySchedule", () => {
  it("has nothing to replay for a single sale", () => {
    expect(replaySchedule(Array(100).fill(5), 0, 1)).toBeNull();
  });
  it("returns factor 1 on a flat market", () => {
    const r = replaySchedule(Array(100).fill(5), 2, 4)!;
    expect(r.worst).toBeCloseTo(1, 12);
    expect(r.best).toBeCloseTo(1, 12);
  });
  it("averages the slice prices on a steady slide", () => {
    // Price falls 1% of the start each hour (linear). 3 slices 2 h apart: 1, 0.98, 0.96 → 0.98 at the first start.
    const p = Array.from({ length: 60 }, (_, i) => 100 - i);
    const r = replaySchedule(p, 2, 3)!;
    expect(r.best).toBeCloseTo(0.98, 9);
    expect(r.worst).toBeLessThan(r.best);
    expect(r.starts).toBe(60 - 4);
  });
  it("interpolates fractional gaps", () => {
    const p = Array.from({ length: 40 }, (_, i) => 100 + i);
    const r = replaySchedule(p, 0.5, 2)!;
    // At start 0: (100 + 100.5)/2/100
    expect(r.worst).toBeCloseTo(Math.min(...Array.from({ length: 39 }, (_, s) => (100 + s + 100 + s + 0.5) / 2 / (100 + s))), 9);
  });
  it("refuses schedules longer than the history allows", () => {
    expect(replaySchedule(Array(50).fill(1), 10, 5)).toBeNull();
  });
});

describe("toHourly", () => {
  it("fills an hourly grid between points", () => {
    const H = 3_600_000;
    expect(toHourly([[0, 1], [2 * H, 3]])).toEqual([1, 2, 3]);
  });
});

describe("volume", () => {
  it("sums pools by UTC day and drops today", () => {
    const D = 86_400;
    const now = (10 * D + 3600) * 1000;
    const a: Array<[number, number, number, number, number, number]> = [
      [8 * D, 0, 0, 0, 0, 100],
      [9 * D, 0, 0, 0, 0, 200],
      [10 * D, 0, 0, 0, 0, 999],
    ];
    const b: Array<[number, number, number, number, number, number]> = [[9 * D, 0, 0, 0, 0, 50]];
    expect(sumDailyVolume([a, b], now)).toEqual([
      { t: 8 * D, usd: 100 },
      { t: 9 * D, usd: 250 },
    ]);
  });
  it("takes the median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it("chooses pools until they carry 90% of the volume", () => {
    const pools = [{ volume24hUsd: 10 }, { volume24hUsd: 60 }, { volume24hUsd: 25 }, { volume24hUsd: 5 }, { volume24hUsd: 0 }];
    expect(choosePools(pools, 100).map((p) => p.volume24hUsd)).toEqual([60, 25, 10]);
    expect(choosePools(pools, 100, 0.8).map((p) => p.volume24hUsd)).toEqual([60, 25]);
  });
});

describe("pick and verdict", () => {
  const options = [
    opt({ slices: 1, proceedsUsd: 90_000, riskSd: 0 }),
    opt({ slices: 2, proceedsUsd: 96_000, riskSd: 0.01 }),
    opt({ slices: 4, proceedsUsd: 99_000, riskSd: 0.02 }),
    opt({ slices: 8, proceedsUsd: 99_400, riskSd: 0.02 }),
  ];
  it("picks the fewest slices within 0.5% of screen value of the best quote", () => {
    // Best 99,400; tolerance 0.5% × 100k = 500 → 4 slices (99,000) qualifies, 2 slices doesn't.
    expect(pickOption(options, 100_000)).toBe(4);
    expect(pickOption(options, 10_000)).toBe(8); // tolerance $50
  });
  it("never picks the single sale, and needs a quote", () => {
    expect(pickOption([options[0]], 100_000)).toBeNull();
    expect(pickOption([opt({ slices: 2 })], 100_000)).toBeNull();
  });
  it("takes the stairs when the saving beats one typical swing", () => {
    const v = verdictFor(options, 4, 100_000, fmt);
    expect(v.kind).toBe("stairs");
    expect(v.title).toBe("Take the stairs: 4 steps save about $9000");
  });
  it("calls it close when the saving is smaller than a typical swing", () => {
    const v = verdictFor([opt({ slices: 1, proceedsUsd: 98_000 }), opt({ slices: 4, proceedsUsd: 99_000, riskSd: 0.02 })], 4, 100_000, fmt);
    expect(v.kind).toBe("close");
    expect(v.detail).toContain("$1980");
  });
  it("jumps when the saving is under 0.25% of the position", () => {
    const v = verdictFor([opt({ slices: 1, proceedsUsd: 99_000 }), opt({ slices: 4, proceedsUsd: 99_200, riskSd: 0 })], 4, 100_000, fmt);
    expect(v.kind).toBe("jump");
    expect(v.title).toBe("Jump. Selling at once costs about $1000");
  });
  it("handles no route at once, and no route at all", () => {
    expect(verdictFor([opt({ slices: 1 }), opt({ slices: 2, proceedsUsd: 10 })], 2, 100, fmt).kind).toBe("no-jump");
    expect(verdictFor([opt({ slices: 1 })], null, 100, fmt).kind).toBe("no-route");
  });
});

describe("break-even", () => {
  it("is the factor where the plan pays what selling at once pays", () => {
    expect(breakEvenFactor(60, 100)).toBeCloseTo(0.6, 12);
    expect(breakEvenFactor(null, 100)).toBeNull();
  });
  it("turns into a no-trend chance", () => {
    expect(chanceBelow(1, 0.1)).toBeCloseTo(0.5, 6);
    expect(chanceBelow(Math.exp(-0.1 * 1.645), 0.1)).toBeCloseTo(0.05, 3);
    expect(chanceBelow(0.9, 0)).toBe(0);
  });
  it("counts the history starts that fell below it", () => {
    // Steady slide: factors fall from 0.98 down; break-even 0.97 catches the later starts.
    const p = Array.from({ length: 60 }, (_, i) => 100 - i);
    const r = replaySchedule(p, 2, 3, 0.97)!;
    expect(r.belowBreakEven).toBeGreaterThan(0);
    expect(r.belowBreakEven).toBeLessThan(1);
  });
});

describe("duration", () => {
  it("reads naturally", () => {
    expect(duration(0)).toBe("now");
    expect(duration(0.25)).toBe("15 min");
    expect(duration(6.04)).toBe("6 h");
    expect(duration(30)).toBe("30 h");
    expect(duration(60)).toBe("2.5 days");
  });
});
