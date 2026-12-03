"use client";

import { usd } from "@/lib/format";
import type { PlanOption } from "@/lib/types";
import { Term } from "./term";
import { niceTicks, useWidth } from "./use-width";

/**
 * Why the stairs exist, from this plan's own quotes: cents Jupiter pays per $1 of token for one sale of each size.
 * Each point is one live quote (sliceOutUsd ÷ sliceUsd), no model. Fees are left out: this is the price alone.
 */
export function PriceSlide({
  options,
  selected,
  symbol,
  bare = false,
}: {
  options: PlanOption[];
  selected?: number;
  symbol: React.ReactNode;
  /** Chart only: no card, heading, text or pool frames (the story page tells those itself). */
  bare?: boolean;
}) {
  const pts = options
    .filter((o) => o.sliceOutUsd !== null && o.sliceUsd > 0)
    .map((o) => ({ n: o.slices, size: o.sliceUsd, kept: (o.sliceOutUsd as number) / o.sliceUsd }))
    .sort((a, b) => a.size - b.size);
  const [ref, w] = useWidth<HTMLDivElement>();
  if (pts.length < 2) return null;
  const small = pts[0];
  const big = pts[pts.length - 1];
  const h = 230;
  const m = { l: 44, r: 16, t: 34, b: 34 };
  const loK = Math.min(...pts.map((p) => p.kept));
  const hiK = Math.max(1, ...pts.map((p) => p.kept));
  const lo = Math.max(0, loK - (hiK - loK) * 0.12);
  const hi = hiK + (hiK - loK) * 0.06 + 0.001;
  const lx0 = Math.log10(small.size);
  const lx1 = Math.log10(big.size);
  const X = (s: number) => m.l + ((Math.log10(s) - lx0) / (lx1 - lx0 || 1)) * (w - m.l - m.r);
  const Y = (k: number) => m.t + (1 - (k - lo) / (hi - lo)) * (h - m.t - m.b);
  const ticks = niceTicks(lo * 100, hi * 100, 4);
  const cents = (k: number) => `${(k * 100).toFixed(k > 0.9 ? 1 : 0)}¢`;
  const drop = small.kept - big.kept;

  return (
    <section
      aria-labelledby={bare ? undefined : "why"}
      aria-label={bare ? "The bigger the sale, the worse the price" : undefined}
      className={bare ? "min-w-0" : "rounded-card border border-line bg-surface p-4 sm:p-6"}
    >
      {!bare && (
        <>
          <p className="sign text-muted">Why selling in pieces can pay more</p>
          <h2 id="why" className="mt-1 text-title">
            The bigger the sale, the worse the price
          </h2>
          <p className="mt-1 max-w-[68ch] text-small text-muted">
            Each dot is a live <Term k="quote">Jupiter quote</Term> for one sale of {symbol} of that size: how many cents you get for every $1 the screen says it&apos;s
            worth.{" "}
            {drop > 0.005 ? (
              <>
                One sale of {usd(small.size, { compact: true })} keeps <strong className="ledger text-ink">{cents(small.kept)}</strong> of each dollar; selling it all at once
                keeps <strong className="ledger text-jump">{cents(big.kept)}</strong>.
              </>
            ) : (
              <>Here the price barely changes with size: this token&apos;s pools are deep enough for the whole amount.</>
            )}
          </p>
        </>
      )}
      <div ref={ref} className={bare ? "min-w-0" : "mt-4 min-w-0"}>
        {w === 0 ? (
          <div style={{ height: h }} />
        ) : (
          <svg
            width={w}
            height={h}
            role="img"
            aria-label={`Cents per dollar from ${cents(small.kept)} for a ${usd(small.size, { compact: true })} sale to ${cents(big.kept)} for one sale of ${usd(big.size, { compact: true })}`}
            className="block"
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={m.l} x2={w - m.r} y1={Y(t / 100)} y2={Y(t / 100)} stroke="var(--color-line)" />
                <text x={m.l - 6} y={Y(t / 100) + 4} textAnchor="end" className="fill-[var(--color-muted)] font-mono text-[11px]">
                  {t}¢
                </text>
              </g>
            ))}
            {hi >= 1 && lo <= 1 && (
              <g>
                <line x1={m.l} x2={w - m.r} y1={Y(1)} y2={Y(1)} stroke="var(--color-ink)" strokeDasharray="1 3" />
                <text x={w - m.r} y={Y(1) - 5} textAnchor="end" className="fill-[var(--color-muted)] text-[11px]">
                  $1 = the screen price
                </text>
              </g>
            )}
            <polyline points={pts.map((p) => `${X(p.size)},${Y(p.kept)}`).join(" ")} fill="none" stroke="var(--color-line-strong)" strokeWidth={1.5} />
            {pts.map((p) => {
              const on = p.n === selected;
              const isBig = p === big;
              return (
                <circle
                  key={p.n}
                  cx={X(p.size)}
                  cy={Y(p.kept)}
                  r={on ? 6 : 4}
                  fill={isBig ? "var(--color-jump)" : "var(--color-exit)"}
                  stroke={on ? "var(--color-ink)" : "none"}
                  strokeWidth={on ? 2 : 0}
                >
                  <title>{`${p.n === 1 ? "All at once" : `${p.n} pieces`}: ${usd(p.size, { compact: true })} each, ${cents(p.kept)} per $1`}</title>
                </circle>
              );
            })}
            <text x={X(small.size) + 2} y={Y(small.kept) < m.t + 40 ? Y(small.kept) + 20 : Y(small.kept) - 12} className="fill-[var(--color-exit)] font-mono text-[11px] font-medium">
              smallest piece: {cents(small.kept)}
            </text>
            <text x={X(big.size) - 10} y={Y(big.kept) + 4} textAnchor="end" className="fill-[var(--color-jump)] font-mono text-[11px] font-medium">
              all at once: {cents(big.kept)}
            </text>
            <text x={m.l} y={h - 8} className="fill-[var(--color-muted)] font-mono text-[11px]">
              {usd(small.size, { compact: true })}
            </text>
            <text x={(m.l + w - m.r) / 2} y={h - 8} textAnchor="middle" className="fill-[var(--color-muted)] text-[11px]">
              size of one sale →
            </text>
            <text x={w - m.r} y={h - 8} textAnchor="end" className="fill-[var(--color-muted)] font-mono text-[11px]">
              {usd(big.size, { compact: true })}
            </text>
            <text x={4} y={14} className="fill-[var(--color-muted)] text-[11px]">
              cents you get per $1 of token
            </text>
          </svg>
        )}
      </div>
      {!bare && <PoolFrames />}
    </section>
  );
}

/** Three frames: what a pool is, what one sale does to it, what waiting does. A sketch, not data. */
export function PoolFrames({ ruled = true }: { ruled?: boolean }) {
  const frames: { title: string; text: React.ReactNode; tok: number; usd: number; out?: boolean; refill?: boolean }[] = [
    {
      title: "1. A shared pot",
      text: (
        <>
          A <Term k="pool">pool</Term> holds a token and dollars. Its price is just the ratio of the two.
        </>
      ),
      tok: 50,
      usd: 50,
    },
    {
      title: "2. Your sale drains dollars",
      text: <>You put tokens in and take dollars out. Fewer dollars left means each next token gets fewer: a big sale pays less and less as it goes.</>,
      tok: 74,
      usd: 30,
      out: true,
    },
    {
      title: "3. Waiting lets it refill",
      text: <>Other traders buy the cheap token back and bring dollars in. Wait between sales and the next one meets a refilled pot.</>,
      tok: 54,
      usd: 47,
      refill: true,
    },
  ];
  return (
    <div className={ruled ? "mt-6 border-t border-line pt-5" : ""}>
      <ol className="grid gap-4 sm:grid-cols-3">
        {frames.map((f) => (
          <li key={f.title} className="min-w-0">
            <svg viewBox="0 0 160 84" className="block h-auto w-full max-w-[14rem]" aria-hidden="true">
              <rect x={30} y={8} width={100} height={66} rx={8} fill="var(--color-sunk)" stroke="var(--color-line-strong)" />
              <rect x={42} y={74 - f.tok * 0.8} width={34} height={f.tok * 0.8} rx={3} fill="var(--color-fog)" />
              <rect x={84} y={74 - f.usd * 0.8} width={34} height={f.usd * 0.8} rx={3} fill="var(--color-exit)" />
              <text x={59} y={81} textAnchor="middle" className="fill-[var(--color-muted)] text-[7px]">
                token
              </text>
              <text x={101} y={81} textAnchor="middle" className="fill-[var(--color-muted)] text-[7px]">
                dollars
              </text>
              {f.out && (
                <g stroke="var(--color-jump)" strokeWidth={2} fill="none" strokeLinecap="round">
                  <path d="M134 40 h20 m-6 -6 l6 6 l-6 6" />
                  <path d="M6 40 h20 m-6 -6 l6 6 l-6 6" stroke="var(--color-fog)" />
                </g>
              )}
              {f.refill && (
                <g stroke="var(--color-exit)" strokeWidth={2} fill="none" strokeLinecap="round" strokeDasharray="3 3">
                  <path d="M154 40 h-20 m6 -6 l-6 6 l6 6" />
                </g>
              )}
            </svg>
            <p className="mt-2 text-small font-medium text-ink">{f.title}</p>
            <p className="mt-0.5 text-caption text-muted">{f.text}</p>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-caption text-muted">
        A sketch, not data. The stairs bet that the pot refills between sales; the{" "}
        <a href="/method" className="text-exit underline">
          method page
        </a>{" "}
        says when that bet fails.
      </p>
    </div>
  );
}
