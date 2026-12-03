export type DataMode = "coingecko-pro" | "coingecko-demo" | "dev-keyless";
export type Provider = "coingecko" | "geckoterminal" | "jupiter" | "solana-rpc";

/** Where a number came from. Every figure in the UI links back to one of these. */
export interface Source {
  id: string;
  provider: Provider;
  /** Human label, e.g. "CoinGecko · onchain token data" */
  label: string;
  /** API path without host or key, e.g. /onchain/networks/solana/tokens/multi/{addresses} */
  endpoint: string;
  fetchedAt: string;
}

/** One candidate plan: the whole position sold in `slices` equal slices. */
export interface PlanOption {
  slices: number;
  /** Raw token amount of one slice (the last slice takes the rounding remainder). */
  sliceRaw: string;
  sliceUsd: number;
  /** Jupiter: USDC out for one slice, null when no route. */
  sliceOutUsd: number | null;
  /** Jupiter's minimum out for one slice at the quoted slippage. */
  sliceMinOutUsd: number | null;
  slicePriceImpactPct: number | null;
  route: string[];
  quoteSourceId: string;
  /** slices × slice out, scaled for the remainder, minus network fees. */
  proceedsUsd: number | null;
  /** Screen value − proceeds. */
  costUsd: number | null;
  costPct: number | null;
  feesUsd: number;
  /** Hours between slices and in total. 0 for a single sale. */
  gapHours: number;
  durationHours: number;
  /** One slice as a share of the volume that trades in one gap, at a typical day's pace. */
  participation: number | null;
  /** Standard deviation of the average sale price, in log terms (no-trend estimate). */
  riskSd: number | null;
  /** Replay over history: average-price factor percentiles, null when history is too short. */
  replay: ReplayStats | null;
  /** Plan factor at which it pays the same as selling at once (once ÷ plan). */
  breakEven: number | null;
  /** No-trend estimate of the chance the plan pays less than selling at once. */
  chanceWorseThanOnce: number | null;
  /** Sells in the top pool over the trades window that were at least one slice large. */
  sellsAtLeastSlice: number | null;
}

export interface ReplayStats {
  starts: number;
  worst: number;
  p5: number;
  median: number;
  p95: number;
  best: number;
  /** Share of starts whose factor fell below the break-even factor (the plan would have paid less than selling at once). */
  belowBreakEven: number | null;
}

export interface VolumeDay {
  /** Unix seconds, start of the UTC day. */
  t: number;
  usd: number;
}

export interface PlanInput {
  mint: string;
  amountRaw: string;
  participation: number;
}

export interface Plan {
  generatedAt: string;
  dataMode: DataMode;
  input: PlanInput;
  token: {
    mint: string;
    symbol: string;
    name: string;
    decimals: number;
    logo: string | null;
    coingeckoId: string | null;
    priceUsd: number;
    priceSourceId: string;
    marketCapUsd: number | null;
    reserveUsd: number | null;
    volume24hUsd: number | null;
    freezeAuthority: boolean | null;
    mintAuthority: boolean | null;
    infoSourceId: string | null;
  };
  position: { amount: number; amountRaw: string; screenUsd: number };
  solPriceUsd: number | null;
  volume: {
    days: VolumeDay[];
    /** Median of the full UTC days in `days`. */
    typicalDayUsd: number | null;
    quietDayUsd: number | null;
    pools: Array<{ address: string; name: string; dex: string; volume24hUsd: number | null }>;
    /** Share of the token's 24 h volume that the pools we read carry. */
    coverage: number | null;
    sourceId: string | null;
    poolsSourceId: string | null;
  };
  globalVolume: { typicalDayUsd: number | null; sourceId: string } | null;
  history: {
    kind: "coin-market-chart" | "pool-ohlcv" | "none";
    hours: number;
    sigmaHourly: number | null;
    changePct: number | null;
    sourceId: string | null;
    /** Downsampled closes for the sparkline: [unix ms, price]. */
    spark: Array<[number, number]>;
    /** Hourly log returns of the same series (rounded), for the risk lab's simulation. */
    returns: number[];
  };
  trades: { windowFrom: string | null; capped: boolean; thresholdUsd: number; sourceId: string | null; largestSellUsd: number | null } | null;
  options: PlanOption[];
  pick: number | null;
  verdict: { kind: "jump" | "close" | "stairs" | "no-jump" | "no-route"; title: string; detail: string };
  sources: Source[];
  warnings: string[];
}
