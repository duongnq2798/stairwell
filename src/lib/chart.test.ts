import { describe, expect, it } from "vitest";
import { barHeights, clampY, stairsGeometry, timeTicks, toPath } from "./chart";

describe("stairsGeometry", () => {
  it("draws one step per slice, ending at zero held", () => {
    const g = stairsGeometry({ slices: 4, gapHours: 2, durationHours: 6 }, null);
    expect(g.sales.length).toBe(4);
    expect(g.sales[0]).toBe(0);
    // Last sale at 6 h of tMax = 6 + max(2, 0.24) = 8 h.
    expect(g.tMax).toBe(8);
    expect(g.sales[3]).toBeCloseTo(0.75, 9);
    expect(g.stairs[0]).toEqual([0, 0]);
    expect(g.stairs.at(-1)).toEqual([1, 1]);
    // Each sale drops a quarter.
    expect(g.stairs[2]).toEqual([0, 0.25]);
    expect(g.fog).toEqual([]);
  });
  it("draws the jump as a single drop at now", () => {
    const g = stairsGeometry({ slices: 1, gapHours: 0, durationHours: 0 }, 0.01);
    expect(g.stairs).toEqual([
      [0, 0],
      [0, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(g.fog).toEqual([]);
  });
  it("wraps the held value in a fog that widens with time and closes at the end", () => {
    const g = stairsGeometry({ slices: 4, gapHours: 2, durationHours: 6 }, 0.02, 8);
    const half = g.fog.length / 2;
    const upper = g.fog.slice(0, half);
    const lower = g.fog.slice(half).reverse();
    // At now: one slice already sold, band has zero width.
    expect(upper[0][1]).toBeCloseTo(0.25, 9);
    expect(lower[0][1]).toBeCloseTo(0.25, 9);
    // Later the band has width, and after the last sale it is closed at zero held.
    expect(lower[3][1] - upper[3][1]).toBeGreaterThan(0);
    expect(upper.at(-1)![1]).toBeCloseTo(1, 9);
  });
});

describe("helpers", () => {
  it("clamps y", () => {
    expect(clampY([[0, -1], [1, 2]])).toEqual([[0, -0.08], [1, 1]]);
  });
  it("writes a path", () => {
    expect(toPath([[0, 0], [1, 0.5]], 100, 10)).toBe("M0.00 0.00 L100.00 5.00");
  });
  it("picks at most six round time ticks", () => {
    expect(timeTicks(10)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(timeTicks(160).length).toBeLessThanOrEqual(6);
  });
  it("scales bars to the tallest", () => {
    expect(barHeights([1, 2, 4])).toEqual([0.25, 0.5, 1]);
    expect(barHeights([0, 0])).toEqual([0, 0]);
  });
});
