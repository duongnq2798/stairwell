"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { centsOfDollar, pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { Plan, Source } from "@/lib/types";
import { DotChance } from "./dot-chance";
import { Landing } from "./landing";
import { PoolFrames, PriceSlide } from "./price-slide";
import { StairsChart } from "./stairs-chart";
import { Term } from "./term";
import { Untrusted } from "./untrusted";

type Scene = { key: string; eyebrow: string; title: string; body: React.ReactNode; visual: React.ReactNode };

/**
 * The plan as a story for someone who has never sold a token: one idea per scene, each with the live number that proves it.
 * Every figure comes from the same Plan object the plan page uses; nothing here is typed by hand.
 */
export function Story({ plan }: { plan: Plan }) {
  const sources = Object.fromEntries(plan.sources.map((s) => [s.id, s])) as Record<string, Source>;
  const screen = plan.position.screenUsd;
  const jump = plan.options.find((o) => o.slices === 1);
  const pick = plan.options.find((o) => o.slices === plan.pick && o.slices > 1) ?? null;
  const sym = <Untrusted text={plan.token.symbol} max={12} />;
  const lost = jump?.proceedsUsd != null ? screen - jump.proceedsUsd : null;
  const r = pick?.replay ?? null;
  const fall = pick?.breakEven != null ? 1 - pick.breakEven : null;
  const quotedAt = plan.generatedAt.slice(11, 16);

  const scenes: Scene[] = [
    {
      key: "hold",
      eyebrow: "The question",
      title: "You want to cash out",
      body: (
        <>
          <p>
            Say you hold <Money v={screen} /> of {sym}, a <Term k="token">token</Term> on Solana. A price screen says that&apos;s what it&apos;s worth. You want dollars.
          </p>
          <p>Do you sell it all now, or a little at a time?</p>
        </>
      ),
      visual: <ValueBar screen={screen} kept={null} />,
    },
    {
      key: "jump",
      eyebrow: "Option 1: the jump",
      title: "Sell it all at once",
      body:
        jump?.proceedsUsd != null && lost !== null ? (
          <>
            <p>
              <Term k="jupiter">Jupiter</Term>, which finds the best price across Solana, would pay <Money v={jump.proceedsUsd} /> for the lot right now.
            </p>
            {lost > 0 ? (
              <p>
                That&apos;s <Money v={lost} tone="jump" /> less than the screen says: you&apos;d lose {centsOfDollar(lost / screen)}.
              </p>
            ) : (
              <p>That&apos;s as much as the screen says. For this size, selling at once is fine.</p>
            )}
          </>
        ) : (
          <p>Right now Jupiter finds no buyer for the whole amount at once.</p>
        ),
      visual: <ValueBar screen={screen} kept={jump?.proceedsUsd ?? null} />,
    },
    {
      key: "why",
      eyebrow: "Why?",
      title: "Your own sale pushes the price down",
      body: (
        <>
          <p>
            Tokens are sold into a <Term k="pool">pool</Term>: a shared pot of the token and dollars. Your sale takes dollars out, so each next coin fetches a little
            less.
          </p>
          <p>A small sale barely dents the pot. A big one digs deep.</p>
        </>
      ),
      visual: <PoolFrames ruled={false} />,
    },
    {
      key: "slide",
      eyebrow: "Measured, not guessed",
      title: "The bigger the sale, the worse the price",
      body: (
        <>
          <p>Each dot is a live Jupiter quote for one sale of that size: how many cents you&apos;d get for every $1 the screen shows.</p>
          <p>The smaller the piece, the closer you get to the full price.</p>
        </>
      ),
      visual: <PriceSlide options={plan.options} selected={pick?.slices} symbol={sym} bare />,
    },
  ];

  if (pick?.proceedsUsd != null) {
    scenes.push({
      key: "stairs",
      eyebrow: "Option 2: the stairs",
      title: `Sell it in ${pick.slices} smaller pieces`,
      body: (
        <>
          <p>
            One sale of about <Money v={pick.sliceUsd} /> every {duration(pick.gapHours)}, so traders have time to refill the pool in between. The wait is set by how much of
            the token trades in a day.
          </p>
          <p>
            Over {duration(pick.durationHours)}, that pays about <Money v={pick.proceedsUsd} tone="exit" />
            {jump?.proceedsUsd != null && pick.proceedsUsd > jump.proceedsUsd && (
              <>
                , <Money v={pick.proceedsUsd - jump.proceedsUsd} tone="exit" /> more than selling at once
              </>
            )}
            , if the price holds.
          </p>
        </>
      ),
      visual: <Landing jump={jump} stairs={pick} screenUsd={screen} sources={sources} />,
    });
    scenes.push({
      key: "fog",
      eyebrow: "The catch",
      title: "The price moves while you wait",
      body: (
        <>
          <p>
            The line is what you still hold as each piece sells. The amber fog is how far the price could push it, 9 times in 10, measured from 90 days of hourly
            prices.
          </p>
          {fall !== null && fall > 0 && (
            <p>
              The stairs still pay more unless the price falls more than <strong className="ledger">{pct(fall, fall < 0.01 ? 2 : 0)}</strong> on average while you sell.
            </p>
          )}
        </>
      ),
      visual: <StairsChart option={pick} screenUsd={screen} sigmaHourly={plan.history.sigmaHourly} symbol={sym} />,
    });
    if (r && r.belowBreakEven !== null && r.starts > 0) {
      scenes.push({
        key: "past",
        eyebrow: "Did it work before?",
        title: "We tried it on the last 90 days",
        body: (
          <>
            <p>
              We pretended to start this exact plan at each of the last {r.starts.toLocaleString("en-US")} hours, with the prices that really happened (a{" "}
              <Term k="replay">replay</Term>).
            </p>
            <p>
              {r.belowBreakEven <= 0 ? (
                <>
                  It <strong>never</strong> ended worse than selling at once.
                </>
              ) : (
                <>
                  It ended worse than selling at once <strong>{pct(r.belowBreakEven, r.belowBreakEven < 0.1 ? 1 : 0)} of the time</strong>.
                </>
              )}{" "}
              The past is no promise, but it&apos;s a real test, not a guess.
            </p>
          </>
        ),
        visual: <DotChance share={r.belowBreakEven} starts={r.starts} />,
      });
    }
  }

  return (
    <div>
      <ol className="space-y-6 lg:space-y-0">
        {scenes.map((s, i) => (
          <SceneRow key={s.key} scene={s} n={i + 1} />
        ))}
      </ol>

      <section aria-labelledby="answer" className="mt-10 rounded-card border-2 border-ink bg-surface p-5 sm:p-8">
        <p className="sign text-muted">The answer, for this example</p>
        <h2 id="answer" className="mt-2 text-h2">
          {plan.verdict.title}
        </h2>
        <p className="mt-3 max-w-[62ch] text-lead text-ink">{plan.verdict.detail}</p>
        <p className="mt-3 text-caption text-muted">
          Live: quoted at {quotedAt} UTC with Jupiter, priced with CoinGecko. Quotes move, so these numbers change from visit to visit. Not financial advice.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/plan/${plan.token.mint}?usd=${Math.round(screen)}&p=${Math.round(plan.input.participation * 100)}`}
            className="press inline-flex h-11 items-center rounded-pill bg-exit px-5 text-small font-medium text-exit-ink"
          >
            See this plan in full
          </Link>
          <Link href="/" className="press inline-flex h-11 items-center rounded-pill border border-line-strong bg-surface px-5 text-small font-medium text-ink">
            Plan your own token
          </Link>
          <Link href="/method" className="inline-flex h-11 items-center px-2 text-small text-exit underline underline-offset-2">
            How every number is measured
          </Link>
        </div>
      </section>
    </div>
  );
}

function SceneRow({ scene, n }: { scene: Scene; n: number }) {
  const ref = useRef<HTMLLIElement>(null);
  const [seen, setSeen] = useState(n === 1);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -20% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return (
    <li
      ref={ref}
      className="grid items-center gap-5 rounded-card border border-line bg-surface p-4 sm:p-6 lg:min-h-[56vh] lg:grid-cols-[1fr_1.2fr] lg:gap-12 lg:rounded-none lg:border-0 lg:border-t lg:bg-transparent lg:px-0 lg:py-12 [&>*]:min-w-0"
    >
      <div>
        <p className="sign text-exit">
          <span className="ledger text-muted">{String(n).padStart(2, "0")}</span> · {scene.eyebrow}
        </p>
        <h2 className="mt-2 text-h2">{scene.title}</h2>
        <div className="mt-4 space-y-3 text-lead text-ink">{scene.body}</div>
      </div>
      <div
        className={`rounded-card border border-line bg-surface p-4 transition duration-700 ease-out sm:p-5 lg:shadow-sm ${
          seen ? "opacity-100" : "motion-safe:translate-y-4 motion-safe:opacity-0"
        }`}
      >
        {scene.visual}
      </div>
    </li>
  );
}

/** The position as one bar: full = the screen price. With `kept`, the part you'd get and the part you'd lose. */
function ValueBar({ screen, kept }: { screen: number; kept: number | null }) {
  const share = kept === null ? 1 : Math.max(0, Math.min(1, kept / screen));
  const lost = kept === null ? 0 : Math.max(0, screen - kept);
  return (
    <figure className="m-0">
      <div className="flex items-baseline justify-between gap-3 text-small">
        <span className="text-muted">{kept === null ? "What the screen says it's worth" : "What you'd get, selling it all now"}</span>
        <span className={`ledger text-lead ${kept === null ? "text-ink" : "text-jump"}`}>{usd(kept ?? screen)}</span>
      </div>
      <div className="relative mt-2 flex h-14 overflow-hidden rounded-lg border-2 border-ink" role="img" aria-label={kept === null ? `Worth ${usd(screen)} at the screen price` : `You'd get ${usd(kept)} of ${usd(screen)}; ${usd(lost)} lost`}>
        <div className={`h-full transition-[width] duration-700 ease-out ${kept === null ? "bg-ink" : "bg-jump"}`} style={{ width: `${share * 100}%` }} />
        {lost > 0 && (
          <div
            className="flex h-full flex-1 items-center justify-center text-caption font-medium text-jump"
            style={{ background: "repeating-linear-gradient(135deg, var(--color-jump-soft) 0 6px, transparent 6px 12px)" }}
          >
            <span className="rounded bg-surface/90 px-1.5">lost {usd(lost, { compact: true })}</span>
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-caption text-muted">
        Full bar = {usd(screen)}, the CoinGecko price × the amount.{kept !== null && " Solid = what Jupiter would pay now; striped = what selling at once costs."}
      </figcaption>
    </figure>
  );
}

function Money({ v, tone }: { v: number; tone?: "jump" | "exit" }) {
  return <strong className={`ledger font-semibold ${tone === "jump" ? "text-jump" : tone === "exit" ? "text-exit" : "text-ink"}`}>{usd(v)}</strong>;
}
