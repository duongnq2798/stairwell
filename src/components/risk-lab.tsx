"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { frontier, impactCurve, schedule, seedFrom, simulate, underMove, type Schedule, type Shape } from "@/lib/lab";
import { pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { Plan, Source } from "@/lib/types";
import { SourceChip } from "./source-chip";

type Sources = Record<string, Source>;

interface Point extends Schedule {
  key: string;
}

/**
 * The risk lab: every schedule on one cost-vs-risk map, a simulation of the chosen one over real hourly
 * returns, and a stress test. All three use the plan's own quotes and CoinGecko history; nothing is fetched.
 */
export function RiskLab({ plan, selected, onSelect, sources }: { plan: Plan; selected: number; onSelect: (n: number) => void; sources: Sources }) {
  const screen = plan.position.screenUsd;
  const curve = useMemo(() => impactCurve(plan.options), [plan.options]);
  const jump = plan.options.find((o) => o.slices === 1);
  const jumpUsd = jump?.proceedsUsd ?? null;
  const sigma = plan.history.sigmaHourly;
  const [shape, setShape] = useState<Shape>("even");
  const [aversion, setAversion] = useState(1);

  const points = useMemo(() => {
    const out: Point[] = [];
    for (const o of plan.options) {
      if (o.proceedsUsd === null) continue;
      for (const sh of o.slices === 1 ? (["even"] as Shape[]) : (["even", "front"] as Shape[])) {
        const s = schedule({
          n: o.slices,
          shape: sh,
          screenUsd: screen,
          curve,
          typicalDayUsd: plan.volume.typicalDayUsd,
          participation: plan.input.participation,
          sigmaHourly: sigma,
          solPriceUsd: plan.solPriceUsd,
        });
        if (!s) continue;
        // Even schedules use the quoted total itself (same quote, same fees), so the map agrees with the table.
        out.push({ ...s, key: `${sh}-${o.slices}`, ...(sh === "even" ? { proceedsUsd: o.proceedsUsd, costUsd: screen - o.proceedsUsd } : {}) });
      }
    }
    return out;
  }, [plan, curve, screen, sigma]);

  const edge = useMemo(() => frontier(points), [points]);
  const best = useMemo(() => {
    let b: Point | null = null;
    for (const p of points) if (!b || p.costUsd + aversion * p.riskSdUsd < b.costUsd + aversion * b.riskSdUsd) b = p;
    return b;
  }, [points, aversion]);

  const current = points.find((p) => p.key === `${selected === 1 ? "even" : shape}-${selected}`) ?? points.find((p) => p.n === selected) ?? null;

  if (sigma === null || points.length < 2) {
    return (
      <section aria-labelledby="lab" className="rounded-card border border-dashed border-line-strong p-5">
        <h2 id="lab" className="text-title">Risk lab</h2>
        <p className="mt-1 text-small text-muted">Not enough price history for this token to measure swings, so the lab has nothing honest to show.</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="lab" className="space-y-6">
      <div>
        <p className="sign text-fog">Risk lab</p>
        <h2 id="lab" className="mt-1 text-h2">
          Cost against risk, three ways
        </h2>
        <p className="mt-1 max-w-[68ch] text-small text-muted">
          Selling slower costs less in the pools and more in waiting. The lab puts every schedule on one map, runs the chosen one through 2,000 resampled
          versions of the last 90 days of {plan.history.kind === "coin-market-chart" ? "CoinGecko hourly prices" : "the top pool's CoinGecko hourly candles"}{" "}
          <SourceChip id={plan.history.sourceId} sources={sources} />, and lets you push the price by hand. Same quotes as the table above; nothing new is fetched.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <div className="rounded-card border border-line bg-surface p-4 sm:p-6">
          <h3 className="text-title">Every schedule on one map</h3>
          <p className="mt-1 text-small text-muted">
            Down is cheaper, left is calmer. Filled dots are quoted equal steps; rings sell bigger steps first (first step 3× the last), priced between
            the quotes. The line joins the schedules nothing else beats on both.
          </p>
          <FrontierChart points={points} edge={edge} current={current} best={best} jumpUsd={jumpUsd} screen={screen} onPick={(p) => { setShape(p.shape); onSelect(p.n); }} />
          <div className="mt-5 border-t border-line pt-4">
            <label htmlFor="aversion" className="text-small font-medium text-ink">
              How much do swings bother you?
            </label>
            <input
              id="aversion"
              type="range"
              min={0}
              max={3}
              step={0.25}
              value={aversion}
              onChange={(e) => setAversion(Number(e.target.value))}
              className="mt-2 w-full accent-[var(--color-exit)]"
              aria-describedby="aversion-hint"
            />
            <div className="flex justify-between text-caption text-muted" aria-hidden="true">
              <span>Only cost counts</span>
              <span>1 swing = $1 of cost</span>
              <span>Swings hurt 3×</span>
            </div>
            {best && (
              <p id="aversion-hint" className="mt-3 text-small text-ink">
                Best at this setting: <strong>{label(best)}</strong>, cost <span className="ledger">{usd(best.costUsd)}</span>, typical swing{" "}
                <span className="ledger">±{usd(best.riskSdUsd)}</span>.{" "}
                {(best.n !== selected || (best.n > 1 && best.shape !== shape)) && (
                  <button type="button" className="text-exit underline underline-offset-2" onClick={() => { setShape(best.shape); onSelect(best.n); }}>
                    Use it
                  </button>
                )}
              </p>
            )}
            <p className="mt-2 text-caption text-muted">
              It minimises cost + {aversion.toFixed(2)} × typical swing (one standard deviation, no trend). At 1 it is the rule behind our verdict.
            </p>
          </div>
        </div>

        <div className="rounded-card border border-line bg-surface p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h3 className="text-title">{current ? `${label(current)}, 2,000 times` : "Simulation"}</h3>
            {selected > 1 && (
              <div role="radiogroup" aria-label="Step sizes" className="flex gap-1 rounded-pill border border-line p-0.5 text-caption">
                {(["even", "front"] as Shape[]).map((s) => (
                  <button key={s} type="button" role="radio" aria-checked={shape === s} onClick={() => setShape(s)} className={`press rounded-pill px-3 py-1 ${shape === s ? "bg-ink text-surface" : "text-muted"}`}>
                    {s === "even" ? "Equal steps" : "Bigger first"}
                  </button>
                ))}
              </div>
            )}
          </div>
          {current && current.n > 1 ? (
            <Simulation plan={plan} s={current} jumpUsd={jumpUsd} screen={screen} />
          ) : (
            <p className="mt-4 rounded-card border border-dashed border-line-strong p-4 text-small text-muted">One jump sells now at today&apos;s quote: there is nothing to simulate. Pick a staircase on the map or in the table.</p>
          )}
        </div>
      </div>

      {current && current.n > 1 && <Stress s={current} jumpUsd={jumpUsd} screen={screen} />}
    </section>
  );
}

function label(p: Schedule): string {
  if (p.n === 1) return "the jump";
  return `${p.n} ${p.shape === "front" ? "steps, bigger first" : "equal steps"}`;
}

/* ---------- shared chart helpers ---------- */

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}

/* ---------- 1. the map ---------- */

function FrontierChart({
  points,
  edge,
  current,
  best,
  jumpUsd,
  screen,
  onPick,
}: {
  points: Point[];
  edge: Point[];
  current: Point | null;
  best: Point | null;
  jumpUsd: number | null;
  screen: number;
  onPick: (p: Point) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const h = 280;
  const m = { l: 56, r: 14, t: 24, b: 44 };
  const maxX = Math.max(1, ...points.map((p) => p.riskSdUsd)) * 1.08;
  const costs = points.map((p) => Math.max(1, p.costUsd));
  const minY = Math.min(...costs) / 1.6;
  const maxY = Math.max(...costs) * 1.6;
  const X = (v: number) => m.l + (v / maxX) * (w - m.l - m.r);
  const Y = (v: number) => m.t + (1 - (Math.log(Math.max(1, v)) - Math.log(minY)) / (Math.log(maxY) - Math.log(minY))) * (h - m.t - m.b);
  const yTicks = logTicks(minY, maxY);
  const xTicks = niceTicks(0, maxX, 4);
  const line = [...edge].sort((a, b) => a.riskSdUsd - b.riskSdUsd);
  const below = points.filter((p) => p.costUsd <= 0);
  return (
    <div ref={ref} className="mt-4 min-w-0">
      {w === 0 ? <div style={{ height: h }} /> : <>
      <svg width={w} height={h} role="img" aria-label={`Cost against typical swing for ${points.length} schedules. The jump costs ${usd(jumpUsd === null ? null : screen - jumpUsd)} with no swing.`} className="block">
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={w - m.r} y1={Y(v)} y2={Y(v)} stroke="var(--color-line)" />
            <text x={m.l - 6} y={Y(v) + 4} textAnchor="end" className="fill-[var(--color-muted)] font-mono text-[11px]">
              {v >= 1000 ? usd(v, { compact: true }) : `$${v}`}
            </text>
          </g>
        ))}
        {xTicks.map((v) => (
          <text key={v} x={X(v)} y={h - 26} textAnchor="middle" className="fill-[var(--color-muted)] font-mono text-[11px]">
            ±{usd(v, { compact: true })}
          </text>
        ))}
        <text x={w - m.r} y={h - 6} textAnchor="end" className="fill-[var(--color-muted)] text-[11px]">
          typical swing over the walk (1 SD) →
        </text>
        <text x={4} y={11} className="fill-[var(--color-muted)] text-[11px]">
          cost, log scale (lower is cheaper)
        </text>
        {line.length > 1 && (
          <polyline points={line.map((p) => `${X(p.riskSdUsd)},${Y(Math.max(1, p.costUsd))}`).join(" ")} fill="none" stroke="var(--color-exit)" strokeWidth={1.5} strokeDasharray="4 3" />
        )}
        {points.map((p) => {
          const cx = X(p.riskSdUsd);
          const cy = Y(Math.max(1, p.costUsd));
          const on = current?.key === p.key;
          const isJump = p.n === 1;
          const color = isJump ? "var(--color-jump)" : "var(--color-exit)";
          return (
            <g key={p.key}>
              <circle
                cx={cx}
                cy={cy}
                r={on ? 7 : 5}
                fill={p.shape === "front" ? "var(--color-surface)" : color}
                stroke={color}
                strokeWidth={p.shape === "front" ? 2 : 1}
                className="cursor-pointer"
                onClick={() => onPick(p)}
              >
                <title>{`${label(p)}: cost ${usd(p.costUsd)}, swing ±${usd(p.riskSdUsd)}, takes ${p.n === 1 ? "one swap" : duration(p.durationHours)}${p.interpolated ? " (priced between quotes)" : ""}`}</title>
              </circle>
              {on && <circle cx={cx} cy={cy} r={11} fill="none" stroke="var(--color-ink)" strokeWidth={1.5} />}
              {(p.shape === "even" || on) && (
                <text x={cx + 9} y={cy - 7} className="pointer-events-none fill-[var(--color-ink)] font-mono text-[10px]">
                  {isJump ? "jump" : p.n}
                </text>
              )}
            </g>
          );
        })}
        {best && <circle cx={X(best.riskSdUsd)} cy={Y(Math.max(1, best.costUsd))} r={14} fill="none" stroke="var(--color-fog)" strokeWidth={2} strokeDasharray="3 2" />}
      </svg>
      </>}
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted">
        <li><span className="mr-1 inline-block size-2.5 rounded-full bg-exit align-middle" />equal steps (quoted)</li>
        <li><span className="mr-1 inline-block size-2.5 rounded-full border-2 border-exit align-middle" />bigger first (between quotes)</li>
        <li><span className="mr-1 inline-block size-2.5 rounded-full bg-jump align-middle" />jump</li>
        <li><span className="mr-1 inline-block size-3 rounded-full border-2 border-dashed border-fog align-middle" />best for your setting</li>
      </ul>
      {below.length > 0 && <p className="mt-1 text-caption text-muted">Schedules quoted at or above the CoinGecko value are drawn at a $1 cost.</p>}
    </div>
  );
}

function logTicks(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 3]) {
      const v = m * Math.pow(10, e);
      if (v >= lo && v <= hi) out.push(v);
    }
  }
  return out;
}

/* ---------- 2. the simulation ---------- */

function Simulation({ plan, s, jumpUsd, screen }: { plan: Plan; s: Point; jumpUsd: number | null; screen: number }) {
  const [keepTrend, setKeepTrend] = useState(false);
  const [ref, w] = useWidth<HTMLDivElement>();
  const ready = w > 0;
  const sim = useMemo(
    () => !ready ? null : simulate({ s, returns: plan.history.returns, seed: seedFrom(`${plan.input.mint}:${plan.input.amountRaw}:${s.key}`), benchmarkUsd: jumpUsd, screenUsd: screen, keepTrend }),
    [ready, plan.history.returns, plan.input.mint, plan.input.amountRaw, s, jumpUsd, screen, keepTrend],
  );
  if (!ready || !sim)
    return (
      <div ref={ref} className="mt-3 min-w-0" style={{ minHeight: ready ? undefined : 420 }}>
        {ready && <p className="text-small text-muted">Not enough hourly history to resample.</p>}
      </div>
    );
  const h = 220;
  const m = { l: 56, r: 12, t: 10, b: 26 };
  const lo = Math.min(sim.fan.reduce((a, f) => Math.min(a, f.p5), Infinity), jumpUsd ?? Infinity) * 0.97;
  const hi = Math.max(sim.fan.reduce((a, f) => Math.max(a, f.p95), -Infinity), screen) * 1.02;
  const T = s.durationHours || 1;
  const X = (t: number) => m.l + (t / T) * (w - m.l - m.r);
  const Y = (v: number) => m.t + (1 - (v - lo) / (hi - lo)) * (h - m.t - m.b);
  const band = [...sim.fan.map((f) => `${X(f.t)},${Y(f.p95)}`), ...[...sim.fan].reverse().map((f) => `${X(f.t)},${Y(f.p5)}`)].join(" ");
  const mid = sim.fan.map((f) => `${X(f.t)},${Y(f.p50)}`).join(" ");
  const yTicks = niceTicks(lo, hi, 4);
  const days = T / 24;
  const xTicks = days >= 2 ? niceTicks(0, days, 4).map((d) => ({ t: d * 24, l: `${d === 0 ? "now" : `+${d} d`}` })) : niceTicks(0, T, 4).map((x) => ({ t: x, l: x === 0 ? "now" : `+${x} h` }));
  const maxCount = Math.max(...sim.hist.counts);
  return (
    <div ref={ref} className="mt-3 min-w-0">
      <p className="text-small text-muted">
        What the position is worth along the way (USDC already received + the rest at that hour&apos;s price), across 2,000 paths built from random 24-hour
        blocks of real hourly returns. {keepTrend ? "The 90-day trend is kept." : "The 90-day trend is removed, so the paths neither rise nor fall on average."}
      </p>
      <div className="mt-3">
        <svg width={w} height={h} role="img" aria-label={`Middle 90% of outcomes from ${usd(sim.p5)} to ${usd(sim.p95)}, median ${usd(sim.p50)}`} className="block">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={w - m.r} y1={Y(v)} y2={Y(v)} stroke="var(--color-line)" />
              <text x={m.l - 6} y={Y(v) + 4} textAnchor="end" className="fill-[var(--color-muted)] font-mono text-[11px]">
                {usd(v, { compact: true })}
              </text>
            </g>
          ))}
          {xTicks.map((x) => (
            <text key={x.t} x={X(x.t)} y={h - 6} textAnchor="middle" className="fill-[var(--color-muted)] font-mono text-[11px]">
              {x.l}
            </text>
          ))}
          <polygon points={band} fill="var(--color-fog-soft)" stroke="var(--color-fog)" strokeWidth={0.75} />
          <polyline points={mid} fill="none" stroke="var(--color-exit)" strokeWidth={2} />
          {jumpUsd !== null && (
            <g>
              <line x1={m.l} x2={w - m.r} y1={Y(jumpUsd)} y2={Y(jumpUsd)} stroke="var(--color-jump)" strokeDasharray="5 4" strokeWidth={1.5} />
              <text x={w - m.r} y={Y(jumpUsd) - 4} textAnchor="end" className="fill-[var(--color-jump)] text-[11px]">
                jump {usd(jumpUsd, { compact: true })}
              </text>
            </g>
          )}
          <line x1={m.l} x2={w - m.r} y1={Y(screen)} y2={Y(screen)} stroke="var(--color-ink)" strokeDasharray="1 3" />
        </svg>
      </div>
      <div className="mt-4 flex h-12 items-end gap-px" role="img" aria-label="Histogram of final proceeds">
        {sim.hist.counts.map((c, i) => {
          const edgeV = sim.hist.edges[i];
          const isBelow = jumpUsd !== null && edgeV < jumpUsd;
          return <div key={i} className={`flex-1 rounded-t-[1px] ${isBelow ? "bg-jump" : "bg-exit"}`} style={{ height: `${Math.max(2, (c / maxCount) * 100)}%`, opacity: c ? 1 : 0.15 }} title={`${usd(edgeV, { compact: true })}: ${c} paths`} />;
        })}
      </div>
      <p className="ledger mt-1 flex justify-between text-caption text-muted">
        <span>{usd(sim.hist.edges[0], { compact: true })}</span>
        <span>final USDC, 2,000 paths</span>
        <span>{usd(sim.hist.edges[sim.hist.edges.length - 1] + (sim.hist.edges[1] - sim.hist.edges[0]), { compact: true })}</span>
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-4">
        <Fig label="Median outcome" value={usd(sim.p50)} />
        <Fig label="1 in 20 worse than" value={usd(sim.p5)} tone="fog" />
        <Fig label="Paths below the jump" value={sim.belowBenchmark === null ? "n/a" : sim.belowBenchmark === 0 ? "none" : pct(sim.belowBenchmark, sim.belowBenchmark < 0.1 ? 1 : 0)} tone={sim.belowBenchmark ? "jump" : undefined} />
      </dl>
      <label className="mt-4 flex items-center gap-2 text-small text-ink">
        <input type="checkbox" checked={keepTrend} onChange={(e) => setKeepTrend(e.target.checked)} className="size-4 accent-[var(--color-exit)]" />
        Keep the last 90 days&apos; trend ({pct(plan.history.changePct, 0)}) in the paths
      </label>
      <p className="mt-2 text-caption text-muted">
        Resampling keeps real calm and wild days but not news to come. Quotes are assumed to hold step by step (the pools refill between steps), as in the
        table.
      </p>
    </div>
  );
}

function Fig({ label, value, tone }: { label: string; value: string; tone?: "fog" | "jump" }) {
  return (
    <div>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className={`ledger mt-0.5 text-small ${tone === "fog" ? "text-caution" : tone === "jump" ? "text-jump" : "text-ink"}`}>{value}</dd>
    </div>
  );
}

/* ---------- 3. the stress test ---------- */

/** Average sale price under a straight-line move, relative to today's (proceeds-weighted). */
function avgFactor(s: Schedule, move: number): number {
  const gross = s.steps.reduce((a, st) => a + st.outUsd, 0);
  return gross > 0 ? (underMove(s, move) + s.feesUsd) / gross : 1;
}

function Stress({ s, jumpUsd, screen }: { s: Point; jumpUsd: number | null; screen: number }) {
  const [move, setMove] = useState(-0.3);
  const [ref, w] = useWidth<HTMLDivElement>();
  const moves = useMemo(() => Array.from({ length: 131 }, (_, i) => -0.8 + i * 0.01), []);
  const vals = useMemo(() => moves.map((mv) => underMove(s, mv)), [moves, s]);
  const now = underMove(s, move);
  // Break-even: the largest fall at which the stairs still pay at least the jump.
  const breakEven = jumpUsd === null ? null : (() => {
    let lo = -0.999;
    let hi = 0;
    if (underMove(s, 0) < jumpUsd) return 0;
    if (underMove(s, lo) >= jumpUsd) return lo;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (underMove(s, mid) >= jumpUsd) hi = mid;
      else lo = mid;
    }
    return hi;
  })();
  const h = 170;
  const m = { l: 56, r: 12, t: 10, b: 24 };
  const lo = Math.min(...vals, jumpUsd ?? Infinity) * 0.95;
  const hi = Math.max(...vals, screen) * 1.03;
  const X = (mv: number) => m.l + ((mv + 0.8) / 1.3) * (w - m.l - m.r);
  const Y = (v: number) => m.t + (1 - (v - lo) / (hi - lo)) * (h - m.t - m.b);
  const ahead = jumpUsd === null ? null : now - jumpUsd;
  return (
    <div className="rounded-card border border-line bg-surface p-4 sm:p-6">
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr] [&>*]:min-w-0">
        <div>
          <h3 className="text-title">Push the price yourself</h3>
          <p className="mt-1 text-small text-muted">
            Move the price over the {duration(s.durationHours)} walk, evenly from the first step to the last, and see where {label(s)} land against the jump.
          </p>
          <label htmlFor="move" className="mt-5 block text-small font-medium text-ink">
            Price by the last step: <span className={`ledger ${move < 0 ? "text-jump" : "text-exit"}`}>{move >= 0 ? "+" : ""}{pct(move, 0)}</span>
          </label>
          <input id="move" type="range" min={-0.8} max={0.5} step={0.01} value={move} onChange={(e) => setMove(Number(e.target.value))} className="mt-2 w-full accent-[var(--color-exit)]" />
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <Fig label="The stairs land with" value={usd(now)} />
            <Fig label="The jump, now" value={usd(jumpUsd)} tone="jump" />
          </dl>
          <p className="mt-4 text-small text-ink" aria-live="polite">
            {ahead === null ? null : ahead >= 0 ? (
              <>The stairs are still <strong className="ledger text-exit">{usd(ahead)}</strong> ahead.</>
            ) : (
              <>The jump would have been <strong className="ledger text-jump">{usd(-ahead)}</strong> better.</>
            )}{" "}
            {breakEven !== null && breakEven < 0 && (
              <>
                They fall behind once the price drops more than <strong className="ledger">{pct(-breakEven, 0)}</strong> by the last step, an average sale price{" "}
                <span className="ledger">{pct(1 - avgFactor(s, breakEven), 0)}</span> lower (the break-even above).
              </>
            )}
          </p>
        </div>
        <div ref={ref} className="min-w-0">
          {w === 0 ? <div style={{ height: h }} /> : <svg width={w} height={h} role="img" aria-label="What the stairs land with for every price move from −80% to +50%, against the jump" className="block">
            {niceTicks(lo, hi, 3).map((v) => (
              <g key={v}>
                <line x1={m.l} x2={w - m.r} y1={Y(v)} y2={Y(v)} stroke="var(--color-line)" />
                <text x={m.l - 6} y={Y(v) + 4} textAnchor="end" className="fill-[var(--color-muted)] font-mono text-[11px]">
                  {usd(v, { compact: true })}
                </text>
              </g>
            ))}
            {[-0.8, -0.5, -0.25, 0, 0.25, 0.5].map((mv) => (
              <text key={mv} x={X(mv)} y={h - 6} textAnchor="middle" className="fill-[var(--color-muted)] font-mono text-[11px]">
                {mv > 0 ? "+" : ""}{Math.round(mv * 100)}%
              </text>
            ))}
            {breakEven !== null && breakEven > -0.8 && breakEven < 0 && <rect x={m.l} y={m.t} width={X(breakEven) - m.l} height={h - m.t - m.b} fill="var(--color-jump-soft)" opacity={0.6} />}
            {jumpUsd !== null && <line x1={m.l} x2={w - m.r} y1={Y(jumpUsd)} y2={Y(jumpUsd)} stroke="var(--color-jump)" strokeDasharray="5 4" strokeWidth={1.5} />}
            <polyline points={moves.map((mv, i) => `${X(mv)},${Y(vals[i])}`).join(" ")} fill="none" stroke="var(--color-exit)" strokeWidth={2} />
            <line x1={X(move)} x2={X(move)} y1={m.t} y2={h - m.b} stroke="var(--color-ink)" strokeWidth={1} />
            <circle cx={X(move)} cy={Y(now)} r={5} fill="var(--color-exit)" stroke="var(--color-surface)" strokeWidth={2} />
          </svg>}
          <p className="mt-1 text-caption text-muted">Red zone: price falls where the jump would have paid more. A straight-line move is a stress test, not a forecast.</p>
        </div>
      </div>
    </div>
  );
}
