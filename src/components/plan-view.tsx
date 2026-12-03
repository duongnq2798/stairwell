"use client";

import { useMemo, useState } from "react";
import { amount as fmtAmount, pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { Plan, PlanOption, Source } from "@/lib/types";
import { DotChance } from "./dot-chance";
import { Landing } from "./landing";
import { PriceSlide } from "./price-slide";
import { RiskLab } from "./risk-lab";
import { RunSheet } from "./run-sheet";
import { SourceChip } from "./source-chip";
import { StairsChart } from "./stairs-chart";
import { Term } from "./term";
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
            The plan{chosen.slices > 1 ? `: ${chosen.slices} smaller sales` : ": one sale, now"}
          </h2>
          <p className="mt-1 text-small text-muted">
            {chosen.slices === 1
              ? "Everything is sold in one swap, now. No waiting, so the price can't move on you, but the whole amount hits the pools at once."
              : `One sale every ${duration(chosen.gapHours)}. Each is about ${pct(chosen.participation, 0)} of what others trade in between, so the price has time to recover.`}
          </p>
          <div className="mt-4">
            <StairsChart option={chosen} screenUsd={plan.position.screenUsd} sigmaHourly={plan.history.sigmaHourly} symbol={sym} />
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-5 sm:grid-cols-4">
            <Stat label="Each sale">
              <TokenAmount raw={chosen.sliceRaw} decimals={plan.token.decimals} /> <span className="text-muted">≈ {usd(chosen.sliceUsd, { compact: true })}</span>
            </Stat>
            <Stat label={<Term k="impact">Price drop per sale</Term>}>{chosen.slicePriceImpactPct === null ? "n/a" : pct(chosen.slicePriceImpactPct / 100, 2)}</Stat>
            <Stat label="Done in">{chosen.slices === 1 ? "one swap" : duration(chosen.durationHours)}</Stat>
            <Stat label="Sold through">{chosen.route.length ? chosen.route.slice(0, 3).join(", ") : "n/a"}</Stat>
          </dl>
        </div>
        <div className="rounded-card border border-line bg-surface p-4 sm:p-6">
          <h2 className="text-title">What you end up with</h2>
          <p className="mt-1 mb-5 text-small text-muted">
            Dollars (<Term k="usdc">USDC</Term>) in your wallet at the end, from live <Term k="jupiter">Jupiter</Term> quotes.
          </p>
          <Landing jump={jump} stairs={chosen.slices > 1 ? chosen : null} screenUsd={plan.position.screenUsd} sources={sources} />
          {chosen.slices > 1 && <BreakEven option={chosen} jump={jump} />}
        </div>
      </section>

      <PriceSlide options={plan.options} selected={chosen.slices} symbol={sym} />

      <section aria-labelledby="choices">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="choices" className="text-h2">
              Every way to sell it
            </h2>
            <p className="mt-1 max-w-[62ch] text-small text-muted">
              Sell in 1 piece, 2, 4, 8… Each row asks Jupiter what it would pay right now for one piece of that size, times the number of pieces. Pick a
              row to draw it.
              {plan.pick && <> &quot;Pick&quot; marks the fewest pieces within 0.5% of the best price (our rule: fewer sales, nearly the same money).</>}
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
      <p className="sign text-caution">
        <Term k="breakeven">Break-even</Term>
      </p>
      <p className="mt-1 text-body text-ink">
        {fall > 0 ? (
          <>
            The stairs pay more than the jump unless the price falls more than <strong className="ledger">{pct(fall, fall < 0.01 ? 2 : 1)}</strong> on average while
            you sell.
          </>
        ) : (
          <>The stairs are quoted below the jump: jumping is better even if the price holds.</>
        )}
      </p>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-small">
        {option.chanceWorseThanOnce !== null && (
          <>
            <dt className="text-muted">Chance the stairs end worse than jumping (if the price has no direction)</dt>
            <dd className="ledger text-ink">{chance(option.chanceWorseThanOnce)}</dd>
          </>
        )}
        {r && r.belowBreakEven !== null && (
          <>
            <dt className="text-muted">
              Started at each of the last {r.starts.toLocaleString("en-US")} hours (<Term k="replay">replay</Term>): times it ended worse than jumping
            </dt>
            <dd className="ledger text-ink">{chance(r.belowBreakEven)}</dd>
          </>
        )}
      </dl>
      {r && r.belowBreakEven !== null && r.starts > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-caption text-muted">Out of every 100 past starts:</p>
          <DotChance share={r.belowBreakEven} starts={r.starts} size="sm" />
        </div>
      )}
    </div>
  );
}

function chance(p: number): string {
  if (p <= 0) return "never";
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
        <caption className="sr-only">Every plan we quoted, from one sale to the most pieces</caption>
        <thead>
          <tr className="border-b border-line text-left text-caption text-muted">
            <th scope="col" className="px-4 py-3 font-medium">Sales</th>
            <th scope="col" className="px-3 py-3 font-medium">Each sale</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">You end up with</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">Lost</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">Takes</th>
            <th scope="col" className="px-3 py-3 font-medium text-right">
              Price may move
              <br />
              (9 times in 10)
            </th>
            <th scope="col" className="px-3 py-3 font-medium text-right">
              Ended worse than jumping
              <br />
              (past 90 days)
            </th>
            <th scope="col" className="px-4 py-3 font-medium text-right">
              Others sold this big,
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
        Lost = what a price screen says the position is worth ({usd(screen)}, CoinGecko) minus what you end up with; a plus means Jupiter pays more. Price may
        move: how far the average sale price could go, 9 times in 10, while you sell (from 90 days of hourly prices, assuming no direction). Ended worse: the
        same plan started at every hour of the last 90 days, with the prices that really happened.
      </p>
    </div>
  );
}

function Stat({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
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
