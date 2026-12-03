"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { amount as fmtAmount, groupAddress, pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import { buildIcs, cleanSymbol, ledgerKey, readLedger, stepAmountRaw, writeLedger, type LedgerEntry } from "@/lib/run";
import type { Plan, PlanOption, Source } from "@/lib/types";
import { AutoRun, useAutoRecord } from "./auto-run";
import { HoldButton } from "./hold-button";
import { SourceChip } from "./source-chip";
import { Untrusted } from "./untrusted";
import { ConnectButton, isRejection, messageOf, useWallet } from "./wallet";

const POLL_MS = 2_000;
const POLL_GIVE_UP_MS = 120_000;
/** A fresh quote this much below the planned step is flagged: the pools may not have refilled since the last step. */
const DRIFT_FLAG = 0.01;

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener("stairwell-ledger", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("stairwell-ledger", cb);
  };
};

/** The run sheet: the schedule as a checklist, a calendar file, and the next step, re-quoted live and signed in your own wallet. */
export function RunSheet({ plan, option, sources }: { plan: Plan; option: PlanOption; sources: Record<string, Source> }) {
  const key = ledgerKey(plan.token.mint, plan.position.amountRaw, option.slices);
  const raw = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(key) ?? "",
    () => "",
  );
  const ledger = readLedger(raw);
  const done = ledger.length;
  const n = option.slices;
  const shown = n <= 8 ? Array.from({ length: n }, (_, i) => i) : [0, 1, 2, 3, 4, 5, n - 1];
  const auto = useAutoRecord(plan.token.mint);
  const [picked, setMode] = useState<"manual" | "auto" | null>(null);
  const mode = picked ?? (auto ? "auto" : "manual");

  function downloadIcs() {
    const ics = buildIcs({
      symbol: cleanSymbol(plan.token.symbol),
      steps: n,
      gapHours: option.gapHours,
      start: new Date(),
      stepAmount: fmtAmount(Number(option.sliceRaw) / 10 ** plan.token.decimals),
      minOutUsd: option.sliceMinOutUsd,
      url: window.location.href,
    });
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `stairwell-${cleanSymbol(plan.token.symbol).toLowerCase() || "plan"}-${n}-steps.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section aria-labelledby="run" className="rounded-card border border-line bg-surface p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="sign text-exit">Run sheet</p>
          <h2 id="run" className="mt-1 text-h2">
            {n === 1 ? "One step: sell it all" : `${n} steps, one every ${duration(option.gapHours)}`}
          </h2>
        </div>
        {n > 1 && (
          <button type="button" onClick={downloadIcs} className="press h-10 rounded-pill border border-line-strong px-4 text-small text-ink hover:border-exit">
            Add the steps to my calendar (.ics)
          </button>
        )}
      </div>

      <ol className="mt-5 divide-y divide-line border-y border-line">
        {shown.map((i, idx) => {
          const isDone = i < done;
          const isNext = i === done;
          const gapRow = n > 8 && idx === 6;
          const amt = Number(stepAmountRaw(plan.position.amountRaw, option.sliceRaw, n, i)) / 10 ** plan.token.decimals;
          return (
            <li key={i} className={`grid grid-cols-[3.5rem_1fr_auto] items-baseline gap-3 py-2.5 text-small ${isNext ? "font-medium" : ""}`}>
              {gapRow && <span className="col-span-3 -mt-1 mb-1 text-caption text-muted">… {n - 7} more steps like these …</span>}
              <span className={`ledger ${isDone ? "text-exit" : isNext ? "text-ink" : "text-muted"}`}>
                {isDone ? "✓ " : ""}
                {i + 1}/{n}
              </span>
              <span className="text-ink">
                Sell <span className="ledger">{fmtAmount(amt)}</span> <Untrusted text={plan.token.symbol} max={12} />
                <span className="text-muted"> · {i === 0 ? "now" : `+${duration(i * option.gapHours)}`}</span>
              </span>
              <span className="ledger text-right text-muted">
                {option.sliceOutUsd !== null ? `≈ ${usd(option.sliceOutUsd)}` : "no route"}
                {option.sliceMinOutUsd !== null && <span className="hidden sm:inline"> · min {usd(option.sliceMinOutUsd)}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-caption text-muted">
        ≈ is today&apos;s Jupiter quote for one step <SourceChip id={option.quoteSourceId} sources={sources} />; min is what that quote guarantees at 1% slippage. Every step is
        quoted again before it is sold: the price will have moved.
      </p>

      {done < n && n - done >= 2 && (
        <div role="radiogroup" aria-label="How to take the steps" className="mt-6 inline-flex rounded-pill border border-line-strong bg-surface p-1 text-small">
          {(
            [
              ["manual", "Sign each step myself"],
              ["auto", "Let Jupiter sell it for me"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={`press h-9 rounded-pill px-4 ${mode === m ? "bg-exit text-exit-ink" : "text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {mode === "auto" && done < n && n - done >= 2 ? (
        <AutoRun plan={plan} option={option} done={done} />
      ) : (
        <>
          {auto && done < n && (
            <p className="mt-6 rounded-card border border-caution bg-surface p-3 text-small text-ink">
              An auto-run for this token from this wallet is on Jupiter. Selling steps by hand as well would sell more than the plan.
            </p>
          )}
          {done < n && <NextStep plan={plan} option={option} index={done} ledgerKeyValue={key} ledger={ledger} />}
        </>
      )}
      {done > 0 && <Shortfall plan={plan} option={option} ledger={ledger} />}
    </section>
  );
}

interface Preview {
  outUsdc: number;
  minOutUsdc: number;
  priceImpactPct: number;
  route: string[];
  quotedAt: string;
}

type Phase =
  | { k: "idle" }
  | { k: "building" }
  | { k: "wallet" }
  | { k: "sent"; sig: string }
  | { k: "failed"; title: string; hint: string; detail?: string; sig?: string };

function NextStep({ plan, option, index, ledgerKeyValue, ledger }: { plan: Plan; option: PlanOption; index: number; ledgerKeyValue: string; ledger: LedgerEntry[] }) {
  const { address, signAndSend } = useWallet();
  const [preview, setPreview] = useState<Preview | { error: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const headRef = useRef<HTMLHeadingElement>(null);
  const amountRaw = stepAmountRaw(plan.position.amountRaw, option.sliceRaw, option.slices, index);
  const mint = plan.token.mint;

  useEffect(() => {
    if (phase.k === "failed") headRef.current?.focus();
  }, [phase.k]);

  async function requote() {
    setAsking(true);
    try {
      const r = await fetch(`/api/quote?mint=${mint}&amountRaw=${amountRaw}`, { cache: "no-store" });
      const j = await r.json();
      setPreview(r.ok ? j : { error: j.message ?? "No quote right now." });
    } catch {
      setPreview({ error: "Couldn't reach Jupiter. Try again." });
    } finally {
      setAsking(false);
    }
  }

  async function run() {
    if (!address) return;
    setPhase({ k: "building" });
    let built: { transaction: string; lastValidBlockHeight: number; inAmountRaw: string; outUsdc: number; minOutUsdc: number };
    try {
      const r = await fetch("/api/swap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner: address, mint, amountRaw }),
      });
      const j = await r.json();
      if (!r.ok) {
        setPhase({
          k: "failed",
          title: j.error === "simulation-failed" ? "Jupiter's dry run failed" : j.error === "no-route" ? "No route to USDC right now" : "Couldn't prepare the step",
          hint: "Nothing was sent. Check that this wallet holds the step amount, then try again.",
          detail: j.message,
        });
        return;
      }
      built = j;
    } catch {
      setPhase({ k: "failed", title: "Couldn't reach Stairwell", hint: "Nothing was sent. Check your connection and try again." });
      return;
    }
    setPhase({ k: "wallet" });
    let sig: string;
    try {
      sig = await signAndSend(built.transaction);
    } catch (e) {
      setPhase(
        isRejection(e)
          ? { k: "failed", title: "You cancelled in your wallet", hint: "Nothing was sent." }
          : { k: "failed", title: "Your wallet couldn't send it", hint: "Nothing was confirmed. Try again in a moment.", detail: messageOf(e) },
      );
      return;
    }
    setPhase({ k: "sent", sig });
    const started = Date.now();
    while (Date.now() - started < POLL_GIVE_UP_MS) {
      await new Promise((res) => setTimeout(res, POLL_MS));
      try {
        const r = await fetch(`/api/tx?sig=${sig}&owner=${address}&mint=${mint}&lvbh=${built.lastValidBlockHeight}`);
        if (!r.ok) continue;
        const s = await r.json();
        if (s.state === "confirmed") {
          const entry: LedgerEntry = {
            step: index + 1,
            sig,
            receivedUsdc: s.receivedUsdc ?? null,
            quotedUsdc: built.outUsdc,
            soldRaw: built.inAmountRaw,
            at: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : new Date().toISOString(),
            slot: s.slot,
          };
          writeLedger(ledgerKeyValue, [...ledger, entry]);
          window.dispatchEvent(new Event("stairwell-ledger"));
          setPhase({ k: "idle" });
          setPreview(null);
          return;
        }
        if (s.state === "failed") {
          setPhase({ k: "failed", title: "The step failed on-chain", hint: "Your tokens didn't move. The network fee was charged.", detail: s.error, sig });
          return;
        }
        if (s.state === "expired") {
          setPhase({ k: "failed", title: "It didn't land in time", hint: "The transaction expired, so nothing changed. Try again.", sig });
          return;
        }
      } catch {
        /* keep polling */
      }
    }
    setPhase({ k: "failed", title: "Still waiting for the network", hint: "We stopped checking. Look it up on the explorer before trying again.", sig });
  }

  const live = preview && "outUsdc" in preview ? preview : null;
  const drift = live && option.sliceOutUsd ? live.outUsdc / ((option.sliceOutUsd * Number(amountRaw)) / Number(option.sliceRaw)) - 1 : null;
  const busy = phase.k === "building" || phase.k === "wallet" || phase.k === "sent";

  return (
    <div className="mt-6 rounded-card border border-exit bg-exit-soft/40 p-4 sm:p-5">
      {phase.k === "failed" ? (
        <div>
          <h3 ref={headRef} tabIndex={-1} className="text-title text-jump outline-none">
            {phase.title}
          </h3>
          <p className="mt-1 text-small text-ink">{phase.hint}</p>
          {phase.detail && <p className="ledger mt-2 break-all text-caption text-muted">{phase.detail}</p>}
          {phase.sig && <Explorer sig={phase.sig} />}
          <button type="button" onClick={() => setPhase({ k: "idle" })} className="press mt-4 h-10 rounded-pill border border-line-strong bg-surface px-4 text-small">
            Start again
          </button>
        </div>
      ) : (
        <>
          <h3 className="text-title">
            Step {index + 1} of {option.slices}: sell <span className="ledger">{fmtAmount(Number(amountRaw) / 10 ** plan.token.decimals)}</span>{" "}
            <Untrusted text={plan.token.symbol} max={12} />
          </h3>
          <p className="mt-1 text-small text-muted">Ask Jupiter again before every step. If the fresh quote is clearly worse than the plan, wait: the pools may not have refilled.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void requote()}
              disabled={asking || busy}
              className="press h-10 rounded-pill border border-exit bg-surface px-4 text-small font-medium text-exit disabled:opacity-60"
            >
              {asking ? "Asking Jupiter…" : live ? "Re-quote again" : "Re-quote this step now"}
            </button>
            <div aria-live="polite" className="text-small">
              {preview && "error" in preview && <span className="text-caution">{preview.error}</span>}
              {live && (
                <span className="ledger text-ink">
                  ≈ {usd(live.outUsdc)} now, min {usd(live.minOutUsdc)}
                  {drift !== null && (
                    <span className={drift < -DRIFT_FLAG ? "text-jump" : "text-muted"}>
                      {" "}
                      · {Math.abs(drift) < 0.0005 ? "same as the plan" : `${drift > 0 ? "+" : ""}${pct(drift, 1)} vs the plan`}
                      {drift < -DRIFT_FLAG ? ": worse than planned, consider waiting" : ""}
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="mt-5" aria-live="polite">
            {!address ? (
              <div className="flex flex-wrap items-center gap-3 text-small text-muted">
                <ConnectButton />
                <span>to sell this step from your own wallet. You sign every step; Stairwell never holds keys or funds.</span>
              </div>
            ) : phase.k === "idle" ? (
              <HoldButton label={`Hold to take step ${index + 1}`} disabled={!live} hint={live ? "Press and hold, or press Enter. Your wallet asks you to approve it." : "Re-quote first: the step is built from a fresh quote."} onConfirm={() => void run()} />
            ) : (
              <p className="flex items-center gap-3 text-lead text-ink">
                <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-exit" />
                {phase.k === "building" ? "Getting a fresh quote and building the swap…" : phase.k === "wallet" ? "Now approve it in your wallet" : "Sent. Waiting for the network to confirm…"}
              </p>
            )}
            {phase.k === "sent" && <Explorer sig={phase.sig} />}
          </div>
        </>
      )}
    </div>
  );
}

/** Realised so far vs the plan and vs the CoinGecko price when the plan was made. Only steps confirmed on chain count. */
function Shortfall({ plan, option, ledger }: { plan: Plan; option: PlanOption; ledger: LedgerEntry[] }) {
  const received = ledger.reduce((a, e) => a + (e.receivedUsdc ?? e.quotedUsdc), 0);
  const soldRaw = ledger.reduce((a, e) => a + Number(e.soldRaw), 0);
  const soldUi = soldRaw / 10 ** plan.token.decimals;
  const arrival = soldUi * plan.token.priceUsd;
  const planned = option.sliceOutUsd !== null ? (option.sliceOutUsd * soldRaw) / Number(option.sliceRaw) : null;
  const last = ledger[ledger.length - 1];
  return (
    <div className="mt-6 border-t border-line pt-5">
      <p className="sign text-exit">Confirmed on Solana</p>
      <h3 className="mt-1 text-title">
        {ledger.length} of {option.slices} steps done
      </h3>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-small">
        <dt className="text-muted">Received (read from the chain)</dt>
        <dd className="ledger text-ink">{usd(received)} USDC</dd>
        <dt className="text-muted">The same amount at the CoinGecko price when you planned</dt>
        <dd className="ledger text-ink">{usd(arrival)}</dd>
        <dt className="text-muted">Shortfall vs that price</dt>
        <dd className="ledger text-ink">{arrival > 0 ? pct((arrival - received) / arrival, 2) : "n/a"}</dd>
        {planned !== null && (
          <>
            <dt className="text-muted">Versus the plan&apos;s quotes</dt>
            <dd className="ledger text-ink">{pct(received / planned - 1, 2)}</dd>
          </>
        )}
      </dl>
      <p className="mt-3 text-caption text-muted">
        Last step: slot {last.slot.toLocaleString("en-US")} · {new Date(last.at).toLocaleString()} your time ·{" "}
        <span className="sr-only">{last.sig}</span>
        <span aria-hidden="true" className="ledger">
          {groupAddress(last.sig).join(" ")}
        </span>
      </p>
      <Explorer sig={last.sig} />
      <p className="mt-3 text-small">
        <a href={`/report?mint=${plan.token.mint}&tx=${ledger.map((e) => e.sig).join(",")}`} className="text-exit underline">
          Report card for these steps →
        </a>{" "}
        <span className="text-caption text-muted">every step against CoinGecko candles; the signatures go in the link.</span>
      </p>
      <p className="mt-2 text-caption text-muted">Kept only in this browser. Nothing about your steps is sent to Stairwell unless you open the report card.</p>
    </div>
  );
}

function Explorer({ sig }: { sig: string }) {
  return (
    <p className="mt-3 flex flex-wrap gap-4 text-small">
      <a href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noopener noreferrer" className="text-exit underline">
        View on Solscan ↗
      </a>
      <a href={`https://explorer.solana.com/tx/${sig}`} target="_blank" rel="noopener noreferrer" className="text-exit underline">
        Solana Explorer ↗
      </a>
    </p>
  );
}
