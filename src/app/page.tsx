import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PlanForm } from "@/components/plan-form";
import { StairsChart } from "@/components/stairs-chart";
import { buildPlan } from "@/lib/build-plan";
import { EXAMPLES } from "@/lib/examples";
import { pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { Plan } from "@/lib/types";

export default function Home() {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="grid gap-10 pt-6 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:pt-12">
        <div>
          <p className="sign text-exit">Exit planner for Solana tokens</p>
          <h1 className="mt-3 text-h1">Jump, or take the stairs?</h1>
          <p className="mt-5 max-w-[56ch] text-lead text-ink">
            Selling a big position at once can pay far less than its price says. Stairwell quotes the jump and every staircase live on Jupiter, spaces the steps by
            what the market trades in a day on CoinGecko, and shows how far the price could move while you walk down.
          </p>
          <div className="mt-8">
            <PlanForm />
          </div>
        </div>
        <div>
          <Suspense fallback={<ExampleSkeleton />}>
            <LiveExample />
          </Suspense>
        </div>
      </section>

      <section aria-labelledby="how" className="mt-20">
        <h2 id="how" className="text-h2">
          How a plan is measured
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["The jump", "One live Jupiter quote for the whole position into USDC, next to the CoinGecko price. The gap is what selling at once costs."],
            ["The stairs", "The same position in 2, 4, 8… up to 256 steps: one live quote per step size. More steps, smaller bites, less impact."],
            ["The pace", "30 days of the token's daily DEX volume from CoinGecko set the gap between steps, so each step is only a small share of the flow."],
            ["The risk", "90 days of CoinGecko hourly prices show how far the price drifts while you wait, and how often the stairs ended worse than the jump."],
          ].map(([t, d], i) => (
            <li key={t} className="rounded-card border border-line bg-surface p-5">
              <p className="ledger text-caption text-muted">0{i + 1}</p>
              <h3 className="mt-1 text-title">{t}</h3>
              <p className="mt-2 text-small text-muted">{d}</p>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-small text-muted">
          Then take the first step from your own wallet: it is quoted again, built by Jupiter for your address, and signed by you.{" "}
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
  const jump = plan.options.find((o) => o.slices === 1);
  const pick = plan.options.find((o) => o.slices === plan.pick) ?? null;
  return (
    <figure className="rounded-card border border-line bg-surface p-4 sm:p-6">
      <p className="sign text-muted">Live, quoted just now · example size</p>
      <p className="mt-2 text-title font-display font-bold">
        {usd(ex.usd, { compact: true })} of {ex.symbol}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="rounded-lg bg-jump-soft p-3">
          <p className="text-caption text-ink">Jump: sell it all now</p>
          <p className="ledger mt-1 text-title text-jump">{jump?.proceedsUsd != null ? usd(jump.proceedsUsd) : "no route"}</p>
          {jump?.costPct != null && <p className="text-caption text-muted">−{pct(jump.costPct)} against the price</p>}
        </div>
        <div className="rounded-lg bg-exit-soft p-3">
          <p className="text-caption text-ink">{pick ? `Stairs: ${pick.slices} steps, ${duration(pick.durationHours)}` : "Stairs"}</p>
          <p className="ledger mt-1 text-title text-exit">{pick?.proceedsUsd != null ? usd(pick.proceedsUsd) : "n/a"}</p>
          {pick?.costPct != null && <p className="text-caption text-muted">{pick.costPct >= 0 ? `−${pct(pick.costPct, 2)}` : `+${pct(-pick.costPct, 2)}`} if the price holds</p>}
        </div>
      </div>
      {pick && (
        <div className="mt-4">
          <StairsChart option={pick} screenUsd={plan.position.screenUsd} sigmaHourly={plan.history.sigmaHourly} symbol={ex.symbol} compact />
        </div>
      )}
      <figcaption className="mt-3 text-small text-muted">
        {plan.verdict.title}.{" "}
        <Link href={`/plan/${ex.mint}?usd=${ex.usd}&p=10`} className="text-exit underline">
          Open the full plan
        </Link>
      </figcaption>
    </figure>
  );
}

function ExampleSkeleton() {
  return (
    <div className="rounded-card border border-line bg-surface p-6" aria-hidden="true">
      <div className="skeleton h-4 w-48" />
      <div className="skeleton mt-3 h-7 w-40" />
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="skeleton h-20" />
        <div className="skeleton h-20" />
      </div>
      <div className="skeleton mt-4 h-44" />
    </div>
  );
}
