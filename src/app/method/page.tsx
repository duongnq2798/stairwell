import type { Metadata } from "next";
import Link from "next/link";
import { BASE_FEE_LAMPORTS, CLOSE_CALL_FLOOR, KNEE_TOLERANCE, MIN_GAP_HOURS, MIN_SLICE_USD, PRIORITY_CAP_LAMPORTS, SLICE_LADDER } from "@/lib/plan";

export const metadata: Metadata = {
  title: "Method and limits · Stairwell",
  description: "How Stairwell measures the jump, the stairs, the pace and the risk, which API call each number comes from, and where the method stops.",
};

const pctOf = (x: number) => `${Math.round(x * 1000) / 10}%`;

const CALLS: Array<[string, string, string]> = [
  ["CoinGecko", "/onchain/networks/solana/tokens/multi/{mint,wSOL}?include=top_pools", "Price, decimals, 24 h volume and reserves of the token; SOL price for fees"],
  ["CoinGecko", "/onchain/networks/solana/tokens/{mint}/info", "Mint and freeze authority (a freeze authority can stop any plan)"],
  ["CoinGecko", "/onchain/networks/solana/tokens/{mint}/pools?sort=h24_volume_usd_desc", "Which pools carry the token's volume"],
  ["CoinGecko", "/onchain/networks/solana/pools/{pool}/ohlcv/day?token={mint}", "30 days of daily volume, for up to 4 pools: the pace"],
  ["CoinGecko", "/coins/{id}/market_chart?days=90", "90 days of hourly prices (volatility, replay) and all-venue volume"],
  ["CoinGecko", "/onchain/networks/solana/pools/{pool}/ohlcv/hour?token={mint}", "Hourly candles instead, for tokens CoinGecko doesn't list as a coin"],
  ["CoinGecko", "/onchain/networks/solana/pools/{pool}/trades?trade_volume_in_usd_greater_than={x}", "Recent sells in the top pool at least one step large"],
  ["CoinGecko", "/onchain/search/pools?network=solana", "Token search box"],
  ["CoinGecko", "/onchain/wallets/{address}/balances?networks=solana", "Your positions, when you connect a wallet"],
  ["Jupiter", "lite-api.jup.ag/swap/v1/quote", "One quote for the whole position and one for each step size"],
  ["Jupiter", "lite-api.jup.ag/swap/v1/swap", "Builds the step's swap for your wallet to sign (checked: you are the only signer and fee payer)"],
  ["Solana RPC", "getSignatureStatuses, getTransaction", "Confirms each step and reads what you received from the chain"],
];

export default function Method() {
  return (
    <article className="mx-auto max-w-3xl px-4 pt-6 sm:px-6">
      <p className="sign text-exit">Method &amp; limits</p>
      <h1 className="mt-3 text-h1">How a plan is measured, and where it stops</h1>
      <p className="mt-5 text-lead text-ink">
        Every dollar figure on a plan is either a live Jupiter quote or a CoinGecko number, and links to the call it came from. The choices we made are named below.
        The verdicts are our rules, not CoinGecko&apos;s and not financial advice.
      </p>

      <Section title="The jump">
        <p>
          One Jupiter quote sells the whole position into USDC (ExactIn, 1% slippage). Its cost is the position at the CoinGecko onchain price minus the USDC out, minus
          the network fee. A quote can come in above the CoinGecko price: the two are separate measurements, taken seconds apart.
        </p>
      </Section>

      <Section title="The stairs">
        <p>
          The same position split into {SLICE_LADDER.slice(1, 5).join(", ")}… up to {SLICE_LADDER[SLICE_LADDER.length - 1]} equal steps, stopping before a step is worth less
          than ${MIN_SLICE_USD}. For each count we ask Jupiter to quote <em>one</em> step of that exact size and multiply by the number of steps (the last step takes the
          rounding remainder).
        </p>
        <p>
          <strong>The key assumption:</strong> every step meets the pools as they are now. That holds when arbitrage and other traders refill the pools between steps,
          which is why the steps are spaced (next section). A quote is a snapshot: it can&apos;t show how fast the pools refill.
        </p>
        <p>
          Each step pays a network fee. We charge the most it can be: {BASE_FEE_LAMPORTS.toLocaleString("en-US")} lamports base fee plus the {PRIORITY_CAP_LAMPORTS.toLocaleString("en-US")}{" "}
          lamport priority-fee ceiling our swap builder allows, at the CoinGecko SOL price.
        </p>
        <p>
          <strong>Our pick</strong> is the fewest steps whose proceeds come within {pctOf(KNEE_TOLERANCE)} of the position&apos;s value of the best staircase we were quoted.
          More steps than that mostly add transactions to sign.
        </p>
      </Section>

      <Section title="The pace">
        <p>
          We add up the daily candles of the pools carrying the token&apos;s volume (by 24 h volume, until they hold 90% of it, at most 4), drop the day in progress, and take
          the median of the last 30 full UTC days: a typical day. Volume in pools we skip is left out, so the pace errs slow.
        </p>
        <p>
          The gap between steps is set so that one step is your chosen share (5, 10 or 20%) of what trades in that gap on a typical day, spread evenly over 24 hours,
          and never less than {Math.round(MIN_GAP_HOURS * 60)} minutes. Pool volume counts buys and sells; real flow comes in bursts, not evenly.
        </p>
      </Section>

      <Section title="The risk of waiting">
        <p>
          Prices move while you walk down. We measure the standard deviation σ of hourly log returns over 90 days of CoinGecko hourly prices (or up to 1,000 hours of the
          top pool&apos;s candles for unlisted tokens). For n equal steps Δ hours apart, the average sale price has a standard deviation of σ·√(Δ·(n−1)(2n−1)/(6n)) in log
          terms, with no trend assumed. The table&apos;s &ldquo;price could drift&rdquo; band is ±1.645 of that (9 times in 10 under a normal model), and the chart&apos;s fog is the unsold
          part&apos;s value at that band.
        </p>
        <p>
          Then, without any model, we <strong>replay</strong> the schedule over history: start it at every hour of the last 90 days that leaves room for the whole schedule,
          and record the average sale price against the start price. We report the worst start, the 5th and 95th percentiles, and the share of starts that ended below the
          break-even: the price fall at which the stairs pay exactly what the jump pays. History includes the trend of that window; it is not a forecast.
        </p>
      </Section>

      <Section title="The verdict">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Take the stairs</strong> when the pick&apos;s saving over the jump is at least one standard deviation of its proceeds over the schedule.
          </li>
          <li>
            <strong>Close call</strong> when the saving is smaller than that swing but more than {pctOf(CLOSE_CALL_FLOOR)} of the position.
          </li>
          <li>
            <strong>Jump</strong> otherwise: the saving is too small to be worth the waiting and the transactions.
          </li>
        </ul>
      </Section>

      <Section title="Running it">
        <p>
          The run sheet lists every step with its time and today&apos;s quote, exports the steps to your calendar, and re-quotes the next step on demand. With a wallet connected,
          you can sell it: our server asks Jupiter for a fresh quote and a swap built for your address, checks you are the only signer and fee payer, and your wallet
          shows you the exact transaction. Stairwell never holds keys or funds. A step counts as done only after the chain confirms it; what you received is read from the
          transaction, and the running shortfall is kept only in your browser.
        </p>
      </Section>

      <Section title="Where it stops">
        <ul className="list-disc space-y-1 pl-5">
          <li>Quotes are snapshots. The next step will be quoted against different pools and a different price.</li>
          <li>We don&apos;t model pool refill speed, other sellers, or news. The pace cap is a rule of thumb, not a guarantee.</li>
          <li>Volatility and replays come from past prices. A token that fell over the window makes slow plans look worse; one that rose makes them look better.</li>
          <li>Hourly prices can&apos;t see swings inside an hour, so short schedules look calmer than they are.</li>
          <li>Jupiter&apos;s free endpoint may route differently from the app you use to sell.</li>
          <li>Token names and symbols come from onchain metadata, set by anyone. They are shown in mono and never as links.</li>
        </ul>
      </Section>

      <Section title="Every call">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-small">
            <thead>
              <tr className="border-b border-line text-left text-caption text-muted">
                <th className="py-2 pr-3 font-medium">Provider</th>
                <th className="py-2 pr-3 font-medium">Endpoint</th>
                <th className="py-2 font-medium">Used for</th>
              </tr>
            </thead>
            <tbody>
              {CALLS.map(([p, e, u]) => (
                <tr key={e} className="border-b border-line align-top">
                  <td className="py-2 pr-3 text-ink">{p}</td>
                  <td className="ledger py-2 pr-3 break-all text-caption text-ink">{e}</td>
                  <td className="py-2 text-muted">{u}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-small text-muted">
          All calls are made by our server; the CoinGecko key never reaches your browser. Data by CoinGecko API.{" "}
          <Link href="/" className="text-exit underline">
            Plan an exit
          </Link>
        </p>
      </Section>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-title">{title}</h2>
      <div className="mt-3 space-y-3 text-body text-ink [&_p]:max-w-[68ch]">{children}</div>
    </section>
  );
}
