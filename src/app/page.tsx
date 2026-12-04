import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PlanForm } from "@/components/plan-form";
import { DropExample } from "@/components/drop-example";
import { buildPlan } from "@/lib/build-plan";
import { DEMO, clock, spokenLength } from "@/lib/demo";
import { EXAMPLES } from "@/lib/examples";
import { usd } from "@/lib/format";
import { MAX_SLICES } from "@/lib/plan";
import type { Plan } from "@/lib/types";

export default function Home() {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      {/* Phones read the intro, then the live example, then the form; wide screens keep the example beside both. */}
      <section className="grid gap-6 pt-6 sm:gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-x-14 lg:gap-y-8 lg:pt-12">
        <div className="lg:col-start-1 lg:row-start-1">
          <p className="sign text-exit">Exit planner for Solana tokens</p>
          <h1 className="mt-3 text-h1">Jump, or take the stairs?</h1>
          <p className="mt-5 max-w-[56ch] text-lead text-ink">
            Sell a big pile of a token all at once and you can get far less than its price says, because your own sale pushes the price down. Selling in
            smaller pieces over time loses less, but the price can move while you wait. Stairwell prices both with live quotes and real market data, and tells
            you which wins.
          </p>
          <p className="mt-3 text-small">
            <Link href="/story" className="text-exit underline underline-offset-2">
              New to this? See the 2-minute story with a live example →
            </Link>
          </p>
          <p className="mt-2 text-small">
            <a href="#demo" className="whitespace-nowrap text-exit underline underline-offset-2">
              <span aria-hidden="true">{"▶︎"} </span>Watch the 3-min demo
            </a>{" "}
            <span className="ledger whitespace-nowrap text-caption text-muted">{clock(DEMO.seconds)}</span>
          </p>
        </div>
        <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Suspense fallback={<ExampleSkeleton />}>
            <LiveExample />
          </Suspense>
        </div>
        <div className="lg:col-start-1 lg:row-start-2">
          <PlanForm />
        </div>
      </section>

      <section id="demo" aria-labelledby="demo-title" className="mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 id="demo-title" className="text-h2">
            Watch the 3-minute demo
          </h2>
          <p className="ledger whitespace-nowrap text-small text-muted">{clock(DEMO.seconds)} · narrated, with captions</p>
        </div>
        <p className="mt-3 max-w-[64ch] text-small text-muted">
          One real plan from start to finish: the jump and the stairs priced with live quotes, the risk of waiting, selling step by step from your own
          wallet, and the report card afterwards.
        </p>
        <div className="mt-6 overflow-hidden rounded-card border border-line bg-ink">
          <video
            controls
            preload="none"
            playsInline
            poster={DEMO.poster}
            src={DEMO.src}
            width={DEMO.width}
            height={DEMO.height}
            aria-label={`Stairwell demo video, ${spokenLength(DEMO.seconds)}`}
            className="block aspect-video h-auto w-full"
          >
            Your browser can&apos;t play this video. <a href={DEMO.src}>Download the demo (MP4)</a>.
          </video>
        </div>
      </section>

      <section aria-labelledby="how" className="mt-20">
        <h2 id="how" className="text-h2">
          How a plan is measured
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["The jump", "We ask Jupiter what it would pay right now for the whole amount, and compare it with the price on CoinGecko. The gap is what selling at once costs you."],
            ["The stairs", `The same amount in 2, 4, 8… up to ${MAX_SLICES} smaller sales, with a live price for each size. Smaller sales push the price down less.`],
            ["The pace", "How much of the token trades in a day (30 days of CoinGecko data) sets the wait between sales, so each one is small next to everyone else's trading."],
            ["The risk", "90 days of hourly CoinGecko prices show how far the price can move while you wait, and how often selling in steps ended worse than selling at once."],
          ].map(([t, d], i) => (
            <li key={t} className="rounded-card border border-line bg-surface p-5">
              <p className="ledger text-caption text-muted">0{i + 1}</p>
              <h3 className="mt-1 text-title">{t}</h3>
              <p className="mt-2 text-small text-muted">{d}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-small text-muted">
          Then sell from your own wallet: each sale is priced again, built by Jupiter for your address, and only goes through when you approve it.{" "}
          <Link href="/method" className="text-exit underline">
            Read the method and its limits
          </Link>
          .
        </p>
      </section>
    </div>
  );
}

async function LiveExample() {
  await connection();
  const ex = EXAMPLES[0];
  let plan: Plan;
  try {
    plan = await buildPlan({ mint: ex.mint, usd: ex.usd });
  } catch {
    return (
      <div className="rounded-card border border-dashed border-line-strong bg-surface p-6 text-small text-muted">
        The live example couldn&apos;t be quoted just now. Pick a token on the left to plan your own.
      </div>
    );
  }
  const jump = plan.options.find((o) => o.slices === 1) ?? null;
  const pick = plan.options.find((o) => o.slices === plan.pick && o.proceedsUsd !== null) ?? null;
  const caption = (
    <>
      {plan.verdict.title}.{" "}
      <Link href={`/plan/${ex.mint}?usd=${ex.usd}&p=10`} className="text-exit underline">
        Open the full plan
      </Link>
    </>
  );
  if (!pick) {
    return (
      <figure className="rounded-card border border-line bg-surface p-4 sm:p-6">
        <p className="sign text-muted">
          Live quote
          <span aria-hidden="true" className="ml-[0.3em] mr-[0.42em] inline-block size-[3px] -translate-y-[0.15em] rounded-full bg-current align-middle" />
          <span className="sr-only"> · </span>
          example
        </p>
        <p className="mt-2 text-title font-display font-bold">
          {usd(ex.usd, { compact: true })} of {ex.symbol}
        </p>
        <p className="mt-4 text-small text-ink">
          Jump, sell it all at once: <span className="ledger text-jump">{jump?.proceedsUsd != null ? usd(jump.proceedsUsd) : "no route"}</span>
        </p>
        <figcaption className="mt-3 text-small text-muted">{caption}</figcaption>
      </figure>
    );
  }
  return (
    <DropExample
      title={`${usd(ex.usd, { compact: true })} of ${ex.symbol}`}
      jump={jump}
      pick={pick}
      screenUsd={plan.position.screenUsd}
      sigmaHourly={plan.history.sigmaHourly}
      verdict={caption}
    />
  );
}

function ExampleSkeleton() {
  // Same boxes as DropExample, so the streamed example does not push the form down on phones.
  return (
    <div className="rounded-card border border-line bg-surface p-4 sm:p-6" aria-hidden="true">
      <div className="flex h-7 items-center">
        <div className="skeleton h-4 w-48" />
      </div>
      <div className="skeleton mt-3 h-7 w-40" />
      <div className="skeleton mt-2 h-44 sm:mt-3 sm:h-52" />
      <div className="skeleton mt-1 h-[1.05rem] w-64" />
      <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4">
        <div className="skeleton h-[6.5rem]" />
        <div className="skeleton h-[6.5rem]" />
      </div>
      <div className="skeleton mt-3 h-[2.625rem]" />
    </div>
  );
}
