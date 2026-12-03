import { centsOfDollar, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { PlanOption, Source } from "@/lib/types";
import { SourceChip } from "./source-chip";

/**
 * Where each way down lands: USDC from the jump (one live quote) against USDC from the staircase
 * (slice quotes × steps), with the staircase's spread over past starts (history replay).
 */
export function Landing({
  jump,
  stairs,
  screenUsd,
  sources,
}: {
  jump: PlanOption | undefined;
  stairs: PlanOption | null;
  screenUsd: number;
  sources: Record<string, Source>;
}) {
  const r = stairs?.replay ?? null;
  const hi = Math.max(screenUsd, stairs?.proceedsUsd && r ? stairs.proceedsUsd * r.p95 : 0, stairs?.proceedsUsd ?? 0, jump?.proceedsUsd ?? 0);
  const scale = (v: number) => `${Math.max(0, Math.min(100, (v / (hi * 1.02)) * 100))}%`;

  return (
    <div className="space-y-5">
      <div className="relative">
        <Row
          tone="jump"
          title="Jump: sell it all now, in one sale"
          value={jump?.proceedsUsd ?? null}
          screenUsd={screenUsd}
          scale={scale}
          sub={jump?.proceedsUsd != null ? lossText(screenUsd - jump.proceedsUsd, screenUsd, "") : "Jupiter found no buyer for the whole position at once"}
          chip={<SourceChip id={jump?.quoteSourceId} sources={sources} />}
        />
      </div>
      {stairs && (
        <div className="relative">
          <Row
            tone="exit"
            title={`Stairs: ${stairs.slices} smaller sales over ${duration(stairs.durationHours)}`}
            value={stairs.proceedsUsd}
            screenUsd={screenUsd}
            scale={scale}
            sub={
              stairs.proceedsUsd != null
                ? lossText(screenUsd - stairs.proceedsUsd, screenUsd, ", if the price holds")
                : "Jupiter found no buyer for this size of piece"
            }
            whisker={stairs.proceedsUsd != null && r ? { lo: stairs.proceedsUsd * r.p5, hi: stairs.proceedsUsd * r.p95, worst: stairs.proceedsUsd * r.worst } : null}
            chip={<SourceChip id={stairs.quoteSourceId} sources={sources} />}
          />
        </div>
      )}
      <p className="text-caption text-muted">
        Each bar is the dollars (USDC) you&apos;d end up with, after network fees. The dotted line is what a price screen says the position is worth today ({usd(screenUsd)}, CoinGecko).
        {r && stairs?.proceedsUsd != null && (
          <>
            {" "}
            The amber line shows where the stairs ended 9 times in 10 when started at any hour of the last 90 days; the tick is the worst of those.
          </>
        )}
      </p>
    </div>
  );
}

function Row({
  tone,
  title,
  value,
  screenUsd,
  scale,
  sub,
  whisker,
  chip,
}: {
  tone: "jump" | "exit";
  title: string;
  value: number | null;
  screenUsd: number;
  scale: (v: number) => string;
  sub: string;
  whisker?: { lo: number; hi: number; worst: number } | null;
  chip: React.ReactNode;
}) {
  const color = tone === "jump" ? "var(--color-jump)" : "var(--color-exit)";
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-small font-medium text-ink">{title}</p>
        <p className="ledger text-lead text-ink">
          {value === null ? "no route" : usd(value)} {chip}
        </p>
      </div>
      <div className="relative mt-1.5 h-7 rounded-sm bg-sunk">
        {value !== null && <div className="absolute inset-y-0 left-0 rounded-sm" style={{ width: scale(value), background: color }} />}
        {whisker && (
          <>
            <div
              aria-hidden="true"
              className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full"
              style={{ left: scale(whisker.lo), width: `calc(${scale(whisker.hi)} - ${scale(whisker.lo)})`, background: "var(--color-fog)" }}
            />
            <div aria-hidden="true" className="absolute inset-y-1 w-0.5 rounded-full" style={{ left: scale(whisker.worst), background: "var(--color-fog)" }} />
          </>
        )}
        <div aria-hidden="true" className="absolute -inset-y-1 border-l-2 border-dotted border-ink" style={{ left: scale(screenUsd) }} />
      </div>
      <p className="mt-1 text-caption text-muted">
        {sub}
        {whisker && ` · in the past 90 days, 9 times in 10 between ${usd(whisker.lo)} and ${usd(whisker.hi)} · worst ${usd(whisker.worst)}`}
      </p>
    </div>
  );
}

function lossText(cost: number, screenUsd: number, tail: string): string {
  if (cost <= 0) return `Jupiter pays ${usd(-cost)} more than the screen price${tail}`;
  return `you lose ${usd(cost)}: ${centsOfDollar(cost / screenUsd)}${tail}`;
}
