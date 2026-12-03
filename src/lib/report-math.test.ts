import { describe, expect, it } from "vitest";
import { buildReport, candleAt, candlePlan, gradeFor, marketAt, typical, vwapOf, type Candle } from "./report-math";

// Three 5-minute candles from t=1000 s.
const C: Candle[] = [
  [1000, 10, 11, 9, 10, 1000], // typical 10
  [1300, 10, 12, 10, 11, 2000], // typical 11
  [1600, 11, 13, 11, 12, 1000], // typical 12
];

describe("candles", () => {
  it("typical price and lookup", () => {
    expect(typical(C[1])).toBe(11);
    expect(candleAt(C, 1300_000)?.[0]).toBe(1300);
    expect(candleAt(C, 1599_000)?.[0]).toBe(1300);
    expect(candleAt([...C].reverse(), 1000_500)?.[0]).toBe(1000);
    // Within two candles of the last one: nearest; far away: none.
    expect(candleAt(C, 2200_000)?.[0]).toBe(1600);
    expect(candleAt(C, 9000_000)).toBeNull();
  });
  it("market price fills silent minutes with the last close, within a limit", () => {
    expect(marketAt(C, 1350_000)).toBe(11);
    // After the last candle (ends 1900 s): its close holds.
    expect(marketAt(C, 5000_000)).toBe(12);
    // Before the first candle: the next open.
    expect(marketAt(C, 500_000)).toBe(10);
    expect(marketAt(C, 1900_000 + 7 * 3600_000)).toBeNull();
  });
  it("VWAP weights by USD volume", () => {
    const { vwap, volumeUsd } = vwapOf(C, 1000_000, 1900_000);
    // Σ vol / Σ vol/p = 4000 / (100 + 181.818… + 83.333…)
    expect(volumeUsd).toBe(4000);
    expect(vwap).toBeCloseTo(4000 / (1000 / 10 + 2000 / 11 + 1000 / 12), 9);
    expect(vwapOf(C, 1300_000, 1301_000).volumeUsd).toBe(2000);
  });
});

describe("buildReport", () => {
  const fills = [
    { sig: "b", at: 1350_000, sold: 10, receivedUsd: 107.8 }, // market 11 → slip 2%
    { sig: "a", at: 1050_000, sold: 10, receivedUsd: 99 }, // market 10 → slip 1%
  ];
  const r = buildReport(fills, C)!;
  it("sorts fills and totals them", () => {
    expect(r.fills.map((f) => f.sig)).toEqual(["a", "b"]);
    expect(r.totalSold).toBe(20);
    expect(r.receivedUsd).toBeCloseTo(206.8);
    expect(r.fills[0].slip).toBeCloseTo(0.01);
    expect(r.fills[1].slip).toBeCloseTo(0.02);
  });
  it("splits shortfall into impact and timing", () => {
    // Arrival = open of the first candle = 10; market value = 10·10 + 10·11 = 210.
    expect(r.arrivalPrice).toBe(10);
    expect(r.impact).toBeCloseTo(1 - 206.8 / 210);
    expect(r.timing).toBeCloseTo(210 / 200 - 1);
    expect(r.shortfall).toBeCloseTo(1 - 206.8 / 200);
    // (1 − shortfall) = (1 − impact)(1 + timing)
    expect(1 - (r.shortfall as number)).toBeCloseTo((1 - (r.impact as number)) * (1 + (r.timing as number)));
    // Impact 1.52% falls in the C band (1%–2.5%).
    expect(r.grade).toBe("C");
  });
  it("needs real fills", () => {
    expect(buildReport([{ sig: "x", at: 1, sold: 0, receivedUsd: 5 }], C)).toBeNull();
  });
  it("measures impact over the fills that have a market price", () => {
    const sparse: Candle[] = [[1000, 10, 11, 9, 10, 1000]];
    const far = buildReport([{ sig: "x", at: 1050_000, sold: 1, receivedUsd: 9.9 }, { sig: "y", at: 1000_000 + 8 * 3600_000, sold: 1, receivedUsd: 50 }], sparse)!;
    expect(far.marked).toBe(1);
    expect(far.impact).toBeCloseTo(0.01);
  });
  it("leaves market measures empty without candles", () => {
    const n = buildReport(fills, [])!;
    expect(n.impact).toBeNull();
    expect(n.grade).toBeNull();
    expect(n.avgPrice).toBeCloseTo(206.8 / 20);
  });
});

describe("grade and candle plan", () => {
  it("grades on impact (our bands)", () => {
    expect(gradeFor(0.001)).toBe("A");
    expect(gradeFor(-0.01)).toBe("A");
    expect(gradeFor(0.02)).toBe("C");
    expect(gradeFor(0.2)).toBe("F");
    expect(gradeFor(null)).toBeNull();
  });
  it("uses 5-minute candles for short windows and hourly for long", () => {
    expect(candlePlan(0, 3600_000).timeframe).toBe("minute");
    const long = candlePlan(0, 10 * 86400_000);
    expect(long.timeframe).toBe("hour");
    expect(long.limit).toBe(248);
    expect(candlePlan(0, 400 * 86400_000).limit).toBe(1000);
  });
});
