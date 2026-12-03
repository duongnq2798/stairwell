import { centsOfDollar, pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import type { Plan } from "@/lib/types";

/** The plan in three plain sentences, built from the same numbers as the rest of the page. Nothing new is computed here. */
export function PlainWords({ plan }: { plan: Plan }) {
  const screen = plan.position.screenUsd;
  const jump = plan.options.find((o) => o.slices === 1);
  const pick = plan.options.find((o) => o.slices === plan.pick && o.slices > 1) ?? null;
  const sigma = plan.history.sigmaHourly;
  const daySwing = sigma !== null ? Math.exp(sigma * Math.sqrt(24)) - 1 : null;
  const r = pick?.replay ?? null;
  const lines: React.ReactNode[] = [];

  if (jump?.proceedsUsd != null) {
    const lost = screen - jump.proceedsUsd;
    lines.push(
      lost > 0 ? (
        <>
          <strong>Sell it all at once</strong> and you get <Money v={jump.proceedsUsd} /> for something a price screen values at <Money v={screen} />. You&apos;d lose{" "}
          {centsOfDollar(lost / screen)}, because your own sale pushes the price down.
        </>
      ) : (
        <>
          <strong>Sell it all at once</strong> and you get <Money v={jump.proceedsUsd} />, as much as a price screen says it&apos;s worth: the market is deep enough for
          this size.
        </>
      ),
    );
  } else {
    lines.push(
      <>
        <strong>Selling it all at once</strong> isn&apos;t possible right now: Jupiter found no buyer for the whole amount.
      </>,
    );
  }

  if (pick?.proceedsUsd != null) {
    lines.push(
      <>
        <strong>Sell it in {pick.slices} smaller pieces</strong>, one every {duration(pick.gapHours)}, and you get about <Money v={pick.proceedsUsd} /> over{" "}
        {duration(pick.durationHours)}, if the price holds while you sell.
      </>,
    );
  }

  if (pick && (daySwing !== null || r)) {
    lines.push(
      <>
        <strong>The catch:</strong> the price moves while you wait{daySwing !== null && <> (about {pct(daySwing, 0)} on a typical day for this token)</>}.
        {r && r.belowBreakEven !== null && (
          <>
            {" "}
            Started at each of the last {r.starts.toLocaleString("en-US")} hours, this plan{" "}
            {r.belowBreakEven <= 0
              ? "never ended worse than selling at once"
              : `ended worse than selling at once ${pct(r.belowBreakEven, r.belowBreakEven < 0.1 ? 1 : 0)} of the time`}
            .
          </>
        )}
      </>,
    );
  }

  return (
    <aside aria-labelledby="plain" className="rounded-card border-2 border-ink bg-surface p-4 sm:p-6">
      <h2 id="plain" className="sign text-ink">
        In plain words
      </h2>
      <ul className="mt-3 space-y-2.5 text-body text-ink">
        {lines.map((l, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden="true" className="ledger mt-0.5 text-caption text-muted">
              {i + 1}
            </span>
            <span className="max-w-[70ch]">{l}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 border-t border-line pt-3 text-small text-ink">
        <strong>So:</strong> {plan.verdict.title}. <span className="text-muted">Every number below shows where it came from.</span>
      </p>
    </aside>
  );
}

function Money({ v }: { v: number }) {
  return <span className="ledger font-medium">{usd(v)}</span>;
}
