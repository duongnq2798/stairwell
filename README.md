# Stairwell

**Jump, or take the stairs? An exit planner for Solana token positions.**

You hold a position and want out. A price screen says it's worth $250k. Selling it in one swap can pay far less, and selling it slowly means the price can move while you wait. Stairwell measures both sides of that trade-off with live data, then helps you run the plan:

- **The 2-minute story** (`/story`): for someone who has never sold a token. One live example ($250k of BONK) told one idea per scene: what the screen says, what selling at once really pays, why (a pool sketch and a chart of cents per $1 against sale size, from the plan's own quotes), the stairs, the price fog, and a 100-dot chart of how often the plan ended worse over the last 90 days. Every number is live; dotted words open a plain meaning when tapped.

- **The jump**: one live Jupiter quote for the whole position into USDC, next to the CoinGecko price. The gap is what selling at once costs.
- **The stairs**: the same position in 2, 4, 8… up to 128 equal steps (stopping before a step is worth less than $20). For each count, Stairwell asks Jupiter to quote **one step of that exact size** and multiplies. Every row of the table is a real quote, not an impact model.
- **The pace**: 30 days of the token's daily DEX volume from CoinGecko (summed over the pools that carry it) set the gap between steps, so each step is only 5, 10 or 20% of what trades meanwhile. Traders call this a participation cap.
- **The risk**: 90 days of CoinGecko hourly prices give the typical swing over the schedule (a no-trend estimate drawn as a "fog" around the stairs), and a **replay**: the same schedule started at every hour of the last 90 days, with the share of starts that ended worse than the jump.
- **The verdict**: *take the stairs* when the saving beats one typical price swing over the schedule, *close call* when it doesn't, *jump* when the saving is too small to bother (rules on `/method`, labelled as ours).
- **The risk lab**: every schedule on one cost-against-swing map (equal steps from the quotes, bigger-first steps priced on the impact curve those quotes measure), a slider for how much swings bother you that picks the best schedule on the frontier, the chosen schedule run through **2,000 resampled versions of the last 90 days** (24-hour blocks of real hourly CoinGecko returns), and a stress slider that pushes the price by hand and finds where the stairs stop paying.
- **The run sheet**: every step with its time and today's quote, a calendar file (.ics) with one reminder per step, a live **re-quote** of the next step against the plan, and, with your wallet connected, **hold to take the step**: Jupiter builds the swap for your address, you sign it in your wallet, the receipt is read from the chain, and the running shortfall against the planning price is kept in your browser.
- **Auto-run**: or hand the remaining steps to **Jupiter's DCA** (Trigger API v2) as one order: same amount, steps and gap. Your wallet signs a login message and one deposit into your own Jupiter vault; the keeper sells a round per gap and pays the USDC to your wallet. Before your wallet sees the deposit, Stairwell reads it: you must be the only signer and fee payer, only the programs a token deposit needs, exactly the amount you asked, only into your vault, no token approvals; anything else is stopped. The custody (a Privy-managed vault), the keeper's uncappable slippage and the $10-a-round minimum are stated before you start, and you can stop it any time to get the rest back.
- **The report card**: grade a sale that already happened, yours or anyone's. From a wallet's sells in CoinGecko's trade feed (or from transaction signatures read on chain), each fill is measured against the 5-minute CoinGecko candle it fell in. The shortfall against the arrival price splits exactly into **impact** (what the fills gave up: the seller's doing) and **market move** (luck), with the interval VWAP and the share of the pool's volume. The grade is on impact only, with bands labelled as ours. Steps taken by hand or by auto-run link straight to it.

Every plan opens with **In plain words**: three sentences from the same numbers (what selling at once pays and loses, in cents of every dollar; what the stairs pay; the catch, with the replay result). Jargon (pool, price impact, replay, VWAP, vault…) is a dotted word with a one-line meaning, and `/method` lists them all under *Words we use*. Every figure carries a chip (CG, JUP) that links to the API call it came from, and each plan can be downloaded as JSON.

Found live on 3 Dec 2026 at about 09:20 UTC, as in the demo video (quotes move, so the live page will differ): selling **$250k of BONK** at once was quoted at **$89.1k (−64%)**: you'd lose 64 cents of every dollar; **16 steps** over about 6.5 days at a 10% pace were quoted at **$246.5k (−1.4%)**. The stairs lose to the jump only if BONK's average sale price falls about 64% during the walk; none of 2,005 hourly starts in the last 90 days did. For **$10k of JUP** the answer is the opposite: the stairs save only $7.05, not worth the extra transaction, so Stairwell says jump.

> Built for **Long Tail**, a Solana hackathon by CoinGecko API × Superteam (1–15 Dec 2026), **Trading & Financial Markets** track. All code was written from 3 Dec 2026. It shares a few helper files with the same author's other entries (the CoinGecko client, the Jupiter quote and swap builders, Wallet Standard connect); the product, its planner, pages and repo are separate.

- **Live:** https://stairwell-phi.vercel.app
- **Demo video (2:56, with voice-over):** https://youtu.be/DkkooaMxBkI (also on the site: https://stairwell-phi.vercel.app/demo.mp4)

| | |
|---|---|
| ![Home: the question, the planner form and a live example](docs/screenshots/1-home.png) | ![A plan: the verdict, the walk down with its price fog, and where each way down lands](docs/screenshots/2-plan.png) |
| ![Every way down: one live quote per step size, with time, drift and history](docs/screenshots/3-every-way-down.png) | ![The pace (daily volume vs the plan's daily pace) and the risk (90-day prices, replay)](docs/screenshots/4-pace-and-risk.png) |
| ![Risk lab: every schedule on a cost-against-swing map, and the chosen one through 2,000 resampled histories](docs/screenshots/5-risk-lab.png) | ![Run sheet: steps, calendar export, live re-quote and hold to take the step](docs/screenshots/6-run-sheet.png) |
| ![Auto-run on Jupiter: the remaining steps as one DCA order, with custody, slippage, fees and limits stated](docs/screenshots/7-auto-run.png) | ![Report card index: wallets selling in pieces today, from CoinGecko's trade feed](docs/screenshots/8-report-index.png) |
| ![Report card: grade, impact against the market at each fill, market move, VWAP](docs/screenshots/9-report-card.png) | ![The plan on a phone](docs/screenshots/10-phone.png) |
| ![The 2-minute story: one live example, one idea per scene](docs/screenshots/11-story.png) | ![The story's replay scene: 100 dots, one per hundredth of the past starts](docs/screenshots/12-story-replay.png) |
| ![Why selling in pieces can pay more: cents per $1 against sale size, from live quotes, and a three-frame pool sketch](docs/screenshots/13-why.png) | ![The story on a phone](docs/screenshots/14-story-phone.png) |

## How CoinGecko API is used

| What it drives | Endpoint |
|---|---|
| Price, decimals, 24 h volume, reserves; SOL price for the fee estimate (one call) | `/onchain/networks/solana/tokens/multi/{mint,wSOL}?include=top_pools` |
| Freeze / mint authority warning (a freeze authority can stop any plan) | `/onchain/networks/solana/tokens/{mint}/info` |
| Which pools carry the token's volume, and how much of it | `/onchain/networks/solana/tokens/{mint}/pools?sort=h24_volume_usd_desc` |
| **The pace**: 30 days of daily volume for up to 4 pools, summed by UTC day | `/onchain/networks/solana/pools/{pool}/ohlcv/day?token={mint}` |
| **The risk**: 90 days of hourly prices (volatility, replay) and all-venue volume | `/coins/{id}/market_chart?vs_currency=usd&days=90` |
| The risk for tokens CoinGecko doesn't list as a coin: up to 1,000 hourly candles | `/onchain/networks/solana/pools/{pool}/ohlcv/hour?token={mint}` |
| "Sells this big" column: recent sells in the top pool at least one step large | `/onchain/networks/solana/pools/{pool}/trades?trade_volume_in_usd_greater_than={x}` |
| Token search (CoinGecko-listed tokens first, so symbol impostors sink) | `/onchain/search/pools?network=solana&include=base_token` |
| "Your positions" after you connect a wallet | `/onchain/wallets/{address}/balances?networks=solana` |
| **Report card**: a wallet's sells (and who sold in pieces today) in the token's top 3 pools | `/onchain/networks/solana/pools/{pool}/trades?trade_volume_in_usd_greater_than=200` |
| **Report card**: the market at each fill, the arrival price and the interval VWAP (5-minute or hourly candles) | `/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=5&before_timestamp=…` |
| **Risk lab**: the simulation resamples the same 90 days of hourly prices the plan already fetched | (no extra call) |

All calls are made by the server; the key never reaches the browser. Attribution: "Data by CoinGecko API" in the header line and footer of every page.

## How Solana is used

- **Jupiter** (Solana's swap aggregator) quotes the jump and one step of every size into USDC; its route (Whirlpool, Meteora DLMM, …) and price impact are shown per step.
- **Wallet Standard** connect (Phantom, Solflare, Backpack…) lists your positions and lets you **take a step**: the server asks Jupiter for a fresh quote and a swap built for your address, checks that you are the fee payer and the only signer, and your wallet signs and sends it. Stairwell never holds keys or funds.
- **Solana RPC** confirms each step (`getSignatureStatuses`, `getTransaction`) and reads the USDC you actually received from the transaction's token balances. A step counts as done only after confirmation. The report card reads any sale's signatures the same way.
- **Jupiter Trigger API v2** runs the auto-run: `auth/challenge` and `auth/verify` (your wallet signs a message), `vault`, `deposit/craft` (checked by `src/lib/trigger-check.ts` before your wallet signs it), `orders/dca`, `orders/history/dca` for the fills, and `orders/dca/cancel` to stop. An optional `JUPITER_API_KEY` stays on the server.

## Is the math right?

- Every dollar is a quote or a CoinGecko number; the JSON of any plan is at `/api/plan?mint=…&usd=…&p=10`.
- The standard deviation of the average sale price of *n* steps Δ hours apart is σ·√(Δ·(n−1)(2n−1)/(6n)) for hourly log-volatility σ and no trend. Unit tests check it against a brute-force covariance sum and its σ√(T/3) limit.
- Risk lab: the swing of the proceeds is σ·√(Σᵢ Σⱼ outᵢ·outⱼ·min(tᵢ, tⱼ)); tests match it to the closed form for equal steps and to a brute-force covariance sum, and check the frontier, the stress move and that the seeded simulation is repeatable.
- Report card: (1 − shortfall) = (1 − impact) × (1 + market move) holds exactly and is tested, with the VWAP, the candle lookup (a quiet minute takes the last close, within 6 hours) and the grade bands.
- Auto-run: the deposit check is tested on real transactions built with `@solana/web3.js`, including a deposit split to a stranger, a hidden token approval, SOL sent elsewhere, a destination hidden in a lookup table and an inflated priority fee.
- The replay, pace, pool choice, volume sums, break-even, verdict rules, chart geometry, calendar file and the local step ledger are unit-tested too (`pnpm test`, 135 tests).
- Limits are listed on `/method`: quotes are snapshots and assume the pools refill between steps; pool refill speed, other sellers and news are not modelled; history includes its own trend and is not a forecast; hourly prices can't see swings inside an hour.

## Run it

```bash
pnpm install
cp .env.example .env.local   # add COINGECKO_API_KEY (Analyst/Pro key: COINGECKO_API_TIER=pro); JUPITER_API_KEY is optional
pnpm dev                     # http://localhost:3000
pnpm test                    # unit tests
pnpm build                   # production build
```

Without a key the app runs in a labelled development mode on GeckoTerminal's keyless API (no price history, so no risk numbers).

Not financial advice. Stairwell plans how to sell, never whether to.
