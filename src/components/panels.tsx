import { barHeights } from "@/lib/chart";
import { pct, usd } from "@/lib/format";
import type { Plan, Source } from "@/lib/types";
import { SourceChip } from "./source-chip";
import { Term } from "./term";
import { Untrusted } from "./untrusted";

type Sources = Record<string, Source>;

/** What the market absorbs: 30 days of DEX volume in the pools we read, against the pace cap. */
export function MarketPanel({ plan, sources }: { plan: Plan; sources: Sources }) {
  const v = plan.volume;
  const days = v.days;
  const h = barHeights(days.map((d) => d.usd));
  const max = Math.max(0, ...days.map((d) => d.usd));
  const capUsd = v.typicalDayUsd !== null ? v.typicalDayUsd * plan.input.participation : null;
  const capY = capUsd !== null && max > 0 ? Math.min(1, capUsd / max) : null;
  const one = plan.options.find((o) => o.slices === 1);
  return (
    <section aria-labelledby="market" className="rounded-card border border-line bg-surface p-4 sm:p-6">
      <p className="sign text-exit">The pace</p>
      <h2 id="market" className="mt-1 text-title">
        What the market takes in a day
      </h2>
      <p className="mt-1 text-small text-muted">
        Each step is at most {pct(plan.input.participation, 0)} of what others trade in the meantime (the <Term k="pace">pace</Term>), so your sales never flood the{" "}
        <Term k="pool">pool</Term>. Bars: dollars traded per day, last 30 days. Big sellers call this a participation cap.
      </p>
      {days.length > 0 ? (
        <div className="mt-5">
          <div className="relative flex h-32 items-end gap-[2px]" role="img" aria-label={`Daily volume over ${days.length} days, median ${usd(v.typicalDayUsd)}, quietest ${usd(v.quietDayUsd)}`}>
            {h.map((x, i) => (
              <div key={days[i].t} className="flex-1 rounded-t-[2px] bg-deep" style={{ height: `${Math.max(1, x * 100)}%` }} title={`${new Date(days[i].t * 1000).toISOString().slice(0, 10)}: ${usd(days[i].usd)}`} />
            ))}
            {capY !== null && (
              <div aria-hidden="true" className="absolute inset-x-0 border-t-2 border-exit" style={{ bottom: `${capY * 100}%` }}>
                <span className="absolute right-0 -translate-y-full bg-surface pl-1 text-caption text-exit">plan&apos;s daily pace {usd(capUsd, { compact: true })}</span>
              </div>
            )}
          </div>
          <p className="ledger mt-1 flex justify-between text-caption text-muted">
            <span>{new Date(days[0].t * 1000).toISOString().slice(5, 10)}</span>
            <span>{new Date(days[days.length - 1].t * 1000).toISOString().slice(5, 10)} UTC</span>
          </p>
        </div>
      ) : (
        <p className="mt-5 rounded-card border border-dashed border-line-strong p-4 text-small text-muted">No daily volume history for this token&apos;s pools. Steps fall back to the 5-minute minimum gap.</p>
      )}
      <dl className="mt-5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-small">
        <dt className="text-muted">A typical day&apos;s trading on Solana exchanges (middle of {days.length} days)</dt>
        <dd className="ledger text-ink">
          {usd(v.typicalDayUsd)} <SourceChip id={v.sourceId} sources={sources} />
        </dd>
        <dt className="text-muted">Quietest day</dt>
        <dd className="ledger text-ink">{usd(v.quietDayUsd)}</dd>
        {one && one.participation !== null && (
          <>
            <dt className="text-muted">Selling it all at once would be</dt>
            <dd className="ledger text-ink">{pct(one.participation, one.participation < 0.01 ? 2 : 0)} of a typical day</dd>
          </>
        )}
        {plan.globalVolume && (
          <>
            <dt className="text-muted">Including big exchanges like Binance (typical day, 90 days)</dt>
            <dd className="ledger text-ink">
              {usd(plan.globalVolume.typicalDayUsd, { compact: true })} <SourceChip id={plan.globalVolume.sourceId} sources={sources} />
            </dd>
          </>
        )}
        {plan.trades && (
          <>
            <dt className="text-muted">
              Largest sell in the top pool, {plan.trades.capped && plan.trades.windowFrom ? `since ${plan.trades.windowFrom.slice(11, 16)} UTC` : "last 24 h"}
            </dt>
            <dd className="ledger text-ink">
              {plan.trades.largestSellUsd === null ? `none over ${usd(plan.trades.thresholdUsd)}` : usd(plan.trades.largestSellUsd)}{" "}
              <SourceChip id={plan.trades.sourceId} sources={sources} />
            </dd>
          </>
        )}
      </dl>
      {v.pools.length > 0 && (
        <p className="mt-4 text-caption text-muted">
          Pools read:{" "}
          {v.pools.map((p, i) => (
            <span key={p.address}>
              {i > 0 && " · "}
              <Untrusted text={p.name} max={22} /> ({p.dex})
            </span>
          ))}
          {v.coverage !== null && <> — {pct(v.coverage, 0)} of the token&apos;s 24 h volume. Volume in other pools is left out, so the pace errs slow.</>}{" "}
          <SourceChip id={v.poolsSourceId} sources={sources} />
        </p>
      )}
    </section>
  );
}

/** While you walk down: the price history the risk numbers come from. */
export function RiskPanel({ plan, sources }: { plan: Plan; sources: Sources }) {
  const hst = plan.history;
  const pick = plan.options.find((o) => o.slices === plan.pick) ?? null;
  const pts = hst.spark;
  const lo = Math.min(...pts.map((p) => p[1]));
  const hi = Math.max(...pts.map((p) => p[1]));
  const t0 = pts[0]?.[0] ?? 0;
  const t1 = pts[pts.length - 1]?.[0] ?? 1;
  const path = pts
    .map(([t, p], i) => `${i ? "L" : "M"}${(((t - t0) / (t1 - t0 || 1)) * 300).toFixed(1)} ${(hi > lo ? (1 - (p - lo) / (hi - lo)) * 80 : 40).toFixed(1)}`)
    .join(" ");
  const daily = hst.sigmaHourly !== null ? hst.sigmaHourly * Math.sqrt(24) : null;
  return (
    <section aria-labelledby="risk" className="rounded-card border border-line bg-surface p-4 sm:p-6">
      <p className="sign text-caution">The risk</p>
      <h2 id="risk" className="mt-1 text-title">
        The price keeps moving while you walk down
      </h2>
      <p className="mt-1 text-small text-muted">
        A <Term k="quote">quote</Term> is a snapshot. Every hour you wait, the price can move up or down. These numbers come from{" "}
        {hst.kind === "coin-market-chart" ? "90 days of CoinGecko hourly prices (all venues)" : hst.kind === "pool-ohlcv" ? "the top pool's hourly candles on CoinGecko" : "no history"}.
      </p>
      {pts.length > 1 && (
        <svg viewBox="0 0 300 80" preserveAspectRatio="none" className="mt-4 h-20 w-full" role="img" aria-label={`Price over the last ${Math.round(hst.hours / 24)} days, ${hst.changePct !== null ? pct(hst.changePct) : ""} change`}>
          <path d={path} fill="none" stroke="var(--color-ink)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-small">
        <dt className="text-muted">The price usually moves about this much in an hour</dt>
        <dd className="ledger text-ink">
          {pct(hst.sigmaHourly, 2)} <SourceChip id={hst.sourceId} sources={sources} />
        </dd>
        <dt className="text-muted">…and in a day</dt>
        <dd className="ledger text-ink">{pct(daily, 1)}</dd>
        <dt className="text-muted">Change over the last {Math.round(hst.hours / 24)} days</dt>
        <dd className={`ledger ${hst.changePct !== null && hst.changePct < 0 ? "text-jump" : "text-ink"}`}>{hst.changePct === null ? "n/a" : `${hst.changePct > 0 ? "+" : ""}${pct(hst.changePct)}`}</dd>
        {pick?.replay && (
          <>
            <dt className="text-muted">
              Our plan, <Term k="replay">tried from each</Term> of the last {pick.replay.starts.toLocaleString("en-US")} hours: worst result
            </dt>
            <dd className="ledger text-jump">{pct(pick.replay.worst - 1)}</dd>
            <dt className="text-muted">9 times in 10 it ended between</dt>
            <dd className="ledger text-ink">
              {pct(pick.replay.p5 - 1)} and {pick.replay.p95 >= 1 ? "+" : ""}
              {pct(pick.replay.p95 - 1)}
            </dd>
          </>
        )}
      </dl>
      {hst.changePct !== null && Math.abs(hst.changePct) > 0.15 && (
        <p className="mt-4 text-caption text-muted">
          The price {hst.changePct < 0 ? "fell" : "rose"} {pct(Math.abs(hst.changePct), 0)} over this window, so the replay leans {hst.changePct < 0 ? "negative: slow plans look worse" : "positive: slow plans look better"} than a market without a trend. History is not a forecast.
        </p>
      )}
    </section>
  );
}

/** Every API call behind the page, in order. Each number's chip links here. */
export function SourcesList({ sources, generatedAt, jsonHref }: { sources: Source[]; generatedAt: string; jsonHref?: string }) {
  return (
    <section aria-labelledby="sources" className="rounded-card border border-line bg-surface p-4 sm:p-6">
      <p className="sign text-muted">Sources</p>
      <h2 id="sources" className="mt-1 text-title">
        Every number, and the call it came from
      </h2>
      <p className="mt-1 text-small text-muted">
        Built {new Date(generatedAt).toISOString().replace("T", " ").slice(0, 19)} UTC. Chips on the page (CG, JUP) link here. Hosts and keys are left out; all calls are made by our server.
        {jsonHref && (
          <>
            {" "}
            <a href={jsonHref} className="text-exit underline" target="_blank" rel="noopener">
              Check the maths: this plan as JSON
            </a>{" "}
            (rebuilt live, so the numbers move).
          </>
        )}
      </p>
      <ol className="mt-4 divide-y divide-line text-small">
        {sources.map((s) => (
          <li key={s.id} id={s.id} className="grid scroll-mt-24 gap-x-4 py-2 sm:grid-cols-[3rem_1fr_auto] target:bg-exit-soft">
            <span className="ledger text-muted">{s.id}</span>
            <span>
              <span className="text-ink">{s.label}</span>
              <br />
              <code className="ledger break-all text-caption text-muted">{s.endpoint}</code>
            </span>
            <span className="ledger text-caption text-muted">{s.fetchedAt.slice(11, 19)} UTC</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
