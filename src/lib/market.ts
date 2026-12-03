import "server-only";
import { cached, getJson } from "./http";
import { dataMode, headers, onchain, providerFor, type SourceLog } from "./coingecko";

/** CoinGecko calls the planner adds on top of Thin Ice's client: pools, candles, trades, coin history. */

type Candle = [number, number, number, number, number, number];

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

const brand = () => (dataMode() === "dev-keyless" ? "GeckoTerminal" : "CoinGecko");

export interface PoolSummary {
  address: string;
  name: string;
  dex: string;
  volume24hUsd: number | null;
  reserveUsd: number | null;
}

/** The token's pools on Solana, by 24 h volume. */
export async function tokenPools(mint: string, log: SourceLog): Promise<{ pools: PoolSummary[]; sourceId: string }> {
  const res = await onchain<{
    data: Array<{
      attributes: { address: string; name: string; reserve_in_usd: string | null; volume_usd?: { h24?: string | null } };
      relationships?: { dex?: { data?: { id: string } } };
    }>;
  }>(`/networks/solana/tokens/${mint}/pools?page=1&sort=h24_volume_usd_desc`, 5 * 60_000);
  const src = log.add(providerFor(dataMode()), `${brand()} · the token's pools by 24 h volume`, "/onchain/networks/solana/tokens/{address}/pools?sort=h24_volume_usd_desc");
  return {
    pools: (res.data ?? []).map((p) => ({
      address: p.attributes.address,
      name: p.attributes.name,
      dex: p.relationships?.dex?.data?.id ?? "unknown",
      volume24hUsd: num(p.attributes.volume_usd?.h24),
      reserveUsd: num(p.attributes.reserve_in_usd),
    })),
    sourceId: src.id,
  };
}

/** Daily candles for one pool, priced in the token (the `token` side), USD volume. */
export async function poolDaily(pool: string, mint: string): Promise<Candle[]> {
  const res = await onchain<{ data: { attributes: { ohlcv_list: Candle[] } } }>(
    `/networks/solana/pools/${pool}/ohlcv/day?aggregate=1&limit=31&currency=usd&token=${mint}`,
    30 * 60_000,
  );
  return res.data?.attributes?.ohlcv_list ?? [];
}

/** Hourly candles for one pool (up to 1,000 h), for tokens CoinGecko doesn't list as a coin. */
export async function poolHourly(pool: string, mint: string): Promise<Candle[]> {
  const res = await onchain<{ data: { attributes: { ohlcv_list: Candle[] } } }>(
    `/networks/solana/pools/${pool}/ohlcv/hour?aggregate=1&limit=1000&currency=usd&token=${mint}`,
    15 * 60_000,
  );
  return res.data?.attributes?.ohlcv_list ?? [];
}

export interface Trade {
  kind: "buy" | "sell";
  usd: number;
  at: string;
}

/** Most recent trades in a pool (the API returns up to 300 from the last 24 h) at or above a USD size. */
export async function poolTrades(pool: string, mint: string, minUsd: number): Promise<Trade[]> {
  const min = Math.max(0, Math.floor(minUsd));
  const res = await onchain<{ data: Array<{ attributes: { kind: string; volume_in_usd: string; block_timestamp: string } }> }>(
    `/networks/solana/pools/${pool}/trades?token=${mint}&trade_volume_in_usd_greater_than=${min}`,
    2 * 60_000,
  );
  return (res.data ?? [])
    .map((t) => ({ kind: t.attributes.kind === "sell" ? "sell" : "buy", usd: num(t.attributes.volume_in_usd) ?? 0, at: t.attributes.block_timestamp }) as Trade)
    .filter((t) => t.usd > 0);
}

function restBase() {
  return dataMode() === "coingecko-pro" ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
}

/** 90 days of hourly prices and daily-ish total volumes for a listed coin (all venues, CEX included). */
export async function coinMarketChart90(coinId: string): Promise<{ prices: Array<[number, number]>; volumes: Array<[number, number]> }> {
  const mode = dataMode();
  if (mode === "dev-keyless") throw new Error("Market chart needs a CoinGecko key");
  const path = `/coins/${encodeURIComponent(coinId)}/market_chart?vs_currency=usd&days=90`;
  const res = await cached(`${mode}:${path}`, 15 * 60_000, () =>
    getJson<{ prices: Array<[number, number]>; total_volumes: Array<[number, number]> }>(`${restBase()}${path}`, { headers: headers(mode) }),
  );
  return { prices: [...(res.prices ?? [])].sort((a, b) => a[0] - b[0]), volumes: [...(res.total_volumes ?? [])].sort((a, b) => a[0] - b[0]) };
}

export interface SearchHit {
  mint: string;
  symbol: string;
  name: string;
  reserveUsd: number;
  volume24hUsd: number;
  /** CoinGecko lists this token as a coin. Impostors that copy a symbol usually aren't. */
  listed: boolean;
}

/**
 * Solana tokens whose pools match a query (CoinGecko onchain pool search), deduped by base token.
 * CoinGecko-listed tokens first, then by 24 h volume: reported reserves are easy to fake, so they don't rank.
 */
export async function searchTokens(query: string): Promise<SearchHit[]> {
  const q = query.trim().slice(0, 40);
  if (!q) return [];
  const res = await onchain<{
    data: Array<{
      attributes: { reserve_in_usd: string | null; volume_usd?: { h24?: string | null } };
      relationships?: { base_token?: { data?: { id: string } } };
    }>;
    included?: Array<{ id: string; type: string; attributes: { address: string; symbol: string; name: string; coingecko_coin_id?: string | null } }>;
  }>(`/search/pools?query=${encodeURIComponent(q)}&network=solana&include=base_token&page=1`, 5 * 60_000);
  const tokens = new Map((res.included ?? []).filter((t) => t.type === "token").map((t) => [t.id, t.attributes]));
  const best = new Map<string, SearchHit>();
  for (const p of res.data ?? []) {
    const t = tokens.get(p.relationships?.base_token?.data?.id ?? "");
    if (!t) continue;
    const reserve = num(p.attributes.reserve_in_usd) ?? 0;
    const vol = num(p.attributes.volume_usd?.h24) ?? 0;
    const prev = best.get(t.address);
    best.set(t.address, {
      mint: t.address,
      symbol: t.symbol,
      name: t.name,
      reserveUsd: Math.max(prev?.reserveUsd ?? 0, reserve),
      volume24hUsd: (prev?.volume24hUsd ?? 0) + vol,
      listed: !!t.coingecko_coin_id,
    });
  }
  return [...best.values()].sort((a, b) => Number(b.listed) - Number(a.listed) || b.volume24hUsd - a.volume24hUsd).slice(0, 8);
}
