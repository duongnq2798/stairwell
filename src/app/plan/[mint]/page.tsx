import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { MarketPanel, RiskPanel, SourcesList } from "@/components/panels";
import { PlanForm } from "@/components/plan-form";
import { PlainWords } from "@/components/plain-words";
import { PlanView } from "@/components/plan-view";
import { SourceChip } from "@/components/source-chip";
import { Untrusted } from "@/components/untrusted";
import { buildPlan, PlanError } from "@/lib/build-plan";
import { amount as fmtAmount, price, usd } from "@/lib/format";
import { parsePlanParams } from "@/lib/params";
import type { Plan, Source } from "@/lib/types";

export const metadata: Metadata = {
  title: "Your exit plan · Stairwell",
  description: "Jump or take the stairs? Live Jupiter quotes for selling at once and in steps, paced by CoinGecko volume, with the price risk of waiting.",
};

export default function PlanPage({ params, searchParams }: PageProps<"/plan/[mint]">) {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <Suspense fallback={<PlanSkeleton />}>
        <PlanLoader params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function PlanLoader({ params, searchParams }: Pick<PageProps<"/plan/[mint]">, "params" | "searchParams">) {
  const mint = decodeURIComponent((await params).mint);
  const sp = await searchParams;
  await connection(); // live quotes: rendered at request time, never cached as a page
  const parsed = parsePlanParams(sp, mint);
  if (!parsed.ok) return <Problem code="invalid-input" title="That plan can't be read." body={parsed.message} />;
  let plan: Plan;
  try {
    plan = await buildPlan(parsed.value);
  } catch (e) {
    if (e instanceof PlanError) {
      return <Problem code={e.code} title={e.code === "unknown-token" ? "CoinGecko doesn't know this token." : e.code === "is-usdc" ? "Nothing to sell." : "There is nothing to plan against."} body={e.message} />;
    }
    return <Problem code="upstream" title="We couldn't build the plan." body="A data source didn't answer in time. Try again in a minute." retry />;
  }
  return <PlanBody plan={plan} />;
}

function PlanBody({ plan }: { plan: Plan }) {
  const sources = Object.fromEntries(plan.sources.map((s) => [s.id, s])) as Record<string, Source>;
  const t = plan.token;
  const tone = plan.verdict.kind === "stairs" || plan.verdict.kind === "no-jump" ? "text-exit" : plan.verdict.kind === "close" ? "text-caution" : plan.verdict.kind === "jump" ? "text-ink" : "text-jump";
  return (
    <div className="space-y-10 pt-4">
      <header>
        <p className="text-small text-muted">
          Exit plan for <span className="ledger text-ink">{fmtAmount(plan.position.amount)}</span> <Untrusted text={t.symbol} max={14} className="text-ink" /> ·{" "}
          <span className="ledger text-ink">{usd(plan.position.screenUsd)}</span> at {price(t.priceUsd)} <SourceChip id={t.priceSourceId} sources={sources} /> ·{" "}
          {Math.round(plan.input.participation * 100)}% pace ·{" "}
          <a href="#again" className="text-exit underline">
            change
          </a>
        </p>
        <p className="ledger mt-1 break-all text-caption text-muted">{t.mint}</p>
        <h1 className={`mt-4 max-w-[22ch] text-h1 ${tone}`}>{plan.verdict.title}</h1>
        <p className="mt-3 max-w-[62ch] text-lead text-ink">{plan.verdict.detail}</p>
        {plan.warnings.length > 0 && (
          <ul className="mt-4 space-y-1 text-small text-caution">
            {plan.warnings.map((w) => (
              <li key={w}>▲ {w}</li>
            ))}
          </ul>
        )}
      </header>

      <PlainWords plan={plan} />

      <PlanView plan={plan} />

      <div className="grid gap-8 lg:grid-cols-2">
        <MarketPanel plan={plan} sources={sources} />
        <RiskPanel plan={plan} sources={sources} />
      </div>

      <SourcesList sources={plan.sources} generatedAt={plan.generatedAt} jsonHref={`/api/plan?mint=${t.mint}&raw=${plan.input.amountRaw}&p=${Math.round(plan.input.participation * 100)}`} />

      <section aria-labelledby="again" className="pt-4">
        <h2 id="again" className="text-title">
          Plan another size or token
        </h2>
        <div className="mt-4 max-w-3xl">
          <PlanForm initial={{ mint: t.mint, symbol: t.symbol, usd: Math.round(plan.position.screenUsd), p: Math.round(plan.input.participation * 100) }} />
        </div>
      </section>
    </div>
  );
}

function Problem({ code, title, body, retry }: { code: string; title: string; body: string; retry?: boolean }) {
  return (
    <div className="mx-auto max-w-xl rounded-card border border-dashed border-line-strong bg-surface p-6 text-center">
      <p className="ledger text-caption text-muted">{code}</p>
      <h1 className="mt-2 text-title text-ink">{title}</h1>
      <p className="mt-2 text-small text-muted">{body}</p>
      <div className="mt-5 flex justify-center gap-3">
        {retry && (
          <a href="" className="press inline-flex h-10 items-center rounded-pill bg-exit px-4 text-small font-medium text-exit-ink">
            Try again
          </a>
        )}
        <Link href="/" className="press inline-flex h-10 items-center rounded-pill border border-line-strong px-4 text-small text-ink">
          Plan another token
        </Link>
      </div>
    </div>
  );
}

function PlanSkeleton() {
  return (
    <div className="space-y-8 pt-4" aria-busy="true">
      <p className="sr-only" role="status">
        Asking Jupiter for every way down and CoinGecko for the market…
      </p>
      <div aria-hidden="true" className="space-y-3">
        <div className="skeleton h-4 w-72" />
        <div className="skeleton h-14 w-full max-w-2xl" />
        <div className="skeleton h-5 w-full max-w-xl" />
      </div>
      <div aria-hidden="true" className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
        <div className="skeleton h-96" />
        <div className="skeleton h-96" />
      </div>
      <p aria-hidden="true" className="text-small text-muted">
        Quoting the jump and every staircase on Jupiter, reading 30 days of volume and 90 days of prices from CoinGecko…
      </p>
    </div>
  );
}
