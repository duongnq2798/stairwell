import type { Metadata } from "next";
import Link from "next/link";
import { GLOSSARY } from "@/lib/glossary";
import { BASE_FEE_LAMPORTS, CLOSE_CALL_FLOOR, KNEE_TOLERANCE, MAX_SLICES, MIN_GAP_HOURS, MIN_SLICE_USD, PRIORITY_CAP_LAMPORTS, SLICE_LADDER } from "@/lib/plan";

export const metadata: Metadata = {
  title: "Method and limits · Stairwell",
  description: "How Stairwell measures the jump, the stairs, the pace and the risk, which API call each number comes from, and where the method stops.",
};

const pctOf = (x: number) => `${Math.round(x * 10000) / 100}%`; // two decimals: 0.0025 prints 0.25%, not 0.3%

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
  ["Jupiter", "api.jup.ag/swap/v1/quote (lite-api.jup.ag without a key)", "One quote for the whole position and one for each step size"],
  ["Jupiter", "api.jup.ag/swap/v1/swap (lite-api.jup.ag without a key)", "Builds the step's swap for your wallet to sign (checked: you are the only signer and fee payer)"],
  ["Solana RPC", "getSignatureStatuses, getTransaction", "Confirms each step and reads what you received from the chain"],
  ["CoinGecko", "/onchain/networks/solana/pools/{pool}/trades", "Report card: a wallet's sells in the token's top 3 pools over the last 24 h"],
  ["CoinGecko", "/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=5", "Report card: the market at each fill (hourly candles for windows over ~3 days)"],
  ["Solana RPC", "getTransaction (jsonParsed)", "Report card: what each signature sold and received, from token balance changes"],
  ["Jupiter", "api.jup.ag/trigger/v2/auth/challenge, /auth/verify", "Auto-run: your wallet signs a login message (moves nothing)"],
  ["Jupiter", "api.jup.ag/trigger/v2/vault, /deposit/craft, /orders/dca", "Auto-run: your vault, the deposit we check before your wallet signs it, the schedule"],
  ["Jupiter", "api.jup.ag/trigger/v2/orders/history/dca, /orders/dca/cancel", "Auto-run: progress and fills, and stopping with the rest returned"],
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

      <p className="mt-4 text-small text-muted">
        New to crypto? Start with{" "}
        <Link href="/story" className="text-exit underline">
          the 2-minute story
        </Link>{" "}
        or the <a href="#words" className="text-exit underline">words we use</a>, then come back for the formulas.
      </p>

      <Section title="The jump">
        <p>
          One Jupiter quote sells the whole position into USDC (ExactIn, 1% slippage). Its cost is the position at the CoinGecko onchain price minus the USDC out, minus
          the network fee. A quote can come in above the CoinGecko price: the two are separate measurements, taken seconds apart.
        </p>
      </Section>

      <Section title="The stairs">
        <p>
          The same position split into {SLICE_LADDER.slice(1, 5).join(", ")}… up to {MAX_SLICES} equal steps, stopping before a step is worth less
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

      <Section title="The risk lab">
        <p>
          The lab re-prices schedules you didn&apos;t pick. Each step&apos;s cost comes from the impact curve the plan&apos;s own Jupiter quotes measured (what a step keeps,
          by size, interpolated in log size). Two shapes: equal steps, and bigger-first steps (the first three times the last, shrinking geometrically). The swing is the
          standard deviation of the proceeds if the price walks randomly at the measured hourly volatility while you sell: σ·√(Σᵢ Σⱼ outᵢ·outⱼ·min(tᵢ, tⱼ)). The schedules
          that no other beats on both cost and swing form the frontier; the slider picks the one that minimises cost + k × swing.
        </p>
        <p>
          The simulation replays the token&apos;s own hourly returns in 24-hour blocks, drawn at random (2,000 paths, a fixed seed per plan so the numbers don&apos;t jump).
          The trend over the window is taken out unless you tick the box, so a token that only went up doesn&apos;t make waiting look free. The stress slider moves the
          price in a straight line over the walk and shows where the stairs stop paying.
        </p>
      </Section>

      <Section title="The report card">
        <p>
          The report card grades a sale that already happened: from a wallet&apos;s sells in the CoinGecko trade feed (top 3 pools, last 24 h, trades of $200 or more), or
          from transaction signatures read on chain. The market at each fill is the typical price, (high + low + close) ÷ 3, of the 5-minute CoinGecko candle it fell
          in, or the last close within 6 hours when the pool was quiet. The arrival price is the open of the first fill&apos;s candle.
        </p>
        <p>
          Shortfall against arrival splits exactly in two: (1 − shortfall) = (1 − impact) × (1 + market move). Impact is what the fills gave up against the market at each
          moment (spread and price impact: the seller&apos;s doing). The market move is luck. The grade is on impact only, with our bands: A up to 0.3%, B up to 1%, C up
          to 2.5%, D up to 5%, F beyond. The interval VWAP and the share of the pool&apos;s volume are shown alongside.
        </p>
      </Section>

      <Section title="Auto-run">
        <p>
          Instead of signing every step, you can hand the remaining steps to Jupiter as one DCA order: the same amount, the same number of steps, the same gap. Your wallet
          signs a login message (it moves nothing) and one deposit into your own Jupiter vault, a custodial account run for Jupiter by Privy. Before your wallet sees the
          deposit, our server reads it: you must be the only signer and the fee payer, it may only call the programs a token deposit needs, it must move exactly the
          amount you asked, only to your vault, and grant no token permissions. A deposit that fails any check is never shown to your wallet. A stop is checked the same
          way: nothing may leave your wallet.
        </p>
        <p>
          Jupiter&apos;s keeper then sells one round per gap and sends the USDC to your wallet. It sets each round&apos;s slippage from live markets; you can&apos;t cap it,
          so the 1% minimum of a hand-signed step does not apply. Each round must be worth at least $10 (we ask for $11), rounds are equal, and a wallet can have 10 live
          orders. The fills link to the report card, read from the chain.
        </p>
      </Section>

      <Section title="Where it stops">
        <ul className="list-disc space-y-1 pl-5">
          <li>Quotes are snapshots. The next step will be quoted against different pools and a different price.</li>
          <li>We don&apos;t model pool refill speed, other sellers, or news. The pace cap is a rule of thumb, not a guarantee.</li>
          <li>Volatility and replays come from past prices. A token that fell over the window makes slow plans look worse; one that rose makes them look better.</li>
          <li>Hourly prices can&apos;t see swings inside an hour, so short schedules look calmer than they are.</li>
          <li>Jupiter&apos;s free endpoint may route differently from the app you use to sell.</li>
          <li>The risk lab&apos;s cost curve is today&apos;s quotes; its swing assumes a random walk, and its simulation can only replay the past it was given.</li>
          <li>The report card&apos;s trade feed covers the last 24 hours and the top 3 pools. Sells through other pools need their signatures.</li>
          <li>An auto-run trusts Jupiter&apos;s keeper and Privy&apos;s vault while your tokens wait. Stairwell can check the deposit, not how the keeper sells.</li>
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

      <Words />
    </article>
  );
}

function Words() {
  const label: Record<string, string> = {
    token: "Token",
    usdc: "USDC",
    pool: "Pool",
    jupiter: "Jupiter",
    quote: "Quote",
    impact: "Price impact",
    slippage: "Slippage",
    volume: "Volume",
    pace: "Pace",
    swing: "Typical swing",
    replay: "Replay (past starts)",
    breakeven: "Break-even",
    frontier: "Best-trade-off line",
    wallet: "Wallet",
    dca: "DCA",
    vault: "Vault",
    keeper: "Keeper (selling robot)",
    vwap: "VWAP",
    arrival: "Starting (arrival) price",
    luck: "Luck (market move)",
    candle: "Candle",
  };
  return (
    <section id="words" className="mt-10 scroll-mt-24">
      <h2 className="text-title">Words we use</h2>
      <p className="mt-2 text-small text-muted">Plain meanings, no crypto knowledge needed. On a plan, tap any dotted word to see the same note.</p>
      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-[11rem_1fr]">
        {(Object.keys(GLOSSARY) as (keyof typeof GLOSSARY)[]).map((k) => (
          <div key={k} className="contents">
            <dt className="text-small font-medium text-ink">{label[k] ?? k}</dt>
            <dd className="text-small text-muted">{GLOSSARY[k]}</dd>
          </div>
        ))}
      </dl>
    </section>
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
