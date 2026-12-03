import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Story } from "@/components/story";
import { buildPlan } from "@/lib/build-plan";
import { EXAMPLES } from "@/lib/examples";
import { usd } from "@/lib/format";
import type { Plan } from "@/lib/types";

export const metadata: Metadata = {
  title: "The 2-minute story · Stairwell",
  description: "Why selling a big token position all at once can cost you, and when selling in pieces pays more. Told with live Jupiter quotes and CoinGecko data.",
};

const EX = EXAMPLES[0];

export default function StoryPage() {
  return (
    <article className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-6">
      <header className="max-w-3xl">
        <p className="sign text-exit">The 2-minute story · live numbers</p>
        <h1 className="mt-3 text-h1">Why selling all at once can cost you</h1>
        <p className="mt-5 text-lead text-ink">
          No crypto knowledge needed. One example, {usd(EX.usd, { compact: true })} of {EX.symbol}, priced just now. Scroll through; every number is live, and the
          dotted words explain themselves when you tap them.
        </p>
      </header>
      <div className="mt-10">
        <Suspense fallback={<StorySkeleton />}>
          <LiveStory />
        </Suspense>
      </div>
    </article>
  );
}

async function LiveStory() {
  await connection();
  let plan: Plan;
  try {
    plan = await buildPlan({ mint: EX.mint, usd: EX.usd });
  } catch {
    return (
      <div className="rounded-card border border-dashed border-line-strong bg-surface p-6 text-small text-muted">
        The live example couldn&apos;t be quoted just now, so the story has no honest numbers to show. Try again in a minute, or{" "}
        <Link href="/" className="text-exit underline">
          plan your own token
        </Link>
        .
      </div>
    );
  }
  return <Story plan={plan} />;
}

function StorySkeleton() {
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr]" aria-hidden="true">
      <div>
        <div className="skeleton h-4 w-40" />
        <div className="skeleton mt-3 h-10 w-72" />
        <div className="skeleton mt-4 h-24 w-full" />
      </div>
      <div className="skeleton h-40" />
    </div>
  );
}
