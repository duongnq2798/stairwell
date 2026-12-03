"use client";

import { useMemo, useState } from "react";
import { amount as fmtAmount, pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { Plan, PlanOption, Source } from "@/lib/types";
import { Landing } from "./landing";
import { RiskLab } from "./risk-lab";
import { RunSheet } from "./run-sheet";
import { SourceChip } from "./source-chip";
import { StairsChart } from "./stairs-chart";
import { Untrusted } from "./untrusted";

/** Interactive part of the plan page: choose a staircase, see it drawn, compare landings, run it. */
export function PlanView({ plan }: { plan: Plan }) {
  const [slices, setSlices] = useState<number>(plan.pick ?? plan.options[0]?.slices ?? 1);
  const sources = useMemo(() => Object.fromEntries(plan.sources.map((s) => [s.id, s])) as Record<string, Source>, [plan.sources]);
  const jump = plan.options.find((o) => o.slices === 1);
  const chosen = plan.options.find((o) => o.slices === slices) ?? plan.options[0];
  const sym = <Untrusted text={plan.token.symbol} max={12} />;

  return (
    <div className="space-y-10">
      <section aria-labelledby="walk" className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
        <div className="rounded-card border border-line bg-surface p-4 sm:p-6">
          <h2 id="walk" className="text-title">
            The walk down{chosen.slices > 1 ? `: ${chosen.slices} steps` : ": one jump"}
          </h2>
          <p className="mt-1 text-small text-muted">
            {chosen.slices === 1
              ? "Everything is sold in one swap, now. No waiting, so no price drift, but the whole size hits the pools at once."
              : `One step every ${duration(chosen.gapHours)}, so each step is about ${pct(chosen.participation, 0)} of the volume that trades in between on a typical day.`}
          </p>
          <div className="mt-4">
            <StairsChart option={chosen} screenUsd={plan.position.screenUsd} sigmaHourly={plan.history.sigmaHourly} symbol={sym} />
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-5 sm:grid-cols-4">
            <Stat label="Each step sells">
              <TokenAmount raw={chosen.sliceRaw} decimals={plan.token.decimals} /> <span className="text-muted">≈ {usd(chosen.sliceUsd, { compact: true })}</span>
            </Stat>
            <Stat label="Price impact per step">{chosen.slicePriceImpactPct === null ? "n/a" : pct(chosen.slicePriceImpactPct / 100, 2)}</Stat>
            <Stat label="Done in">{chosen.slices === 1 ? "one swap" : duration(chosen.durationHours)}</Stat>
            <Stat label="Route (Jupiter)">{chosen.route.length ? chosen.route.slice(0, 3).join(", ") : "n/a"}</Stat>
          </dl>
        </div>
        <div className="rounded-card border border-line bg-surface p-4 sm:p-6">
          <h2 className="text-title">Where you land</h2>
          <p className="mt-1 mb-5 text-small text-muted">USDC in your wallet at the end, from live Jupiter quotes.</p>
          <Landing jump={jump} stairs={chosen.slices > 1 ? chosen : null} screenUsd={plan.position.screenUsd} sources={sources} />
          {chosen.slices > 1 && <BreakEven option={chosen} jump={jump} />}
        </div>
      </section>

      <section aria-labelledby="choices">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="choices" className="text-h2">
              Every way down
            </h2>
            <p className="mt-1 max-w-[62ch] text-small text-muted">
              Each row is one live Jupiter quote for one step of that size, times the number of steps. Pick a row to draw it.
              {plan.pick && <> Marked: the fewest steps within 0.5% of the best price we were quoted (our rule).</>}
            </p>
          </div>
        </div>
        <OptionsTable plan={plan} selected={chosen.slices} onSelect={setSlices} sources={sources} />
      </section>

      <RiskLab plan={plan} selected={chosen.slices} onSelect={setSlices} sources={sources} />

      <RunSheet plan={plan} option={chosen} sources={sources} />
    </div>
  );
}

function BreakEven({ option, jump }: { option: PlanOption; jump: PlanOption | undefined }) {
  if (option.breakEven === null || !jump || jump.proceedsUsd === null) return null;
  const fall = 1 - option.breakEven;
  const r = option.replay;
  return (
    <div className="mt-6 border-t border-line pt-5">
      <p className="sign text-caution">Break-even</p>
      <p className="mt-1 text-body text-ink">
        {fall > 0 ? (
          <>
            The stairs beat the jump unless the average sale price falls more than <strong className="ledger">{pct(fall, fall < 0.01 ? 2 : 1)}</strong> while you walk down.
          </>
        ) : (
          <>The stairs are quoted below the jump: jumping is better even if the price holds.</>
        )}
      </p>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-small">
        {option.chanceWorseThanOnce !== null && (
          <>
            <dt className="text-muted">Chance it ends worse than jumping (no-trend estimate)</dt>
            <dd className="ledger text-ink">{chance(option.chanceWorseThanOnce)}</dd>
          </>
        )}
        {r && r.belowBreakEven !== null && (
          <>
            <dt className="text-muted">Past starts that ended worse than jumping ({r.starts.toLocaleString("en-US")} hourly starts, 90 days)</dt>
            <dd className="ledger text-ink">{chance(r.belowBreakEven)}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

function chance(p: number): string {
  if (p <= 0) return "none";
  if (p < 0.001) return "<0.1%";
  return pct(p, p < 0.1 ? 1 : 0);
}

function OptionsTable({
  plan,
  selected,
  onSelect,
  sources,
}: {
  plan: Plan;
  selected: number;
  onSelect: (n: number) => void;
  sources: Record<string, Source>;
}) {
  const screen = plan.position.screenUsd;
  return (
    <div className="mt-5 overflow-x-auto rounded-card border border-line bg-surface">
      <table className="w-full min-w-[52rem] border-collapse whitespace-nowrap text-small">
        <caption className="sr-only">Every staircase we quoted, from one jump to the most steps</caption>
        <thead>
          <tr className="border-b border-line text-left text-caption text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Steps</th>
            <th scope="col" className="px-3 py-3 font-medium">Each step</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">You land with</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">Cost</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">Takes</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">
              Price could drift
              <br />
              (90%)
            </th>
            <th scope="col" className="px-3 py-3 font-medium text-right">
              Worse than jumping,
              <br />
              past starts
            </th>
            <th scope="col" className="px-4 py-3 font-medium text-right">
              Sells this big,
              <br />
              top pool, {plan.trades?.capped && plan.trades.windowFrom ? `since ${hhmm(plan.trades.windowFrom)} UTC` : "24 h"}
            </th>
          </tr>
        </thead>
        <tbody>
          {plan.options.map((o) => {
            const on = o.slices === selected;
            const band = o.riskSd !== null && o.riskSd > 0 ? `±${pct(Math.exp(1.645 * o.riskSd) - 1, 1)}` : o.slices === 1 ? "none" : "n/a";
            return (
              <tr key={o.slices} className={`border-b border-line last:border-0 ${on ? "bg-exit-soft" : "hover:bg-concrete"}`}>
                <th scope="row" className="px-4 py-2.5 text-left font-normal">
                  <button
                    type="button"
                    onClick={() => onSelect(o.slices)}
                    aria-pressed={on}
                    className="press inline-flex items-center gap-2 rounded-pill px-1 font-medium text-ink"
                  >
                    <span aria-hidden="true" className={`grid size-4 place-items-center rounded-full border-2 ${on ? "border-exit" : "border-line-strong"}`}>
                      {on && <span className="size-1.5 rounded-full bg-exit" />}
                    </span>
                    <span className="ledger">{o.slices === 1 ? "1 · jump" : o.slices}</span>
                    {plan.pick === o.slices && <span className="sign rounded-sm bg-exit px-1.5 py-0.5 text-[0.625rem] text-exit-ink">Pick</span>}
                  </button>
                </th>
                <td className="ledger px-3 py-2.5 text-ink">
                  {usd(o.sliceUsd, { compact: true })}
                  {o.slices > 1 && <span className="text-muted"> / {duration(o.gapHours)}</span>}
                </td>
                <td className="ledger px-3 py-2.5 text-right text-ink">
                  {o.proceedsUsd === null ? "no route" : usd(o.proceedsUsd)} <SourceChip id={o.quoteSourceId} sources={sources} />
                </td>
                <td className={`ledger px-3 py-2.5 text-right ${o.costPct !== null && o.costPct > 0.05 ? "text-jump" : "text-ink"}`}>
                  {o.costPct === null ? "n/a" : o.costPct < 0 ? `+${pct(-o.costPct, 2)}` : pct(o.costPct, o.costPct < 0.01 ? 2 : 1)}
                </td>
                <td className="ledger px-3 py-2.5 text-right text-ink">{duration(o.durationHours)}</td>
                <td className="ledger px-3 py-2.5 text-right text-caution">{band}</td>
                <td className="ledger px-3 py-2.5 text-right text-ink">
                  {o.slices === 1 ? "n/a" : o.replay?.belowBreakEven != null ? chance(o.replay.belowBreakEven) : "too long for history"}
                </td>
                <td className="ledger px-4 py-2.5 text-right text-ink">
                  {o.sellsAtLeastSlice === null ? "n/a" : `${o.sellsAtLeastSlice}${plan.trades?.capped ? "+" : ""}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-line px-4 py-3 text-caption text-muted">
        Cost = position at the CoinGecko price ({usd(screen)}) minus what you land with; a plus means Jupiter quoted above it. Price drift: the average
        sale price&apos;s 90% band over the schedule, from hourly volatility with no trend. Past starts: the same schedule replayed from every hour of the last
        90 days.
      </p>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="ledger mt-0.5 text-small text-ink">{children}</dd>
    </div>
  );
}

function hhmm(iso: string): string {
  return iso.slice(11, 16);
}

export function TokenAmount({ raw, decimals }: { raw: string; decimals: number }) {
  return <>{fmtAmount(Number(raw) / 10 ** decimals)}</>;
}
