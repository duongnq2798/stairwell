import { cached, getJson } from "./http";
import type { DataMode, Source } from "./types";

/**
 * CoinGecko API client (server-only: reads the key from process.env).
 *
 * Modes:
 *  - coingecko-pro:  COINGECKO_API_KEY + COINGECKO_API_TIER=pro (default when a key is set): pro-api.coingecko.com
 *  - coingecko-demo: COINGECKO_API_TIER=demo: api.coingecko.com with the demo header
 *  - dev-keyless:    no key. Onchain calls go to GeckoTerminal's keyless public API (same /onchain schema,
 *                    owned by CoinGecko). Development only: the UI says so on every screen.
 */

type Mode = DataMode;

export function dataMode(): Mode {
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) return "dev-keyless";
  return process.env.COINGECKO_API_TIER?.trim().toLowerCase() === "demo" ? "coingecko-demo" : "coingecko-pro";
}

function onchainBase(mode: Mode) {
  if (mode === "coingecko-pro") return "https://pro-api.coingecko.com/api/v3/onchain";
  if (mode === "coingecko-demo") return "https://api.coingecko.com/api/v3/onchain";
  return "https://api.geckoterminal.com/api/v2";
}

export function headers(mode: Mode): HeadersInit {
  const key = process.env.COINGECKO_API_KEY?.trim() ?? "";
  if (mode === "coingecko-pro") return { accept: "application/json", "x-cg-pro-api-key": key };
  if (mode === "coingecko-demo") return { accept: "application/json", "x-cg-demo-api-key": key };
  return { accept: "application/json" };
}

export class SourceLog {
  sources: Source[] = [];
  add(provider: Source["provider"], label: string, endpoint: string): Source {
    const s: Source = {
      id: `s${this.sources.length + 1}`,
      provider,
      label,
      endpoint,
      fetchedAt: new Date().toISOString(),
    };
    this.sources.push(s);
    return s;
  }
}

export function providerFor(mode: Mode): Source["provider"] {
  return mode === "dev-keyless" ? "geckoterminal" : "coingecko";
}

export async function onchain<T>(path: string, ttlMs: number): Promise<T> {
  const mode = dataMode();
  const url = `${onchainBase(mode)}${path}`;
  return cached(`${mode}:${path}`, ttlMs, () => getJson<T>(url, { headers: headers(mode) }));
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/* ---------------- Wallet balances (Analyst+) ---------------- */

export interface WalletBalance {
  mint: string;
  isNative: boolean;
  name: string;
  symbol: string;
  decimals: number;
  amountRaw: string;
  amount: number;
  priceUsd: number | null;
  valueUsd: number | null;
  priceChange24hPct: number | null;
  totalReserveUsd: number | null;
}

interface WalletBalancesResponse {
  data: {
    attributes: {
      balances: Array<{
        network: string;
        address: string;
        token_type: string;
        name: string;
        symbol: string;
        decimals: number;
        balance_raw: string;
        balance: string;
        price_usd: string | null;
        value_usd: string | null;
        h24_price_change_percentage: string | null;
        total_reserve_in_usd: string | null;
      }>;
    };
  };
}

export const NATIVE_SOL = "11111111111111111111111111111111";
export const WSOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export async function walletBalances(address: string, log: SourceLog): Promise<WalletBalance[]> {
  const path = `/wallets/${address}/balances?networks=solana&per_page=100&sort=value_usd_desc`;
  const res = await onchain<WalletBalancesResponse>(path, 60_000);
  log.add("coingecko", "CoinGecko · wallet balances", "/onchain/wallets/{address}/balances?networks=solana");
  const rows = res.data.attributes.balances
    .filter((b) => b.network === "solana")
    .map((b) => {
      const isNative = b.address === NATIVE_SOL || b.token_type === "native";
      return {
        mint: isNative ? WSOL : b.address,
        isNative,
        name: b.name,
        symbol: b.symbol,
        decimals: b.decimals,
        amountRaw: b.balance_raw,
        amount: num(b.balance) ?? 0,
        priceUsd: num(b.price_usd),
        valueUsd: num(b.value_usd),
        priceChange24hPct: num(b.h24_price_change_percentage),
        totalReserveUsd: num(b.total_reserve_in_usd),
      };
    });
  // Native SOL and wrapped SOL are the same asset (one Jupiter mint): merge them into one position.
  const byMint = new Map<string, WalletBalance>();
  for (const r of rows) {
    const prev = byMint.get(r.mint);
    if (!prev) {
      byMint.set(r.mint, r);
      continue;
    }
    byMint.set(r.mint, {
      ...prev,
      isNative: prev.isNative || r.isNative,
      amountRaw: (BigInt(prev.amountRaw) + BigInt(r.amountRaw)).toString(),
      amount: prev.amount + r.amount,
      valueUsd: prev.valueUsd !== null && r.valueUsd !== null ? prev.valueUsd + r.valueUsd : (prev.valueUsd ?? r.valueUsd),
    });
  }
  return [...byMint.values()];
}

/* ---------------- Token market data with top pools (all plans) ---------------- */

export interface TokenMarket {
  mint: string;
  name: string;
  symbol: string;
  decimals: number;
  logo: string | null;
  priceUsd: number | null;
  totalReserveUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  coingeckoCoinId: string | null;
  topPool: { address: string; name: string; dex: string; createdAt: string | null; reserveUsd: number | null } | null;
  sourceId: string;
}

interface JsonApiToken {
  id: string;
  attributes: {
    address: string;
    name: string;
    symbol: string;
    decimals: number;
    image_url: string | null;
    coingecko_coin_id: string | null;
    price_usd: string | null;
    fdv_usd: string | null;
    total_reserve_in_usd: string | null;
    market_cap_usd: string | null;
    volume_usd?: { h24?: string | null };
  };
  relationships?: { top_pools?: { data: Array<{ id: string }> } };
}
interface JsonApiPool {
  id: string;
  type: string;
  attributes: { address: string; name: string; pool_created_at: string | null; reserve_in_usd: string | null };
  relationships?: { dex?: { data?: { id: string } } };
}

/** Prices every chunk independently; a failed chunk is reported in `failed` instead of failing the rest. */
export async function tokensMarket(
  mints: string[],
  log: SourceLog,
): Promise<{ market: Map<string, TokenMarket>; failed: string[] }> {
  const out = new Map<string, TokenMarket>();
  const failed: string[] = [];
  const mode = dataMode();
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const path = `/networks/solana/tokens/multi/${chunk.join(",")}?include=top_pools`;
    let res: { data: JsonApiToken[]; included?: JsonApiPool[] };
    try {
      res = await onchain<{ data: JsonApiToken[]; included?: JsonApiPool[] }>(path, 45_000);
    } catch {
      failed.push(...chunk);
      continue;
    }
    const src = log.add(
      providerFor(mode),
      `${mode === "dev-keyless" ? "GeckoTerminal" : "CoinGecko"} · onchain token data`,
      "/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools",
    );
    const pools = new Map((res.included ?? []).filter((p) => p.type === "pool").map((p) => [p.id, p]));
    for (const t of res.data ?? []) {
      const a = t.attributes;
      const firstPoolId = t.relationships?.top_pools?.data?.[0]?.id;
      const p = firstPoolId ? pools.get(firstPoolId) : undefined;
      out.set(a.address, {
        mint: a.address,
        name: a.name,
        symbol: a.symbol,
        decimals: a.decimals,
        logo: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
        priceUsd: num(a.price_usd),
        totalReserveUsd: num(a.total_reserve_in_usd),
        marketCapUsd: num(a.market_cap_usd),
        fdvUsd: num(a.fdv_usd),
        volume24hUsd: num(a.volume_usd?.h24),
        coingeckoCoinId: a.coingecko_coin_id,
        topPool: p
          ? {
              address: p.attributes.address,
              name: p.attributes.name,
              dex: p.relationships?.dex?.data?.id ?? "unknown",
              createdAt: p.attributes.pool_created_at,
              reserveUsd: num(p.attributes.reserve_in_usd),
            }
          : null,
        sourceId: src.id,
      });
    }
  }
  return { market: out, failed };
}

/* ---------------- Token info: safety + holders (all plans) ---------------- */

export interface TokenInfo {
  mint: string;
  gtScore: number | null;
  mintAuthority: boolean | null;
  freezeAuthority: boolean | null;
  holdersCount: number | null;
  top10Pct: number | null;
  devHoldingPct: number | null;
  sourceId: string;
}

interface TokenInfoResponse {
  data: {
    attributes: {
      gt_score: number | null;
      mint_authority: string | null;
      freeze_authority: string | null;
      holders?: { count: number | null; distribution_percentage?: { top_10?: string | null } } | null;
      developer_holding_percentage?: string | null;
    };
  };
}

const yesNo = (v: string | null | undefined): boolean | null =>
  v === "yes" ? true : v === "no" ? false : v ? v !== "no" : null;

export async function tokenInfo(mint: string, log: SourceLog): Promise<TokenInfo> {
  const mode = dataMode();
  const res = await onchain<TokenInfoResponse>(`/networks/solana/tokens/${mint}/info`, 5 * 60_000);
  const a = res.data.attributes;
  const src = log.add(
    providerFor(mode),
    `${mode === "dev-keyless" ? "GeckoTerminal" : "CoinGecko"} · token info (safety, holders)`,
    "/onchain/networks/solana/tokens/{address}/info",
  );
  return {
    mint,
    gtScore: num(a.gt_score),
    mintAuthority: yesNo(a.mint_authority),
    freezeAuthority: yesNo(a.freeze_authority),
    holdersCount: num(a.holders?.count),
    top10Pct: num(a.holders?.distribution_percentage?.top_10),
    devHoldingPct: num(a.developer_holding_percentage),
    sourceId: src.id,
  };
}

