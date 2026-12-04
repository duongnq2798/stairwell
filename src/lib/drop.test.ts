import { describe, expect, it } from "vitest";
import { HOLD_MS, MS, START_NUDGE_PX, WALK_MAX_MS, dropAxis, dropGeometry, dropScript, stepMs, trailScale, walksStepped } from "./drop";

// Proceeds as the live home page quoted them for $250k of BONK on 4 Dec 2026 (16 steps over 5.6 days); the gap and the
// volatility are round test values. The second case is made up to cover a liquid token with a small jump loss.
const bonk = { screenUsd: 250_000, jumpUsd: 84_420, stairsUsd: 248_680, slices: 16, gapHours: 8.96, durationHours: 134.4, sigmaHourly: 0.008 };
const liquid = { screenUsd: 100_000, jumpUsd: 98_000, stairsUsd: 99_500, slices: 4, gapHours: 1, durationHours: 3, sigmaHourly: 0.004 };

const usdAt = (g: { yMin: number; yMax: number }, y: number) => g.yMax - y * (g.yMax - g.yMin);

describe("dropAxis", () => {
  it("starts at $0 when the jump loses more than half", () => {
    expect(dropAxis(250_000, [84_420, 248_680]).yMin).toBe(0);
  });
  it("zooms in on a round number below a small loss, with head-room above the screen value", () => {
    const a = dropAxis(100_000, [98_000, 99_500]);
    expect(a.yMin).toBeGreaterThan(0);
    expect(a.yMin).toBeLessThan(98_000);
    expect(a.yMin % 100).toBe(0);
    expect(a.yMax).toBeGreaterThan(100_000);
  });
  it("keeps a level above the screen value inside the plot", () => {
    const a = dropAxis(100_000, [101_000]);
    expect(a.yMax).toBeGreaterThan(101_000);
  });
});

describe("dropGeometry", () => {
  it("has one step per slice, at the real sale times, landing on the quoted stairs proceeds", () => {
    const g = dropGeometry(bonk);
    expect(g.steps).toHaveLength(16);
    expect(g.steps[0].x).toBe(0);
    g.steps.forEach((s, i) => expect(s.x).toBeCloseTo((i * bonk.gapHours) / g.tMax, 12));
    expect(usdAt(g, g.start)).toBeCloseTo(250_000, 6);
    expect(usdAt(g, g.landY)).toBeCloseTo(248_680, 6);
    expect(g.landX).toBe(g.steps[15].x);
    // The line stops where the marker lands: nothing drawn past the last sale.
    expect(g.stairs.at(-1)).toEqual([g.landX, g.landY]);
  });
  it("drops each step by that slice's share of the quoted cost", () => {
    const g = dropGeometry(bonk);
    expect(g.stepUsd).toBeCloseTo((250_000 - 248_680) / 16, 9);
    for (const s of g.steps) expect(usdAt(g, s.from) - usdAt(g, s.to)).toBeCloseTo(g.stepUsd, 6);
    // Steps chain: each starts where the last ended.
    for (let i = 1; i < g.steps.length; i++) expect(g.steps[i].from).toBe(g.steps[i - 1].to);
  });
  it("lands the jump on the single-sale quote", () => {
    const g = dropGeometry(bonk);
    expect(usdAt(g, g.jumpY!)).toBeCloseTo(84_420, 6);
    expect(g.jumpY!).toBeGreaterThan(g.landY);
  });
  it("walks up when the stairs pay above the screen price", () => {
    const g = dropGeometry({ ...liquid, stairsUsd: 100_400 });
    expect(g.landY).toBeLessThan(g.start);
    expect(g.stepUsd).toBeLessThan(0);
  });
  it("has no jump without a single-sale route", () => {
    expect(dropGeometry({ ...bonk, jumpUsd: null }).jumpY).toBeNull();
  });
  it("wraps the walk in a fog that stays inside the plot, widest mid-way, closed at the end", () => {
    const g = dropGeometry(liquid, 12);
    // 4 intervals between sales (the last runs to the end of the axis), 3 samples each plus both ends, upper and lower.
    expect(g.fog.length).toBe(2 * 4 * 4);
    for (const [, y] of g.fog) {
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1);
    }
    const half = g.fog.length / 2;
    const width = (i: number) => g.fog[g.fog.length - 1 - i][1] - g.fog[i][1];
    expect(width(0)).toBeCloseTo(0, 9); // now: no time has passed
    expect(width(half - 1)).toBeCloseTo(0, 9); // end: nothing left to sell
    expect(width(4)).toBeGreaterThan(0);
    // At each later sale the band narrows at once: two points share the sale's x, the second one narrower.
    for (let k = 1; k < 4; k++) {
      const i = k * 4 - 1;
      expect(g.fog[i][0]).toBeCloseTo(g.fog[i + 1][0], 12);
      expect(width(i + 1)).toBeLessThan(width(i));
    }
    expect(dropGeometry({ ...liquid, sigmaHourly: null }).fog).toEqual([]);
  });
});

describe("dropScript", () => {
  const parse = (tf: string) => {
    const m = /translate\((-?[\d.]+)cqw, (-?[\d.]+)cqh\) translateX\((-?[\d.]+)px\)/.exec(tf)!;
    return [Number(m[1]) / 100, Number(m[2]) / 100, Number(m[3])];
  };
  const track = (s: ReturnType<typeof dropScript>, el: string) => s.tracks.find((t) => t.el === el)!;

  it("starts both markers together at the screen value, side by side so both read", () => {
    const g = dropGeometry(bonk);
    const s = dropScript(g);
    const jump = track(s, "jump");
    const stairs = track(s, "stairs");
    expect(jump.frames[0].t).toBe(HOLD_MS);
    expect(stairs.frames[0].t).toBe(HOLD_MS);
    // Final positions are the landings; first frames point back to (0, screen), nudged apart by a few px.
    const [jx, jy, jn] = parse(jump.frames[0].transform!);
    expect(jx).toBeCloseTo(0, 3);
    expect(g.jumpY! + jy).toBeCloseTo(g.start, 3);
    expect(jn).toBe(-START_NUDGE_PX);
    const [sx, sy, sn] = parse(stairs.frames[0].transform!);
    expect(g.landX + sx).toBeCloseTo(0, 3);
    expect(g.landY + sy).toBeCloseTo(g.start, 3);
    expect(sn).toBe(START_NUDGE_PX);
    for (const tr of [jump, stairs]) expect(parse(tr.frames.at(-1)!.transform!)).toEqual([0, 0, 0]);
  });

  it("stops on each tread only when the risers show and the steps are no faster than about 6 a second", () => {
    expect(walksStepped(dropGeometry(liquid))).toBe(true);
    // BONK on a $0 axis: each riser is well under 2 px, so no stop-start judder.
    expect(walksStepped(dropGeometry(bonk))).toBe(false);
    // Visible risers but too many steps for the walk budget: continuous too.
    const big = { screenUsd: 100_000, jumpUsd: 40_000, stairsUsd: 70_000, gapHours: 1, sigmaHourly: null };
    expect(walksStepped(dropGeometry({ ...big, slices: 11, durationHours: 10 }))).toBe(true);
    expect(walksStepped(dropGeometry({ ...big, slices: 12, durationHours: 11 }))).toBe(false);
  });

  it("walks visible stairs one step per slice and ends exactly on the landing", () => {
    const g = dropGeometry(liquid);
    const s = dropScript(g);
    const frames = track(s, "stairs").frames;
    const pts = frames.map((f) => parse(f.transform!));
    const downs = pts.filter((p, i) => i > 0 && p[1] !== pts[i - 1][1]);
    expect(downs).toHaveLength(4);
    // The first sale is now, so there is no walk before it: 1 start + 4 downs + 3 walks.
    expect(frames).toHaveLength(8);
    let k = 0;
    pts.forEach((p, i) => {
      if (i > 0 && p[1] !== pts[i - 1][1]) {
        expect(g.landY + p[1]).toBeCloseTo(g.steps[k].to, 3);
        k++;
      }
    });
    for (let i = 1; i < frames.length; i++) expect(frames[i].t).toBeGreaterThan(frames[i - 1].t);
    expect(s.stairsLand - HOLD_MS).toBeCloseTo(stepMs(4) * 4 - stepMs(4) * 0.65, 6);
  });

  it("walks tiny stairs in one continuous eased move, with a keyframe at each sale and no stops", () => {
    const g = dropGeometry(bonk);
    const s = dropScript(g);
    const frames = track(s, "stairs").frames;
    expect(frames).toHaveLength(16);
    const pts = frames.map((f) => parse(f.transform!));
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i][0]).toBeGreaterThan(pts[i - 1][0]); // always moving on: no tread stops
      expect(g.landX + pts[i][0]).toBeCloseTo(g.steps[i].x, 4);
      expect(g.landY + pts[i][1]).toBeCloseTo(g.steps[i].to, 4);
      expect(frames[i - 1].easing).toBeUndefined(); // linear between sales: the sine is in the keyframe times
      // Sine ease in and out over the whole walk: x / landX = (1 - cos(pi * p)) / 2.
      const p = (frames[i].t - HOLD_MS) / WALK_MAX_MS;
      expect((1 - Math.cos(Math.PI * p)) / 2).toBeCloseTo(g.steps[i].x / g.landX, 9);
    }
    expect(s.stairsLand - HOLD_MS).toBeCloseTo(WALK_MAX_MS, 6);
  });

  it("paces a step no slower than 420 ms and the whole walk no longer than 1.8 s", () => {
    expect(stepMs(2)).toBe(MS.t420);
    expect(stepMs(16) * 16).toBe(WALK_MAX_MS);
    expect(stepMs(128) * 128).toBe(WALK_MAX_MS);
    expect(WALK_MAX_MS).toBe(1800);
  });

  it("shows the in-plot labels only when their marker lands, and the gap after both", () => {
    const s = dropScript(dropGeometry(bonk));
    const first = (el: string) => track(s, el).frames[0];
    expect(first("jump-show").t).toBe(s.jumpLand);
    expect(first("jump-show").opacity).toBe(0);
    expect(first("stairs-show").t).toBe(s.stairsLand);
    expect(first("gap-show").t).toBeGreaterThan(Math.max(s.stairsLand, s.jumpLand!));
    // Nothing counts through intermediate values: the labels only fade in.
    for (const el of ["jump-show", "stairs-show", "gap-show"]) expect(track(s, el).frames).toHaveLength(2);
    // The stairs figure lands within about 2.2 s of the start of the moment.
    expect(s.stairsLand).toBeLessThanOrEqual(HOLD_MS + WALK_MAX_MS);
  });

  it("reveals the trail behind the stairs marker and stops it at the landing", () => {
    for (const fx of [bonk, liquid]) {
      const g = dropGeometry(fx);
      const s = dropScript(g);
      const trail = track(s, "trail").frames;
      const stairs = track(s, "stairs").frames;
      expect(trail.map((f) => f.t)).toEqual(stairs.map((f) => f.t));
      expect(trail.at(-1)!.transform).toBe(`scaleX(${trailScale(g.landX)})`);
    }
    expect(trailScale(0)).toBeGreaterThan(0);
    expect(trailScale(1)).toBe(1);
  });

  it("has no jump tracks without a single-sale route", () => {
    const s = dropScript(dropGeometry({ ...bonk, jumpUsd: null }));
    expect(s.jumpLand).toBeNull();
    expect(s.tracks.map((t) => t.el)).toEqual(["stairs", "trail", ...Array.from({ length: 16 }, (_, i) => `sale-${i}`), "stairs-show"]);
  });

  it("shows each sale's dot exactly when that slice is sold", () => {
    // Stepped: when the marker finishes that step down.
    const ls = dropScript(dropGeometry(liquid));
    const lf = track(ls, "stairs").frames;
    const downs = lf.filter((f, i) => i > 0 && parse(f.transform!)[1] !== parse(lf[i - 1].transform!)[1]).map((f) => f.t);
    expect(ls.tracks.filter((t) => t.el.startsWith("sale-")).map((d) => d.frames[0].t)).toEqual(downs);
    // Continuous: when the marker passes the sale (the first sale is now).
    const bs = dropScript(dropGeometry(bonk));
    const dots = bs.tracks.filter((t) => t.el.startsWith("sale-"));
    expect(dots.map((d) => d.frames[0].t)).toEqual(track(bs, "stairs").frames.map((f) => f.t));
    expect(dots.every((d) => d.frames[0].opacity === 0 && d.frames[1].opacity === 1)).toBe(true);
    // Too many steps to draw: no dots, no tracks.
    expect(dropScript(dropGeometry({ ...bonk, slices: 128 })).tracks.some((t) => t.el.startsWith("sale-"))).toBe(false);
  });
});
