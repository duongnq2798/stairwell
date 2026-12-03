import type { ReactNode } from "react";
import { clampY, stairsGeometry, timeTicks, toPath } from "@/lib/chart";
import { usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { PlanOption } from "@/lib/types";

const W = 1000;
const H = 400;

/**
 * The walk down: what you still hold at today's price after each step, inside the 90% price fog.
 * Drawn from the option's real schedule and the token's measured hourly volatility.
 */
export function StairsChart({
  option,
  screenUsd,
  sigmaHourly,
  symbol,
  compact = false,
}: {
  option: PlanOption;
  screenUsd: number;
  sigmaHourly: number | null;
  symbol: ReactNode;
  compact?: boolean;
}) {
  const g = stairsGeometry(option, sigmaHourly);
  const ticks = timeTicks(g.tMax);
  const fog = clampY(g.fog);
  const showDots = option.slices <= 64;
  const label = `Staircase of ${option.slices} step${option.slices === 1 ? "" : "s"} over ${duration(option.durationHours)}: the position's value falls from ${usd(screenUsd)} to zero as each step is sold${
    fog.length ? ", inside a band showing how far the unsold part's value could swing (90%)" : ""
  }.`;
  return (
    <figure className="m-0">
      <div className={`relative w-full ${compact ? "h-44" : "h-64 sm:h-80"} pl-14 pr-2 pb-7 pt-3`}>
        <div className="relative h-full w-full">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={label}>
            {[0, 0.5, 1].map((y) => (
              <line key={y} x1={0} x2={W} y1={y * H} y2={y * H} stroke="var(--color-line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {ticks.map((t) => (
              <line key={t} x1={(t / g.tMax) * W} x2={(t / g.tMax) * W} y1={0} y2={H} stroke="var(--color-line)" strokeWidth={1} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
            ))}
            {fog.length > 0 && <path d={toPath(fog, W, H, true)} fill="var(--color-fog)" fillOpacity={0.2} stroke="var(--color-fog)" strokeOpacity={0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" />}
            <path
              key={`${option.slices}-${option.gapHours}`}
              d={toPath(g.stairs, W, H)}
              pathLength={1}
              className="draw-stairs"
              fill="none"
              stroke={option.slices === 1 ? "var(--color-jump)" : "var(--color-exit)"}
              strokeWidth={3}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {showDots &&
            g.sales.map((x, i) => (
              <span
                key={i}
                aria-hidden="true"
                className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-exit"
                style={{ left: `${x * 100}%`, top: `${((i + 1) / option.slices) * 100}%` }}
              />
            ))}
          {/* y labels */}
          {[
            [0, usd(screenUsd, { compact: true })],
            [0.5, usd(screenUsd / 2, { compact: true })],
            [1, "$0"],
          ].map(([y, l]) => (
            <span key={String(y)} aria-hidden="true" className="ledger absolute -left-14 w-12 -translate-y-1/2 text-right text-caption text-muted" style={{ top: `${Number(y) * 100}%` }}>
              {l}
            </span>
          ))}
          {/* x labels */}
          {ticks.map((t, i) => (
            <span
              key={t}
              aria-hidden="true"
              className={`ledger absolute top-full mt-1.5 whitespace-nowrap text-caption text-muted ${i === 0 ? "" : t / g.tMax > 0.9 ? "-translate-x-full" : "-translate-x-1/2"}`}
              style={{ left: `${(t / g.tMax) * 100}%` }}
            >
              {t === 0 ? "now" : `+${duration(t)}`}
            </span>
          ))}
        </div>
      </div>
      {!compact && (
        <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-caption text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-0.5 w-5" style={{ background: option.slices === 1 ? "var(--color-jump)" : "var(--color-exit)" }} />
            <span>
              {symbol} you still hold, at today&apos;s CoinGecko price
            </span>
          </span>
          {fog.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block h-2.5 w-5 rounded-sm" style={{ background: "color-mix(in srgb, var(--color-fog) 30%, transparent)" }} />
              Where its value could drift, 9 times in 10 (estimate from 90 days of hourly prices)
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}
