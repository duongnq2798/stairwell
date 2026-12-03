"use client";

import { amount as fmtAmount, pct, price, usd } from "@/lib/format";
import { GRADE_BANDS, typical, type Candle } from "@/lib/report-math";
import type { ReportData } from "@/lib/report";
import type { Source } from "@/lib/types";
import { SourceChip } from "./source-chip";
import { Term } from "./term";
import { Untrusted } from "./untrusted";
import { niceTicks, useWidth } from "./use-width";

type Sources = Record<string, Source>;

const GRADE_TONE: Record<string, string> = { A: "bg-exit text-exit-ink", B: "bg-exit-soft text-exit", C: "bg-fog-soft text-caution", D: "bg-jump-soft text-jump", F: "bg-jump text-white" };

function signed(x: number | null, digits = 2): string {
  if (x === null || !Number.isFinite(x)) return "n/a";
  return `${x > 0 ? "+" : x < 0 ? "−" : ""}${pct(Math.abs(x), digits)}`;
}

function utc(ms: number): string {
  return new Date(ms).toISOString().slice(5, 16).replace("T", " ");
}

function span(ms: number): string {
  const h = ms / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))} min`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} h`;
  return `${(h / 24).toFixed(1)} days`;
}

export function ReportCard({ data }: { data: ReportData }) {
  const sources = Object.fromEntries(data.sources.map((s) => [s.id, s])) as Sources;
  const r = data.report;
  const sym = <Untrusted text={data.token.symbol} max={12} />;
  const lostUsd = r.impact !== null ? (r.receivedUsd / (1 - r.impact)) * r.impact : null;
  return (
    <div className="space-y-8">
      <section aria-labelledby="grade" className="grid gap-6 rounded-card border border-line bg-surface p-4 sm:p-6 lg:grid-cols-[auto_1fr]">
        <div className="flex items-center gap-4 lg:flex-col lg:items-start">
          <div className={`grid size-24 place-items-center rounded-card font-display text-[3.5rem] leading-none font-extrabold ${r.grade ? GRADE_TONE[r.grade] : "bg-sunk text-muted"}`} aria-hidden="true">
            {r.grade ?? "?"}
          </div>
          <p className="max-w-[16ch] text-caption text-muted">
            The grade counts only what the seller&apos;s own selling cost, not the market&apos;s moves. Our bands: {GRADE_BANDS.map(([g, m]) => `${g} ≤ ${pct(m, m < 0.01 ? 1 : 1)}`).join(", ")}, else F.
          </p>
        </div>
        <div>
          <h2 id="grade" className="text-title">
            {r.grade ? <>Grade {r.grade}: </> : null}
            {lostUsd !== null && r.impact !== null ? (
              r.impact > 0 ? (
                <>
                  this seller&apos;s own selling cost {usd(lostUsd)}, about {per100(r.impact)} for every $100 sold.
                </>
              ) : (
                <>this seller got {pct(-r.impact, 2)} more than the market price at each moment.</>
              )
            ) : (
              <>no market prices to compare the sales with.</>
            )}
          </h2>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <Metric label="Sold" value={<>{fmtAmount(r.totalSold)} {sym}</>} sub={`in ${r.fills.length} sale${r.fills.length === 1 ? "" : "s"} over ${span(r.lastAt - r.firstAt)}`} />
            <Metric label="Received" value={usd(r.receivedUsd)} sub={`average ${price(r.avgPrice)}`} chip={<SourceChip id={data.fillsSourceId} sources={sources} />} />
            <Metric label="What their own selling cost" value={signed(r.impact === null ? null : -r.impact)} sub={<>against the market at each sale (<Term k="impact">impact</Term>)</>} tone={r.impact !== null && r.impact > 0.01 ? "jump" : undefined} chip={<SourceChip id={data.candlesSourceId} sources={sources} />} />
            <Metric label={<>Against the <Term k="arrival">starting price</Term></>} value={signed(r.shortfall === null ? null : -r.shortfall)} sub={`${price(r.arrivalPrice)} at the first sale`} tone={r.shortfall !== null && r.shortfall > 0.02 ? "jump" : undefined} />
            <Metric label={<><Term k="luck">Luck</Term>: how the market moved</>} value={signed(r.timing)} sub="not the seller's doing" />
            <Metric label={<>Against the average market price (<Term k="vwap">VWAP</Term>)</>} value={signed(r.vsVwap)} sub={`${price(r.vwap)} while they sold`} />
            <Metric label="Their share of all trading meanwhile" value={r.participation === null ? "n/a" : pct(r.participation, r.participation < 0.01 ? 2 : 1)} sub={r.windowVolumeUsd ? `of ${usd(r.windowVolumeUsd, { compact: true })} traded` : undefined} />
            <Metric
              label="Selling the same amount at once, today"
              value={data.nowQuote ? usd(data.nowQuote.outUsd) : "n/a"}
              sub="today's quote, not then"
              chip={data.nowQuote ? <SourceChip id={data.nowQuote.sourceId} sources={sources} /> : null}
            />
          </dl>
          <p className="mt-5 text-caption text-muted">
            Shortfall against the arrival price = impact and market move together: (1 − shortfall) = (1 − impact) × (1 + move). Prices are the {data.timeframe} candles of{" "}
            {data.pool ? <Untrusted text={data.pool.name} max={40} /> : "the top pool"} on CoinGecko, typical price (high + low + close) / 3; in a minute with no trade,
            the last close.
            {r.marked < r.fills.length && <> {r.fills.length - r.marked} fill{r.fills.length - r.marked === 1 ? "" : "s"} fell where the pool was silent for hours and {r.fills.length - r.marked === 1 ? "is" : "are"} left out of the impact and move.</>}
          </p>
        </div>
      </section>

      <section aria-labelledby="tape" className="rounded-card border border-line bg-surface p-4 sm:p-6">
        <h2 id="tape" className="text-title">
          Every sale against the market price
        </h2>
        <p className="mt-1 text-small text-muted">
          The line is the market price (the pool&apos;s); each dot is one sale at the price it got, bigger for more dollars. Dots under the line sold below the market at that moment.
        </p>
        <Tape data={data} />
      </section>

      <section aria-labelledby="fills" className="overflow-hidden rounded-card border border-line bg-surface">
        <h2 id="fills" className="px-4 pt-4 text-title sm:px-6 sm:pt-6">
          The fills
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[46rem] border-collapse whitespace-nowrap text-small">
            <thead>
              <tr className="border-b border-line text-left text-caption text-muted">
                <th scope="col" className="px-4 py-2 font-medium sm:px-6">UTC</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Sold</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Received</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Price</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Market</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Vs market</th>
                <th scope="col" className="px-4 py-2 text-right font-medium sm:px-6">Transaction</th>
              </tr>
            </thead>
            <tbody>
              {r.fills.slice(0, 200).map((f, i) => (
                <tr key={`${f.sig}-${i}`} className="border-b border-line last:border-0">
                  <td className="ledger px-4 py-2 text-ink sm:px-6">{utc(f.at)}</td>
                  <td className="ledger px-3 py-2 text-right text-ink">{fmtAmount(f.sold)}</td>
                  <td className="ledger px-3 py-2 text-right text-ink">{usd(f.receivedUsd)}</td>
                  <td className="ledger px-3 py-2 text-right text-ink">{price(f.price)}</td>
                  <td className="ledger px-3 py-2 text-right text-muted">{price(f.market)}</td>
                  <td className={`ledger px-3 py-2 text-right ${f.slip !== null && f.slip > 0.01 ? "text-jump" : f.slip !== null && f.slip < 0 ? "text-exit" : "text-ink"}`}>{f.slip === null ? "n/a" : signed(-f.slip)}</td>
                  <td className="ledger px-4 py-2 text-right sm:px-6">
                    <a href={`https://solscan.io/tx/${f.sig}`} target="_blank" rel="noreferrer" className="text-exit underline underline-offset-2">
                      {f.sig.slice(0, 6)}…{f.sig.slice(-4)}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {r.fills.length > 200 && <p className="px-4 py-3 text-caption text-muted sm:px-6">Showing the first 200 of {r.fills.length} fills; every fill is in the numbers above.</p>}
      </section>
    </div>
  );
}

function Metric({ label, value, sub, tone, chip }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; tone?: "jump"; chip?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className={`ledger mt-0.5 text-body ${tone === "jump" ? "text-jump" : "text-ink"}`}>
        {value} {chip}
      </dd>
      {sub && <dd className="text-caption text-muted">{sub}</dd>}
    </div>
  );
}

function Tape({ data }: { data: ReportData }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const r = data.report;
  const candles: Candle[] = data.candles;
  const h = 260;
  const t0 = Math.min(r.firstAt, candles[0]?.[0] * 1000 || r.firstAt);
  const t1 = Math.max(r.lastAt, (candles[candles.length - 1]?.[0] ?? 0) * 1000, t0 + 60_000);
  const prices = [...candles.map(typical), ...r.fills.map((f) => f.price), ...(r.vwap ? [r.vwap] : [])].filter((x) => x > 0);
  const lo = Math.min(...prices) * 0.995;
  const hi = Math.max(...prices) * 1.005;
  // Room for the longest price label (tiny prices print many zeros).
  const labelChars = Math.max(...niceTicks(lo, hi, 4).map((v) => price(v).length));
  const m = { l: Math.max(56, labelChars * 7 + 12), r: 12, t: 12, b: 28 };
  const X = (ms: number) => m.l + ((ms - t0) / (t1 - t0)) * (w - m.l - m.r);
  const Y = (p: number) => m.t + (1 - (p - lo) / (hi - lo)) * (h - m.t - m.b);
  const maxUsd = Math.max(...r.fills.map((f) => f.receivedUsd));
  const line = candles.map((c) => `${X(c[0] * 1000).toFixed(1)},${Y(typical(c)).toFixed(1)}`).join(" ");
  const xt = niceTicks(t0, t1, 4);
  return (
    <div ref={ref} className="mt-4 min-w-0">
      {w === 0 ? (
        <div style={{ height: h }} />
      ) : (
        <svg width={w} height={h} role="img" aria-label={`${r.fills.length} fills against the pool price; VWAP ${price(r.vwap)}`} className="block">
          {niceTicks(lo, hi, 4).map((v) => (
            <g key={v}>
              <line x1={m.l} x2={w - m.r} y1={Y(v)} y2={Y(v)} stroke="var(--color-line)" />
              <text x={m.l - 6} y={Y(v) + 4} textAnchor="end" className="fill-[var(--color-muted)] font-mono text-[11px]">
                {price(v)}
              </text>
            </g>
          ))}
          {xt.map((t) => (
            <text key={t} x={X(t)} y={h - 8} textAnchor="middle" className="fill-[var(--color-muted)] font-mono text-[11px]">
              {new Date(t).toISOString().slice(11, 16)}
            </text>
          ))}
          {r.vwap && (
            <g>
              <line x1={X(r.firstAt)} x2={X(r.lastAt)} y1={Y(r.vwap)} y2={Y(r.vwap)} stroke="var(--color-fog)" strokeDasharray="5 4" strokeWidth={1.5} />
              <text x={X(r.lastAt)} y={Y(r.vwap) - 5} textAnchor="end" className="fill-[var(--color-caution)] text-[11px]">
                VWAP
              </text>
            </g>
          )}
          {line && <polyline points={line} fill="none" stroke="var(--color-ink)" strokeWidth={1.5} />}
          {r.fills.map((f, i) => {
            const rad = 3 + 7 * Math.sqrt(f.receivedUsd / maxUsd);
            const color = f.slip === null ? "var(--color-muted)" : f.slip > 0.01 ? "var(--color-jump)" : f.slip > 0.003 ? "var(--color-fog)" : "var(--color-exit)";
            return (
              <circle key={`${f.sig}-${i}`} cx={X(f.at)} cy={Y(f.price)} r={rad} fill={color} fillOpacity={0.75} stroke="var(--color-surface)" strokeWidth={1}>
                <title>{`${utc(f.at)} UTC · ${usd(f.receivedUsd)} at ${price(f.price)}${f.market ? `, market ${price(f.market)}` : ""}`}</title>
              </circle>
            );
          })}
        </svg>
      )}
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted">
        <li><span className="mr-1 inline-block h-0.5 w-4 bg-ink align-middle" />pool price ({data.timeframe}, CoinGecko)</li>
        <li><span className="mr-1 inline-block w-4 border-t-2 border-dashed border-fog align-middle" />interval VWAP</li>
        <li><span className="mr-1 inline-block size-2.5 rounded-full bg-exit align-middle" />gave up ≤ 0.3%</li>
        <li><span className="mr-1 inline-block size-2.5 rounded-full bg-fog align-middle" />≤ 1%</li>
        <li><span className="mr-1 inline-block size-2.5 rounded-full bg-jump align-middle" />more</li>
      </ul>
    </div>
  );
}

/** A loss share said per $100 sold: 0.012 -> "$1.20", 0.00019 -> "1.9 cents". */
function per100(share: number): string {
  const dollars = share * 100;
  if (dollars >= 1) return usd(dollars);
  const cents = dollars * 100;
  return `${cents < 10 ? cents.toFixed(1) : Math.round(cents)} cents`;
}
