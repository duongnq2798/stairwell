"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { EXAMPLES } from "@/lib/examples";
import { usd } from "@/lib/format";
import { Untrusted } from "./untrusted";
import { useWallet } from "./wallet";


const PACES = [
  { p: 5, label: "Gentle", hint: "5% of the flow" },
  { p: 10, label: "Standard", hint: "10% of the flow" },
  { p: 20, label: "Brisk", hint: "20% of the flow" },
] as const;

interface Hit {
  mint: string;
  symbol: string;
  name: string;
  reserveUsd: number;
  volume24hUsd: number;
  listed: boolean;
}

interface Position {
  mint: string;
  symbol: string;
  decimals: number;
  amountRaw: string;
  valueUsd: number | null;
  isNative: boolean;
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function PlanForm({ initial }: { initial?: { mint?: string; symbol?: string; usd?: number; p?: number } }) {
  const router = useRouter();
  const [query, setQuery] = useState(initial?.symbol ?? "");
  const [token, setToken] = useState<{ mint: string; symbol: string } | null>(initial?.mint ? { mint: initial.mint, symbol: initial.symbol ?? "" } : null);
  const [size, setSize] = useState(String(initial?.usd ?? 50_000));
  const [pace, setPace] = useState<number>(initial?.p ?? 10);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const listId = useId();
  const errId = useId();

  useEffect(() => {
    const q = query.trim();
    if (token && (q === token.symbol || q === token.mint)) return;
    if (q.length < 2 || MINT_RE.test(q)) {
      const t = setTimeout(() => setHits(null), 0);
      return () => clearTimeout(t);
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((j) => setHits(j.hits ?? []))
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, token]);

  function go(mint: string, usdSize: number, p: number) {
    setBusy(true);
    router.push(`/plan/${mint}?usd=${Math.round(usdSize)}&p=${p}`);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    const mint = token?.mint ?? (MINT_RE.test(q) ? q : null);
    const n = Number(size.replace(/[$,_\s]/g, ""));
    if (!mint) return setError("Pick a token from the list, or paste its Solana mint address.");
    if (!(n >= 1 && n <= 1e9)) return setError("Enter a size in dollars, from $1 to $1B.");
    setError(null);
    go(mint, n, pace);
  }

  return (
    <div>
      <form onSubmit={submit} className="rounded-card border border-line bg-surface p-4 shadow-[0_1px_0_var(--color-line)] sm:p-5" aria-describedby={error ? errId : undefined}>
        <div className="grid gap-4 sm:grid-cols-[1.5fr_1fr]">
          <div className="relative">
            <label htmlFor="tok" className="text-small font-medium text-ink">
              Token
            </label>
            <input
              id="tok"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setToken(null);
              }}
              placeholder="Name, symbol or mint address"
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-expanded={!!hits?.length}
              aria-controls={listId}
              className="mt-1.5 h-12 w-full rounded-lg border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-muted"
            />
            {hits && hits.length === 0 && query.trim().length >= 2 && (
              <p className="absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-line-strong bg-surface px-3 py-2 text-small text-muted">No Solana token matches. Paste the mint address instead.</p>
            )}
            {hits && hits.length > 0 && (
              <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-lg border border-line-strong bg-surface py-1 shadow-lg">
                {hits.map((h) => (
                  <li key={h.mint} role="option" aria-selected={false}>
                    <button
                      type="button"
                      onClick={() => {
                        setToken({ mint: h.mint, symbol: h.symbol });
                        setQuery(h.symbol);
                        setHits(null);
                      }}
                      className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-concrete"
                    >
                      <span className="min-w-0">
                        <Untrusted text={h.symbol} max={14} className="text-ink" /> <Untrusted text={h.name} max={26} className="text-caption text-muted" />
                        <span className="ledger block truncate text-[0.6875rem] text-muted">{h.mint}</span>
                      </span>
                      <span className="shrink-0 text-right text-caption text-muted">
                        {h.listed ? <span className="sign mr-1 rounded-sm bg-exit-soft px-1 text-[0.625rem] text-exit">CoinGecko listed</span> : <span className="mr-1 text-caution">not listed</span>}
                        <span className="ledger block">{usd(h.volume24hUsd, { compact: true })} 24 h vol.</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <label htmlFor="size" className="text-small font-medium text-ink">
              Position size (USD)
            </label>
            <div className="relative mt-1.5">
              <span aria-hidden="true" className="ledger absolute left-3 top-1/2 -translate-y-1/2 text-muted">
                $
              </span>
              <input
                id="size"
                inputMode="decimal"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                className="ledger h-12 w-full rounded-lg border border-line-strong bg-surface pl-7 pr-3 text-body text-ink"
              />
            </div>
          </div>
        </div>
        <fieldset className="mt-4">
          <legend className="text-small font-medium text-ink">Pace: each step at most this share of the volume that trades meanwhile</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {PACES.map((x) => (
              <label
                key={x.p}
                className={`press cursor-pointer rounded-pill border px-3.5 py-1.5 text-small has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-exit ${
                  pace === x.p ? "border-exit bg-exit-soft text-ink" : "border-line-strong text-ink"
                }`}
              >
                <input type="radio" name="pace" value={x.p} checked={pace === x.p} onChange={() => setPace(x.p)} className="sr-only" />
                {x.label} <span className="text-muted">· {x.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <button type="submit" disabled={busy} className="press h-12 rounded-pill bg-exit px-6 text-body font-semibold text-exit-ink disabled:opacity-70">
            {busy ? "Quoting every way down…" : "Plan my exit"}
          </button>
          <span className="text-caption text-muted">About 8 live quotes and 7 CoinGecko calls. Takes a few seconds.</span>
        </div>
        {error && (
          <p id={errId} role="alert" className="mt-3 text-small text-jump">
            {error}
          </p>
        )}
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-small">
        <span className="text-muted">Try:</span>
        {EXAMPLES.map((x) => (
          <button key={x.mint} type="button" onClick={() => go(x.mint, x.usd, pace)} className="press rounded-pill border border-line-strong bg-surface px-3 py-1 text-ink hover:border-exit">
            {usd(x.usd, { compact: true })} of {x.symbol}
          </button>
        ))}
      </div>
      <MyPositions pace={pace} />
    </div>
  );
}

function MyPositions({ pace }: { pace: number }) {
  const { address } = useWallet();
  const [data, setData] = useState<{ owner: string; positions: Position[] | null; error?: string } | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!address) return;
    const ctrl = new AbortController();
    fetch(`/api/positions?owner=${address}`, { signal: ctrl.signal })
      .then(async (r) => {
        const j = await r.json();
        setData({ owner: address, positions: r.ok ? j.positions : null, error: r.ok ? undefined : (j.message ?? "Couldn't read this wallet.") });
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [address]);

  if (!address) return null;
  const mine = data?.owner === address ? data : null;
  return (
    <section aria-label="Your positions" className="mt-6 rounded-card border border-line bg-surface p-4">
      <p className="text-small font-medium text-ink">Your positions</p>
      {!mine ? (
        <div className="mt-3 flex gap-2" aria-hidden="true">
          <span className="skeleton h-8 w-28" />
          <span className="skeleton h-8 w-24" />
          <span className="skeleton h-8 w-32" />
        </div>
      ) : mine.error ? (
        <p className="mt-2 text-small text-caution">{mine.error}</p>
      ) : !mine.positions?.length ? (
        <p className="mt-2 text-small text-muted">No priced positions over $20 in this wallet (USDC left out).</p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {mine.positions
            .filter((p) => p.amountRaw !== "0")
            .map((p) => (
              <button
                key={p.mint}
                type="button"
                onClick={() => router.push(`/plan/${p.mint}?raw=${p.amountRaw}&p=${pace}`)}
                className="press rounded-pill border border-line-strong px-3 py-1 text-small text-ink hover:border-exit"
              >
                <Untrusted text={p.symbol} max={12} /> <span className="ledger text-muted">{usd(p.valueUsd, { compact: true })}</span>
              </button>
            ))}
        </div>
      )}
      <p className="mt-2 text-caption text-muted">Balances from CoinGecko&apos;s wallet endpoint. SOL keeps 0.02 back for fees.</p>
    </section>
  );
}
