/**
 * The home page's "jump or stairs" moment (pure, unit-tested).
 *
 * One chart, one question: what does the position turn into? The y axis is dollars, the x axis is time.
 * Both ways out start at the screen value. The jump is one swap now: it falls straight to the single-sale quote.
 * The stairs are the picked plan: one step per slice, at the real sale times, each step down by that slice's
 * share of the quoted cost (every slice is the same size and is priced by the same Jupiter quote, so every
 * step is the same height), landing on the plan's quoted proceeds. The fog is the existing price fog:
 * where the unsold part's value could drift, 9 times in 10 (no-trend estimate from hourly volatility).
 *
 * Coordinates are fractions of the plot box: x = 0 is now, x = 1 the end of the time axis; y = 0 the top, y = 1 the bottom.
 * Nothing here is hand-tuned to a token: every position comes from the plan, only the motion timing is a design choice.
 */
import { Z90 } from "./plan";

export interface DropInput {
  screenUsd: number;
  /** Quoted proceeds of selling it all in one swap; null when Jupiter has no route. */
  jumpUsd: number | null;
  /** Quoted proceeds of the picked plan. */
  stairsUsd: number;
  slices: number;
  gapHours: number;
  durationHours: number;
  sigmaHourly: number | null;
}

export interface DropStep {
  /** x of this sale. */
  x: number;
  /** y before and after this slice is sold. */
  from: number;
  to: number;
}

export interface DropGeometry {
  /** Dollars at the bottom and the top of the plot. */
  yMin: number;
  yMax: number;
  /** Hours the x axis spans. */
  tMax: number;
  /** y of the screen value, where both markers start. */
  start: number;
  /** y where the jump lands; null without a single-sale quote. */
  jumpY: number | null;
  /** Dollars each step costs (positive = a loss), = (screen − stairs proceeds) / slices. */
  stepUsd: number;
  steps: DropStep[];
  /** Where the stairs marker lands: the last sale. */
  landX: number;
  landY: number;
  /** Staircase polyline, from now to the last sale (the line stops where the marker lands). */
  stairs: Array<[number, number]>;
  /** Fog polygon (upper edge left→right, then lower edge right→left), clamped to the plot; empty without volatility. */
  fog: Array<[number, number]>;
}

/**
 * Dollar range of the plot. Starts at $0 when the lowest level is at most half the top, otherwise zooms in below the
 * lowest level (on a round number) so a small loss is still visible; the axis labels say where it starts.
 * Head-room above the top leaves space for the fog above the screen value.
 */
export function dropAxis(screenUsd: number, levels: number[]): { yMin: number; yMax: number } {
  const all = [screenUsd, ...levels].filter((v) => Number.isFinite(v));
  const top = Math.max(...all);
  const low = Math.min(...all);
  let yMin = 0;
  if (low > top * 0.5) {
    const drop = Math.max(top - low, top * 0.01);
    const raw = Math.max(0, low - 0.4 * drop);
    const step = Math.pow(10, Math.floor(Math.log10(top - raw)));
    yMin = Math.floor(raw / step) * step;
  }
  const yMax = top + 0.12 * (top - yMin);
  return { yMin, yMax };
}

export function dropGeometry(d: DropInput, samples = 96): DropGeometry {
  const n = Math.max(1, Math.round(d.slices));
  const S = d.screenUsd;
  const { yMin, yMax } = dropAxis(S, d.jumpUsd === null ? [d.stairsUsd] : [d.stairsUsd, d.jumpUsd]);
  const y = (v: number) => (yMax - v) / (yMax - yMin);
  const tMax = n === 1 ? 1 : d.durationHours + Math.max(d.gapHours, d.durationHours * 0.04);
  const xOf = (t: number) => t / tMax;
  const stepUsd = (S - d.stairsUsd) / n;
  const value = (k: number) => (k === n ? d.stairsUsd : S - k * stepUsd);

  const steps: DropStep[] = [];
  const stairs: Array<[number, number]> = [[0, y(S)]];
  for (let k = 1; k <= n; k++) {
    const x = xOf((k - 1) * d.gapHours);
    const from = y(value(k - 1));
    const to = y(value(k));
    steps.push({ x, from, to });
    stairs.push([x, from], [x, to]);
  }

  const fog: Array<[number, number]> = [];
  if (d.sigmaHourly !== null && d.sigmaHourly > 0 && n > 1) {
    const clamp = (v: number) => Math.max(0, Math.min(1, v));
    const upper: Array<[number, number]> = [];
    const lower: Array<[number, number]> = [];
    // Between two sales the unsold part is fixed and its band widens with time; at each sale it narrows at once.
    // Sample each interval separately so those narrowings are drawn as clean vertical edges.
    const per = Math.max(2, Math.ceil(samples / n));
    for (let done = 1; done <= n; done++) {
      const a = (done - 1) * d.gapHours;
      const b = done === n ? tMax : done * d.gapHours;
      const held = (S * (n - done)) / n;
      for (let i = 0; i <= per; i++) {
        const t = a + ((b - a) * i) / per;
        const s = d.sigmaHourly * Math.sqrt(t);
        upper.push([xOf(t), clamp(y(value(done) + held * (Math.exp(Z90 * s) - 1)))]);
        lower.push([xOf(t), clamp(y(value(done) + held * (Math.exp(-Z90 * s) - 1)))]);
      }
    }
    fog.push(...upper, ...lower.reverse());
  }

  const last = steps[steps.length - 1];
  return {
    yMin,
    yMax,
    tMax,
    start: y(S),
    jumpY: d.jumpUsd === null ? null : y(d.jumpUsd),
    stepUsd,
    steps,
    landX: last.x,
    landY: last.to,
    stairs,
    fog,
  };
}

/* ---------- Motion script ---------- */

/** Motion tokens (ms) and easings. */
export const MS = { t90: 90, t160: 160, t240: 240, t420: 420, t720: 720 } as const;
export const EASE = {
  outExpo: "cubic-bezier(0.16, 1, 0.3, 1)",
  inOutSine: "cubic-bezier(0.37, 0, 0.63, 1)",
  /** A fall accelerates: the jump marker leaves the edge slowly and hits the floor fast, so the dent has a reason. */
  fall: "cubic-bezier(0.5, 0, 0.9, 0.55)",
} as const;
/** Both markers wait this long at the screen value, together, before they go. */
export const HOLD_MS = MS.t160;
/** Plans with more steps than this draw no sale dots (they would merge into a line). */
export const DOTS_MAX = 64;
/** The longest the stairs walk takes, and the slowest a single step may be. */
export const WALK_MAX_MS = 1800;
export const STEP_MAX_MS = MS.t420;
/** The fastest a stop-start step may be (about 6 a second); plans with faster steps walk in one continuous move. */
export const STEP_MIN_MS = MS.t160;
/** Shortest drawn plot height (px, phones: h-44 minus its padding) and the smallest riser worth stopping for. */
export const PLOT_H_PX = 140;
export const RISER_MIN_PX = 2;
/** In the start pose the two markers sit side by side at the screen value (px), so both read. */
export const START_NUDGE_PX = 3;

export interface Frame {
  /** Milliseconds from the start of the moment. */
  t: number;
  transform?: string;
  opacity?: number;
  /** Easing from this frame to the next. */
  easing?: string;
}
export interface Track {
  /** data-drop-el of the element it moves. */
  el: string;
  frames: Frame[];
}
export interface DropScript {
  tracks: Track[];
  jumpLand: number | null;
  stairsLand: number;
  end: number;
}

/** Plot width in SVG user units; the trail clip is padded so the riser at x = 0 is not cut. */
export const PLOT_W = 1000;
export const TRAIL_PAD = 14;

/** A marker sits at its landing point; it moves by a translate in plot-box units (cqw / cqh), plus a px nudge. */
function at(dx: number, dy: number, px = 0): string {
  return `translate(${round(dx * 100)}cqw, ${round(dy * 100)}cqh) translateX(${px}px)`;
}
function round(v: number): number {
  return Math.round(v * 1000) / 1000 || 0;
}
/** scaleX of the trail clip so its right edge sits just past x (fraction of the plot). */
export function trailScale(x: number): number {
  return round(Math.min(1, (x * PLOT_W + 2 * TRAIL_PAD) / (PLOT_W + 2 * TRAIL_PAD)));
}

/** How long each stairs step takes: the whole walk is at most WALK_MAX_MS, a step at most STEP_MAX_MS. */
export function stepMs(slices: number): number {
  const n = Math.max(1, slices);
  return Math.min(STEP_MAX_MS, WALK_MAX_MS / n);
}

/**
 * Stop at each tread only when it means something: the risers are big enough to see on a phone and the steps are no
 * faster than about 6 a second. Otherwise (an illiquid token on a $0 axis, or many slices) the marker walks in one
 * continuous move and each sale is marked by its dot.
 */
export function walksStepped(g: DropGeometry): boolean {
  const n = g.steps.length;
  if (n <= 1 || g.landX <= 0) return true;
  const riser = Math.min(...g.steps.map((s) => Math.abs(s.to - s.from))) * PLOT_H_PX;
  return riser >= RISER_MIN_PX && stepMs(n) >= STEP_MIN_MS;
}

/**
 * The timeline. The two markers start together, side by side, at the screen value after HOLD_MS.
 * Jump: one fall to the single-sale level, a small dent on impact, then its level line runs across so the two
 * landings can be compared, and its labels appear. Stairs: one step per slice at the sale times (see walksStepped);
 * the trail (line and fog) is revealed behind the marker, each sale's dot appears as it is sold, its label on landing.
 * The gap between the two levels appears once both have landed.
 */
export function dropScript(g: DropGeometry): DropScript {
  const tracks: Track[] = [];
  const t0 = HOLD_MS;
  let jumpLand: number | null = null;

  if (g.jumpY !== null) {
    jumpLand = t0 + MS.t420;
    const dy = g.start - g.jumpY;
    tracks.push({ el: "jump", frames: [{ t: t0, transform: at(0, dy, -START_NUDGE_PX), easing: EASE.fall }, { t: jumpLand, transform: at(0, 0) }] });
    tracks.push({
      el: "jump-dot",
      frames: [
        { t: jumpLand, transform: "scale(1, 1)", easing: EASE.outExpo },
        { t: jumpLand + MS.t90, transform: "scale(1.45, 0.6)", easing: EASE.outExpo },
        { t: jumpLand + MS.t90 + MS.t240, transform: "scale(1, 1)" },
      ],
    });
    tracks.push({ el: "cliff", frames: [{ t: t0, transform: "scaleY(0)", easing: EASE.fall }, { t: jumpLand, transform: "scaleY(1)" }] });
    tracks.push({ el: "jump-level", frames: [{ t: jumpLand, transform: "scaleX(0)", easing: EASE.outExpo }, { t: jumpLand + MS.t720, transform: "scaleX(1)" }] });
    tracks.push(reveal("jump-show", jumpLand));
  }

  // Stairs: from the screen value to the last sale, the trail (line and fog) revealed behind the marker.
  const n = g.steps.length;
  const sales: Track[] = [];
  const walker: Frame[] = [{ t: t0, transform: at(0 - g.landX, g.start - g.landY, START_NUDGE_PX) }];
  const trail: Frame[] = [{ t: t0, transform: `scaleX(${trailScale(0)})` }];
  const pop = (t: number) => {
    if (n <= DOTS_MAX) sales.push({ el: `sale-${sales.length}`, frames: [{ t, opacity: 0, easing: EASE.outExpo }, { t: t + MS.t160, opacity: 1 }] });
  };
  const go = (t: number, x: number, y: number, easing?: string) => {
    walker[walker.length - 1].easing = easing;
    trail[trail.length - 1].easing = easing;
    walker.push({ t, transform: at(x - g.landX, y - g.landY) });
    trail.push({ t, transform: `scaleX(${trailScale(x)})` });
  };
  let t = t0;
  if (walksStepped(g)) {
    // Per slice: walk the tread to the sale time (in-out-sine), then step down by that slice's cost (out-expo).
    const step = stepMs(n);
    const walk = step * 0.65;
    let x = 0;
    for (const s of g.steps) {
      if (s.x > x) {
        t += walk;
        x = s.x;
        go(t, x, s.from, EASE.inOutSine);
      }
      t += step - walk;
      go(t, x, s.to, EASE.outExpo);
      pop(t); // the sale's dot appears the moment that slice is sold
    }
  } else {
    // One continuous move, eased in and out (sine) over the whole walk, with a keyframe at each sale so its dot
    // appears exactly as the marker passes it. No stops on the treads: the risers are too small to show.
    const total = stepMs(n) * n;
    pop(t);
    for (let k = 1; k < n; k++) {
      const s = g.steps[k];
      t = t0 + (total * Math.acos(1 - (2 * s.x) / g.landX)) / Math.PI;
      go(t, s.x, s.to);
      pop(t);
    }
  }
  const stairsLand = t;
  tracks.push({ el: "stairs", frames: walker }, { el: "trail", frames: trail }, ...sales, reveal("stairs-show", stairsLand));

  const both = Math.max(stairsLand, jumpLand ?? 0);
  if (jumpLand !== null) tracks.push(reveal("gap-show", both + MS.t90));
  const end = Math.max(...tracks.map((tr) => tr.frames[tr.frames.length - 1].t));
  return { tracks, jumpLand, stairsLand, end };
}

/** A figure that appears when its marker lands: fades in and settles 4px. */
function reveal(el: string, t: number): Track {
  return {
    el,
    frames: [
      { t, opacity: 0, transform: "translateY(4px)", easing: EASE.outExpo },
      { t: t + MS.t240, opacity: 1, transform: "translateY(0px)" },
    ],
  };
}
