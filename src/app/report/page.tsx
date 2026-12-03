import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SourcesList } from "@/components/panels";
import { ReportCard } from "@/components/report-card";
import { Untrusted } from "@/components/untrusted";
import { EXAMPLES } from "@/lib/examples";
import { amount as fmtAmount, usd } from "@/lib/format";
import { buildReportData, FEED_MIN_USD, ReportError, sellersToday, type ReportData } from "@/lib/report";

export const metadata: Metadata = {
  title: "Execution report card · Stairwell",
  description: "How well did a sale go? Every fill measured against CoinGecko candles: spread and impact, the arrival price, the interval VWAP.",
};

type SP = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || null;

export default function ReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Loader searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Loader({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  await connection();
  const tx = (one(sp.tx) ?? "").split(/[\s,]+/).filter(Boolean);
  const mint = one(sp.mint);
  const wallet = one(sp.wallet);
  if (!tx.length && !(mint && wallet)) return <Index />;
  let data: ReportData;
  try {
    data = await buildReportData({ mint, wallet, tx, vault: one(sp.vault) });
  } catch (e) {
    if (e instanceof ReportError) return <Problem code={e.code} body={e.message} />;
    return <Problem code="upstream" body="A data source didn't answer in time. Try again in a minute." />;
  }
  return <Body data={data} />;
}

function Body({ data }: { data: ReportData }) {
  const r = data.report;
  return (
    <div className="space-y-8 pt-4">
      <header>
        <p className="sign text-exit">Execution report card</p>
        <h1 className="mt-2 max-w-[26ch] text-h1">
          {usd(r.receivedUsd, { compact: true })} of <Untrusted text={data.token.symbol} max={12} /> sold in {r.fills.length} fill{r.fills.length === 1 ? "" : "s"}
        </h1>
        <p className="mt-3 max-w-[70ch] text-small text-muted">
          {data.kind === "feed" ? (
            <>
              From CoinGecko&apos;s trade feed: every sell of at least ${data.feedMinUsd} by this wallet that the feed lists for the token&apos;s top pools in the last 24 h
              (it returns up to 300 trades per pool, so a busy pool&apos;s earlier trades can be missing). Dollar values are CoinGecko&apos;s.
            </>
          ) : (
            <>From {r.fills.length} transaction{r.fills.length === 1 ? "" : "s"} read from Solana: what the wallet sold and the USDC or USDT it received.</>
          )}
        </p>
        {data.wallet && (
          <p className="ledger mt-2 break-all text-caption text-muted">
            Wallet {data.wallet} ·{" "}
            <a className="text-exit underline" href={`https://solscan.io/account/${data.wallet}`} target="_blank" rel="noreferrer">
              Solscan
            </a>
          </p>
        )}
        {data.skipped.length > 0 && (
          <ul className="mt-3 space-y-0.5 text-small text-caution">
            {data.skipped.slice(0, 6).map((s) => (
              <li key={s}>▲ Skipped {s}</li>
            ))}
          </ul>
        )}
      </header>
      <ReportCard data={data} />
      <section className="rounded-card border border-line bg-surface p-4 text-small text-muted sm:p-6">
        <h2 className="text-title text-ink">How to read it</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5">
          <li><strong className="text-ink">Against the market at each fill</strong> is what the seller controls: the spread and price impact of each sale. The grade uses only this.</li>
          <li><strong className="text-ink">Market move while selling</strong> is what nobody controls: the pool&apos;s price from the first fill to each later one.</li>
          <li><strong className="text-ink">Against the arrival price</strong> is both together, the classic implementation shortfall. <strong className="text-ink">Against the VWAP</strong> compares the average price with the volume-weighted price of the whole window.</li>
          <li>Candles are 5-minute (or hourly for long windows) and use the typical price; a fill inside a fast candle can look better or worse than it was.</li>
        </ul>
      </section>
      <SourcesList sources={data.sources} generatedAt={data.generatedAt} />
      <p className="text-small">
        <Link href="/report" className="text-exit underline">
          Grade another seller
        </Link>{" "}
        ·{" "}
        <Link href={`/plan/${data.token.mint}?usd=${Math.round(r.receivedUsd)}&p=10`} className="text-exit underline">
          Plan an exit of this size
        </Link>
      </p>
    </div>
  );
}

async function Index() {
  const picks = EXAMPLES.filter((e) => e.symbol !== "SOL");
  const lists = await Promise.all(picks.map((e) => sellersToday(e.mint, 5).then((r) => ({ e, ...r })).catch(() => ({ e, sellers: [], pools: 0, sourceEndpoint: "" }))));
  return (
    <div className="space-y-10 pt-6">
      <header>
        <p className="sign text-exit">Execution report card</p>
        <h1 className="mt-2 max-w-[20ch] text-h1">How well did that sale go?</h1>
        <p className="mt-4 max-w-[62ch] text-lead text-ink">
          Every fill measured against the market at that moment, the price when selling began, and the volume-weighted price of the window. Prices are CoinGecko
          candles of the pool sold into.
        </p>
      </header>

      <section aria-labelledby="today">
        <h2 id="today" className="text-h2">
          Sold in pieces today
        </h2>
        <p className="mt-1 max-w-[66ch] text-small text-muted">
          Wallets that sold in at least three pieces in the last 24 h and sold at least twice what they bought, from CoinGecko&apos;s trade feed (sells of ${FEED_MIN_USD}{" "}
          or more, top three pools). Public onchain activity; pick one to grade it.
        </p>
        <div className="mt-5 grid gap-6 md:grid-cols-3">
          {lists.map(({ e, sellers }) => (
            <div key={e.mint} className="rounded-card border border-line bg-surface p-4">
              <h3 className="text-title">{e.symbol}</h3>
              {sellers.length === 0 ? (
                <p className="mt-2 text-small text-muted">No piecemeal sellers in the feed right now.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line">
                  {sellers.map((s) => (
                    <li key={s.wallet}>
                      <Link href={`/report?mint=${e.mint}&wallet=${s.wallet}`} className="press flex items-baseline justify-between gap-3 py-2 hover:text-exit">
                        <span className="ledger text-small text-ink">
                          {s.wallet.slice(0, 4)}…{s.wallet.slice(-4)}
                        </span>
                        <span className="ledger text-small text-muted">
                          {usd(s.soldUsd, { compact: true })} · {fmtAmount(s.sells)} sells
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="own" className="grid gap-6 md:grid-cols-2">
        <form action="/report" method="get" className="rounded-card border border-line bg-surface p-4 sm:p-6">
          <h2 id="own" className="text-title">
            A wallet and a token
          </h2>
          <p className="mt-1 text-small text-muted">Grades that wallet&apos;s sells of the token in the last 24 h, from CoinGecko&apos;s trade feed.</p>
          <label className="mt-4 block text-small font-medium text-ink" htmlFor="r-mint">
            Token mint
          </label>
          <input id="r-mint" name="mint" required pattern="[1-9A-HJ-NP-Za-km-z]{32,44}" className="ledger mt-1 h-11 w-full rounded-lg border border-line-strong bg-white px-3 text-small" placeholder="JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" />
          <label className="mt-3 block text-small font-medium text-ink" htmlFor="r-wallet">
            Wallet
          </label>
          <input id="r-wallet" name="wallet" required pattern="[1-9A-HJ-NP-Za-km-z]{32,44}" className="ledger mt-1 h-11 w-full rounded-lg border border-line-strong bg-white px-3 text-small" />
          <button className="press mt-4 h-11 rounded-pill bg-exit px-5 text-small font-medium text-exit-ink">Grade it</button>
        </form>
        <form action="/report" method="get" className="rounded-card border border-line bg-surface p-4 sm:p-6">
          <h2 className="text-title">Your own transactions</h2>
          <p className="mt-1 text-small text-muted">Paste up to 64 signatures of sales into USDC or USDT, any age. Each is read from Solana. Stairwell&apos;s run sheet links here after your steps.</p>
          <label className="mt-4 block text-small font-medium text-ink" htmlFor="r-tx">
            Transaction signatures
          </label>
          <textarea id="r-tx" name="tx" required rows={4} className="ledger mt-1 w-full rounded-lg border border-line-strong bg-white p-3 text-caption" placeholder="One per line, or separated by commas" />
          <button className="press mt-3 h-11 rounded-pill bg-exit px-5 text-small font-medium text-exit-ink">Grade them</button>
        </form>
      </section>
    </div>
  );
}

function Problem({ code, body }: { code: string; body: string }) {
  return (
    <div className="mx-auto mt-6 max-w-xl rounded-card border border-dashed border-line-strong bg-surface p-6 text-center">
      <p className="ledger text-caption text-muted">{code}</p>
      <h1 className="mt-2 text-title text-ink">No report card for that.</h1>
      <p className="mt-2 text-small text-muted">{body}</p>
      <Link href="/report" className="press mt-5 inline-flex h-10 items-center rounded-pill border border-line-strong px-4 text-small text-ink">
        Grade another seller
      </Link>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-6 pt-6" aria-busy="true">
      <p className="sr-only" role="status">
        Reading the trades and CoinGecko candles…
      </p>
      <div aria-hidden="true" className="skeleton h-12 w-full max-w-xl" />
      <div aria-hidden="true" className="skeleton h-64" />
      <div aria-hidden="true" className="skeleton h-72" />
    </div>
  );
}
