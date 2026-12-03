import "server-only";
import { dataMode, SourceLog, tokenInfo, tokensMarket, USDC, WSOL } from "./coingecko";
import { usd } from "./format";
import { JUPITER_QUOTE_ENDPOINT, quoteToUsdc } from "./jupiter";
import { coinMarketChart90, poolDaily, poolHourly, poolTrades, tokenPools, type PoolSummary, type Trade } from "./market";
import {
  averagePriceSd,
  breakEvenFactor,
  chanceBelow,
  choosePools,
  DEFAULT_PARTICIPATION,
  feesUsd,
  gapHours,
  hourlySigma,
  median,
  participationOf,
  pickOption,
  replaySchedule,
  sliceCounts,
  sumDailyVolume,
  toHourly,
  totalFromSlice,
  verdictFor,
} from "./plan";
import { logReturns } from "./lab";
import { isValidSolanaAddress } from "./solana-rpc";
import { decimalToRaw, rawForUsdAtPrice } from "./token-math";
import type { Plan, PlanOption } from "./types";

export class PlanError extends Error {
  constructor(
    public code: "invalid-input" | "unknown-token" | "no-price" | "is-usdc",
    message: string,
  ) {
    super(message);
  }
}

export interface BuildInput {
  mint: string;
  /** Exactly one of amountRaw / usd. */
  amountRaw?: string;
  /** Decimal token amount, converted once the token's decimals are known. */
  amount?: string;
  usd?: number;
  participation?: number;
}

export async function buildPlan(input: BuildInput): Promise<Plan> {
  const { mint } = input;
  if (!isValidSolanaAddress(mint)) throw new PlanError("invalid-input", "That isn't a Solana token address.");
  if (mint === USDC) throw new PlanError("is-usdc", "This is already USDC, the currency the plan sells into.");
  const participation = clampParticipation(input.participation);
  const log = new SourceLog();
  const warnings: string[] = [];

  // 1. Price, decimals, 24 h volume (CoinGecko onchain), with SOL for the fee estimate in the same call.
  const { market } = await tokensMarket(mint === WSOL ? [WSOL] : [mint, WSOL], log);
  const t = market.get(mint);
  if (!t) throw new PlanError("unknown-token", "CoinGecko has no Solana token at this address.");
  if (!t.priceUsd || t.priceUsd <= 0) throw new PlanError("no-price", "CoinGecko has no price for this token, so there is nothing to measure against.");
  const solPriceUsd = market.get(WSOL)?.priceUsd ?? null;

  const amountRaw =
    input.amountRaw ?? (input.amount ? decimalToRaw(input.amount, t.decimals) : rawForUsdAtPrice(input.usd ?? 0, t.priceUsd, t.decimals));
  if (!/^\d+$/.test(amountRaw) || BigInt(amountRaw) <= BigInt(0)) throw new PlanError("invalid-input", "Enter a size above zero.");
  const amount = Number(amountRaw) / 10 ** t.decimals;
  const screenUsd = amount * t.priceUsd;

  // 2. In parallel: safety facts, pools, coin history.
  const [info, poolsRes, coinChart] = await Promise.all([
    tokenInfo(mint, log).catch(() => null),
    tokenPools(mint, log).catch(() => null),
    t.coingeckoCoinId && dataMode() !== "dev-keyless" ? coinMarketChart90(t.coingeckoCoinId).catch(() => null) : Promise.resolve(null),
  ]);
  const pools: PoolSummary[] = poolsRes?.pools ?? [];
  const chosen = choosePools(pools, t.volume24hUsd, 0.9, 4);
  const top = chosen[0] ?? pools[0] ?? null;

  const counts = sliceCounts(screenUsd);
  const smallestSliceUsd = screenUsd / counts[counts.length - 1];

  // 3. Daily DEX volume (the chosen pools), hourly history fallback, trades in the top pool, and one Jupiter quote per slice size.
  const [daily, poolHist, trades, quotes] = await Promise.all([
    Promise.all(chosen.map((p) => poolDaily(p.address, mint).catch(() => null))),
    !coinChart && top && dataMode() !== "dev-keyless" ? poolHourly(top.address, mint).catch(() => null) : Promise.resolve(null),
    top ? poolTrades(top.address, mint, Math.max(1, smallestSliceUsd)).catch(() => null) : Promise.resolve(null),
    Promise.all(counts.map((n) => quoteSlice(mint, amountRaw, n, log))),
  ]);

  const dailyOk = daily.filter((d): d is NonNullable<typeof d> => d !== null);
  const days = sumDailyVolume(dailyOk, Date.now()).slice(-30);
  const volumeSourceId = dailyOk.length
    ? log.add(
        dataMode() === "dev-keyless" ? "geckoterminal" : "coingecko",
        `${dataMode() === "dev-keyless" ? "GeckoTerminal" : "CoinGecko"} · daily candles for the top ${dailyOk.length} pool${dailyOk.length === 1 ? "" : "s"}`,
        "/onchain/networks/solana/pools/{pool}/ohlcv/day?token={address}",
      ).id
    : null;
  const typicalDayUsd = median(days.map((d) => d.usd));
  const quietDayUsd = days.length ? Math.min(...days.map((d) => d.usd)) : null;
  const coverage =
    t.volume24hUsd && t.volume24hUsd > 0 ? Math.min(1, chosen.reduce((a, p) => a + (p.volume24hUsd ?? 0), 0) / t.volume24hUsd) : null;

  // History: CoinGecko coin chart (hourly, 90 days, all venues) when listed, else the top pool's hourly candles.
  let history: Plan["history"] = { kind: "none", hours: 0, sigmaHourly: null, changePct: null, sourceId: null, spark: [], returns: [] };
  let hourly: number[] = [];
  let globalVolume: Plan["globalVolume"] = null;
  if (coinChart && coinChart.prices.length > 48) {
    const src = log.add("coingecko", "CoinGecko · price and volume, 90 days (hourly)", "/coins/{id}/market_chart?vs_currency=usd&days=90");
    hourly = toHourly(coinChart.prices);
    history = { kind: "coin-market-chart", hours: hourly.length, sigmaHourly: hourlySigma(hourly), changePct: change(hourly), sourceId: src.id, spark: spark(coinChart.prices), returns: rounded(logReturns(hourly)) };
    const gv = median(coinChart.volumes.map((v) => v[1]).filter((v) => v > 0));
    globalVolume = gv ? { typicalDayUsd: gv, sourceId: src.id } : null;
  } else if (poolHist && poolHist.length > 48) {
    const src = log.add("coingecko", "CoinGecko · top pool hourly candles (up to 1,000 h)", "/onchain/networks/solana/pools/{pool}/ohlcv/hour?token={address}");
    const pts = poolHist.map((c) => [c[0] * 1000, c[4]] as [number, number]);
    hourly = toHourly(pts);
    history = { kind: "pool-ohlcv", hours: hourly.length, sigmaHourly: hourlySigma(hourly), changePct: change(hourly), sourceId: src.id, spark: spark(pts), returns: rounded(logReturns(hourly)) };
  }

  let tradesOut: Plan["trades"] = null;
  const sells: Trade[] = (trades ?? []).filter((x) => x.kind === "sell");
  if (trades && top) {
    const src = log.add(
      dataMode() === "dev-keyless" ? "geckoterminal" : "coingecko",
      `${dataMode() === "dev-keyless" ? "GeckoTerminal" : "CoinGecko"} · recent trades in the top pool`,
      "/onchain/networks/solana/pools/{pool}/trades?trade_volume_in_usd_greater_than={size}",
    );
    const oldest = trades.reduce<string | null>((a, x) => (a === null || x.at < a ? x.at : a), null);
    tradesOut = {
      windowFrom: oldest,
      capped: trades.length >= 300,
      thresholdUsd: Math.max(1, Math.floor(smallestSliceUsd)),
      sourceId: src.id,
      largestSellUsd: sells.length ? Math.max(...sells.map((s) => s.usd)) : null,
    };
  }

  // 4. Options. The single sale is the benchmark every sliced plan is measured against.
  const base = counts.map((n, i) => {
    const q = quotes[i];
    const fees = feesUsd(n, solPriceUsd);
    return { n, q, fees, proceeds: q.outUsd === null ? null : totalFromSlice(q.outUsd, q.sliceRaw, amountRaw) - fees };
  });
  const onceUsd = base[0]?.proceeds ?? null;
  const options: PlanOption[] = base.map(({ n, q, fees, proceeds }) => {
    const sliceUsd = screenUsd / n;
    const gap = n === 1 ? 0 : gapHours(sliceUsd, typicalDayUsd, participation);
    const riskSd = history.sigmaHourly === null ? (n === 1 ? 0 : null) : averagePriceSd(history.sigmaHourly, gap, n);
    const breakEven = n === 1 ? null : breakEvenFactor(onceUsd, proceeds);
    return {
      slices: n,
      sliceRaw: q.sliceRaw,
      sliceUsd,
      sliceOutUsd: q.outUsd,
      sliceMinOutUsd: q.minOutUsd,
      slicePriceImpactPct: q.priceImpactPct,
      route: q.route,
      quoteSourceId: q.sourceId,
      proceedsUsd: proceeds,
      costUsd: proceeds === null ? null : screenUsd - proceeds,
      costPct: proceeds === null ? null : (screenUsd - proceeds) / screenUsd,
      feesUsd: fees,
      gapHours: gap,
      durationHours: (n - 1) * gap,
      participation: n === 1 ? (typicalDayUsd ? screenUsd / typicalDayUsd : null) : participationOf(sliceUsd, gap, typicalDayUsd),
      riskSd,
      replay: hourly.length ? replaySchedule(hourly, gap, n, breakEven) : null,
      breakEven,
      chanceWorseThanOnce: breakEven === null || riskSd === null ? null : chanceBelow(breakEven, riskSd),
      sellsAtLeastSlice: trades ? sells.filter((s) => s.usd >= sliceUsd).length : null,
    };
  });

  const pick = pickOption(options, screenUsd);
  const verdict = verdictFor(options, pick, screenUsd, (x) => usd(x));

  if (dataMode() === "dev-keyless") warnings.push("Development mode: no CoinGecko key is set, so onchain data comes from GeckoTerminal's keyless API and there is no price history.");
  if (!days.length) warnings.push("No daily volume history for this token's pools, so the pace falls back to the 5-minute minimum gap.");
  if (coverage !== null && coverage < 0.6) warnings.push(`The pools we read carry ${Math.round(coverage * 100)}% of the token's 24 h volume; the pace is conservative.`);
  if (history.sigmaHourly === null) warnings.push("Not enough price history to measure price swings; timing risk is unknown.");
  if (info?.freezeAuthority) warnings.push("This token has a freeze authority: its issuer can freeze holders' accounts, which would stop any plan.");

  return {
    generatedAt: new Date().toISOString(),
    dataMode: dataMode(),
    input: { mint, amountRaw, participation },
    token: {
      mint,
      symbol: t.symbol,
      name: t.name,
      decimals: t.decimals,
      logo: t.logo,
      coingeckoId: t.coingeckoCoinId,
      priceUsd: t.priceUsd,
      priceSourceId: t.sourceId,
      marketCapUsd: t.marketCapUsd,
      reserveUsd: t.totalReserveUsd,
      volume24hUsd: t.volume24hUsd,
      freezeAuthority: info?.freezeAuthority ?? null,
      mintAuthority: info?.mintAuthority ?? null,
      infoSourceId: info?.sourceId ?? null,
    },
    position: { amount, amountRaw, screenUsd },
    solPriceUsd,
    volume: {
      days,
      typicalDayUsd,
      quietDayUsd,
      pools: chosen.map((p) => ({ address: p.address, name: p.name, dex: p.dex, volume24hUsd: p.volume24hUsd })),
      coverage,
      sourceId: volumeSourceId,
      poolsSourceId: poolsRes?.sourceId ?? null,
    },
    globalVolume,
    history,
    trades: tradesOut,
    options,
    pick,
    verdict,
    sources: log.sources,
    warnings,
  };
}

async function quoteSlice(mint: string, amountRaw: string, n: number, log: SourceLog) {
  const raw = (BigInt(amountRaw) / BigInt(n)).toString();
  const r = raw === "0" ? null : await quoteToUsdc(mint, raw);
  const src = log.add("jupiter", n === 1 ? "Jupiter · quote for the whole position" : `Jupiter · quote for one step of ${n}`, JUPITER_QUOTE_ENDPOINT);
  if (!r || !r.ok) return { sliceRaw: raw, outUsd: null, minOutUsd: null, priceImpactPct: null, route: [] as string[], sourceId: src.id };
  return {
    sliceRaw: raw,
    outUsd: r.outUsdc,
    minOutUsd: Number(r.quote.otherAmountThreshold) / 1e6,
    priceImpactPct: Number(r.quote.priceImpactPct) * 100,
    route: r.route,
    sourceId: src.id,
  };
}

function clampParticipation(p: number | undefined): number {
  if (p === undefined || !Number.isFinite(p)) return DEFAULT_PARTICIPATION;
  return Math.min(0.5, Math.max(0.01, p));
}

function change(h: number[]): number | null {
  return h.length > 1 && h[0] > 0 ? h[h.length - 1] / h[0] - 1 : null;
}

function spark(points: Array<[number, number]>, max = 120): Array<[number, number]> {
  if (points.length <= max) return points;
  const step = points.length / max;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < max; i++) out.push(points[Math.floor(i * step)]);
  out.push(points[points.length - 1]);
  return out;
}


function rounded(xs: number[]): number[] {
  return xs.map((x) => Math.round(x * 1e6) / 1e6);
}
