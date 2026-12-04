import type { CSSProperties, ReactNode } from "react";
import { DropPlayer } from "@/components/drop-player";
import { timeTicks, toPath } from "@/lib/chart";
import { DOTS_MAX, PLOT_W, TRAIL_PAD, dropGeometry, dropScript, type DropScript } from "@/lib/drop";
import { centsOfDollar, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { PlanOption } from "@/lib/types";

const W = PLOT_W;
const H = 400;
const pct = (v: number) => `${(v * 100).toFixed(3)}%`;

/**
 * The home page's live example as one moment: from the screen value, the jump falls straight to the single-sale
 * quote while the stairs walk down one step per slice to the plan's quote. The server draws the final picture
 * (correct without JavaScript, no layout shift); DropPlayer animates from the start pose to it on first view.
 */
export function DropExample({
  title,
  jump,
  pick,
  screenUsd,
  sigmaHourly,
  verdict,
}: {
  title: ReactNode;
  jump: PlanOption | null;
  pick: PlanOption;
  screenUsd: number;
  sigmaHourly: number | null;
  verdict: ReactNode;
}) {
  const jumpUsd = jump?.proceedsUsd ?? null;
  const stairsUsd = pick.proceedsUsd!;
  const g = dropGeometry({ screenUsd, jumpUsd, stairsUsd, slices: pick.slices, gapHours: pick.gapHours, durationHours: pick.durationHours, sigmaHourly });
  const script = dropScript(g);
  const from = startPose(script);
  const ticks = timeTicks(g.tMax);
  const showDots = pick.slices <= DOTS_MAX;
  const gap = jumpUsd === null ? null : stairsUsd - jumpUsd;
  const showGap = g.jumpY !== null && gap !== null && gap > 0 && g.jumpY - g.landY > 0.12;
  const showFloor = g.jumpY === null || 1 - g.jumpY > 0.1;
  const label = `Starting from ${usd(screenUsd)} on screen: ${
    jumpUsd === null ? "Jupiter has no route to sell it all at once; " : `selling it all in one swap falls straight to ${usd(jumpUsd)}; `
  }selling it in ${pick.slices} steps over ${duration(pick.durationHours)} walks down to ${usd(stairsUsd)} if the price holds${
    g.fog.length ? ", inside a band showing where the unsold part's value could drift (90%)" : ""
  }.`;

  return (
    <figure data-drop="pending" className="drop rounded-card border border-line bg-surface p-4 sm:p-6">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <p className="sign text-muted">
          Live quote
          <span aria-hidden="true" className="ml-[0.3em] mr-[0.42em] inline-block size-[3px] -translate-y-[0.15em] rounded-full bg-current align-middle" />
          <span className="sr-only"> · </span>
          example
        </p>
        <DropPlayer tracks={script.tracks} />
      </div>
      <p className="mt-2 text-title font-display font-bold">{title}</p>

      <div className="relative mt-2 h-44 pb-7 pl-14 pr-2 pt-2 sm:mt-3 sm:h-52">
        <div data-drop-plot className="relative h-full w-full" style={{ containerType: "size" }}>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={label}>
            <defs>
              <clipPath id="drop-trail">
                <rect
                  data-drop-el="trail"
                  x={-TRAIL_PAD}
                  y={-H}
                  width={W + 2 * TRAIL_PAD}
                  height={3 * H}
                  style={{ transformBox: "fill-box", transformOrigin: "0 0", ...from("trail") }}
                />
              </clipPath>
            </defs>
            {[g.start, 1].map((y) => (
              <line key={y} x1={0} x2={W} y1={y * H} y2={y * H} stroke="var(--color-line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {ticks.slice(1).map((t) => (
              <line key={t} x1={(t / g.tMax) * W} x2={(t / g.tMax) * W} y1={0} y2={H} stroke="var(--color-line)" strokeWidth={1} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
            ))}
            <g clipPath="url(#drop-trail)">
              {g.fog.length > 0 && (
                <path d={toPath(g.fog, W, H, true)} fill="var(--color-fog)" fillOpacity={0.28} stroke="none" />
              )}
              <path d={toPath(g.stairs, W, H)} fill="none" stroke="var(--color-exit)" strokeWidth={3} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </g>
            {g.jumpY !== null && (
              <>
                <line
                  data-drop-el="jump-level"
                  x1={0}
                  x2={W}
                  y1={g.jumpY * H}
                  y2={g.jumpY * H}
                  stroke="var(--color-jump)"
                  strokeWidth={1.5}
                  strokeDasharray="5 5"
                  vectorEffect="non-scaling-stroke"
                  style={{ transformBox: "fill-box", transformOrigin: "0 50%", ...from("jump-level") }}
                />
                <line
                  data-drop-el="cliff"
                  x1={0}
                  x2={0}
                  y1={g.start * H}
                  y2={g.jumpY * H}
                  stroke="var(--color-jump)"
                  strokeWidth={3}
                  vectorEffect="non-scaling-stroke"
                  style={{ transformBox: "fill-box", transformOrigin: "50% 0", ...from("cliff") }}
                />
              </>
            )}
          </svg>

          {showDots &&
            g.steps.map((s, i) => (
              <span
                key={i}
                data-drop-el={`sale-${i}`}
                aria-hidden="true"
                className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-exit"
                style={{ left: pct(s.x), top: pct(s.to), ...from(`sale-${i}`) }}
              />
            ))}

          {/* Markers: drawn at their landings; the player starts them side by side at the screen value (stairs on top). */}
          {g.jumpY !== null && (
            <span data-drop-el="jump" aria-hidden="true" className="absolute" style={{ left: 0, top: pct(g.jumpY), ...from("jump") }}>
              <span className="block -translate-x-1/2 -translate-y-1/2">
                <span
                  data-drop-el="jump-dot"
                  className="block size-3.5 rounded-full border-2 border-surface bg-jump shadow-[0_0_0_1px_var(--color-jump)]"
                  style={{ transformOrigin: "50% 100%", ...from("jump-dot") }}
                />
              </span>
            </span>
          )}
          <span data-drop-el="stairs" aria-hidden="true" className="absolute" style={{ left: pct(g.landX), top: pct(g.landY), ...from("stairs") }}>
            <span className="block size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-exit shadow-[0_0_0_1px_var(--color-exit)]" />
          </span>

          {/* Words next to the marks, so colour is never the only signal. */}
          {g.jumpY !== null && (
            <span
              data-drop-el="jump-show"
              aria-hidden="true"
              className="absolute left-3 -translate-y-[130%] whitespace-nowrap text-caption font-semibold text-jump"
              style={{ top: pct(g.jumpY), ...from("jump-show") }}
            >
              jump: one swap now
            </span>
          )}
          <span
            data-drop-el="stairs-show"
            aria-hidden="true"
            className="absolute -translate-x-full translate-y-1.5 whitespace-nowrap pr-1 text-caption font-semibold text-exit"
            style={{ left: pct(g.landX), top: pct(g.landY), ...from("stairs-show") }}
          >
            stairs
          </span>
          {/* The gap as a dimension marker just past the stairs landing: a thin muted line with end ticks, not a path. */}
          {showGap && (
            <span
              data-drop-el="gap-show"
              aria-hidden="true"
              className="absolute flex w-1.5 -translate-x-1/2 items-center border-y border-muted/60"
              style={{ left: `calc(${pct(g.landX)} + 12px)`, top: pct(g.landY), height: pct(g.jumpY! - g.landY), ...from("gap-show") }}
            >
              <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-muted/60" />
              <span className="ledger absolute right-3 whitespace-nowrap rounded-sm bg-surface px-1 text-caption font-semibold text-exit">+{usd(gap, { compact: true })} kept</span>
            </span>
          )}

          {/* y labels */}
          <span aria-hidden="true" className="ledger absolute -left-14 w-11 -translate-y-1/2 text-right text-caption text-muted" style={{ top: pct(g.start) }}>
            {usd(screenUsd, { compact: true })}
          </span>
          {g.jumpY !== null && (
            <span
              data-drop-el="jump-show"
              aria-hidden="true"
              className="ledger absolute -left-14 w-11 -translate-y-1/2 text-right text-caption text-jump"
              style={{ top: pct(g.jumpY), ...from("jump-show") }}
            >
              {usd(jumpUsd, { compact: true })}
            </span>
          )}
          {showFloor && (
            <span aria-hidden="true" className="ledger absolute -left-14 top-full w-11 -translate-y-1/2 text-right text-caption text-muted">
              {usd(g.yMin, { compact: true })}
            </span>
          )}
          {/* x labels */}
          {ticks.map((t, i) => (
            <span
              key={t}
              aria-hidden="true"
              className={`ledger absolute top-full mt-1.5 whitespace-nowrap text-caption text-muted ${i === 0 ? "" : t / g.tMax > 0.9 ? "-translate-x-full" : "-translate-x-1/2"}`}
              style={{ left: pct(t / g.tMax) }}
            >
              {t === 0 ? "now" : `+${duration(t)}`}
            </span>
          ))}
        </div>
      </div>
      {g.fog.length > 0 && (
        <p className="mt-1 flex items-center gap-1.5 text-caption text-muted">
          <span aria-hidden="true" className="inline-block h-2.5 w-5 shrink-0 rounded-sm" style={{ background: "color-mix(in srgb, var(--color-fog) 30%, transparent)" }} />
          Where the unsold part&apos;s value could drift while you wait, 9 times in 10
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4">
        <div className="rounded-lg bg-jump-soft p-3">
          <p className="text-caption text-ink">Jump: sell it all at once</p>
          <p className="ledger mt-1 text-title text-jump">{jumpUsd != null ? usd(jumpUsd) : "no route"}</p>
          {jump?.costPct != null && jump.costPct > 0 && <p className="text-caption text-muted">loses {centsOfDollar(jump.costPct)}</p>}
        </div>
        <div className="rounded-lg bg-exit-soft p-3">
          <p className="text-caption text-ink">{`Stairs: ${pick.slices} smaller sales, ${duration(pick.durationHours)}`}</p>
          <p className="ledger mt-1 text-title text-exit">{usd(stairsUsd)}</p>
          {pick.costPct != null && (
            <p className="text-caption text-muted">{pick.costPct > 0 ? `loses ${centsOfDollar(pick.costPct)}` : "pays above the screen price"}, if the price holds</p>
          )}
        </div>
      </div>
      <figcaption className="mt-3 text-small text-muted">{verdict}</figcaption>
    </figure>
  );
}

/**
 * The start pose of each moving element, as CSS variables. globals.css applies them only while the figure is
 * pending, with scripting on and motion allowed; otherwise the final picture shows as rendered.
 */
function startPose(script: DropScript): (el: string) => CSSProperties {
  const first = new Map(script.tracks.map((t) => [t.el, t.frames[0]]));
  return (el) => {
    const f = first.get(el);
    if (!f) return {};
    const s: Record<string, string | number> = {};
    if (f.transform !== undefined) s["--from"] = f.transform;
    if (f.opacity !== undefined) s["--from-o"] = f.opacity;
    return s as CSSProperties;
  };
}
