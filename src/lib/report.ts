import "server-only";
import { dataMode, onchain, providerFor, SourceLog, tokensMarket, USDC } from "./coingecko";
import { JUPITER_QUOTE_ENDPOINT, quoteToUsdc } from "./jupiter";
import { limiter } from "./http";
import { tokenPools } from "./market";
import { buildReport, candlePlan, type Candle, type Fill, type Report } from "./report-math";
import { isValidSolanaAddress, rpc } from "./solana-rpc";
import type { Source } from "./types";

const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const STABLES = new Set([USDC, USDT]);
/** Smallest sell the trade feed is asked for. The feed returns up to 300 trades from the last 24 h at or above it. */
export const FEED_MIN_USD = 200;

export class ReportError extends Error {
  constructor(
    public code: "invalid-input" | "unknown-token" | "no-fills",
    message: string,
  ) {
    super(message);
  }
}

export interface ReportData {
  generatedAt: string;
  kind: "feed" | "signatures";
  wallet: string | null;
  token: { mint: string; symbol: string; name: string; decimals: number; priceUsd: number | null; priceSourceId: string };
  pool: { address: string; name: string } | null;
  report: Report;
  /** The candles of the window (with a little margin) for the chart. */
  candles: Candle[];
  timeframe: string;
  candlesSourceId: string | null;
  fillsSourceId: string;
  nowQuote: { outUsd: number; sourceId: string } | null;
  feedMinUsd: number | null;
  skipped: string[];
  sources: Source[];
}

interface FeedTrade {
  attributes: {
    block_timestamp: string;
    tx_hash: string;
    tx_from_address: string;
    kind: string;
    from_token_address: string;
    to_token_address: string;
    from_token_amount: string;
    to_token_amount: string;
    volume_in_usd: string;
  };
}

async function feed(pool: string, mint: string, minUsd: number): Promise<FeedTrade["attributes"][]> {
  const res = await onchain<{ data?: FeedTrade[] }>(`/networks/solana/pools/${pool}/trades?token=${mint}&trade_volume_in_usd_greater_than=${Math.floor(minUsd)}`, 2 * 60_000);
  return (res.data ?? []).map((t) => t.attributes);
}

export interface Seller {
  wallet: string;
  sells: number;
  soldUsd: number;
  boughtUsd: number;
  first: string;
  last: string;
}

/**
 * Wallets that sold a token in pieces in the last 24 h, from CoinGecko's trade feed for its top pools:
 * at least three sells, and sold at least twice what they bought (so market makers drop out).
 */
export async function sellersToday(mint: string, max = 6): Promise<{ sellers: Seller[]; pools: number; sourceEndpoint: string }> {
  const log = new SourceLog();
  const { pools } = await tokenPools(mint, log);
  const top = pools.slice(0, 3);
  const all = (await Promise.all(top.map((p) => feed(p.address, mint, FEED_MIN_USD).catch(() => [])))).flat();
  const by = new Map<string, Seller>();
  for (const t of all) {
    const s = by.get(t.tx_from_address) ?? { wallet: t.tx_from_address, sells: 0, soldUsd: 0, boughtUsd: 0, first: t.block_timestamp, last: t.block_timestamp };
    const usd = Number(t.volume_in_usd) || 0;
    if (t.kind === "sell" && t.from_token_address === mint) {
      s.sells++;
      s.soldUsd += usd;
    } else s.boughtUsd += usd;
    if (t.block_timestamp < s.first) s.first = t.block_timestamp;
    if (t.block_timestamp > s.last) s.last = t.block_timestamp;
    by.set(s.wallet, s);
  }
  const sellers = [...by.values()].filter((s) => s.sells >= 3 && s.soldUsd >= 2 * s.boughtUsd).sort((a, b) => b.soldUsd - a.soldUsd).slice(0, max);
  return { sellers, pools: top.length, sourceEndpoint: "/onchain/networks/solana/pools/{pool}/trades" };
}

/** A wallet's sells of `mint` that the trade feed lists for the token's top pools. */
async function fillsFromFeed(mint: string, wallet: string, log: SourceLog): Promise<{ fills: Fill[]; pool: { address: string; name: string } | null; sourceId: string }> {
  const { pools } = await tokenPools(mint, log);
  const top = pools.slice(0, 3);
  const lists = await Promise.all(top.map((p) => feed(p.address, mint, FEED_MIN_USD).catch(() => [])));
  const src = log.add(providerFor(dataMode()), `${dataMode() === "dev-keyless" ? "GeckoTerminal" : "CoinGecko"} · trade feed, top ${top.length} pools (sells ≥ $${FEED_MIN_USD})`, "/onchain/networks/solana/pools/{pool}/trades?trade_volume_in_usd_greater_than={x}");
  const seen = new Set<string>();
  const fills: Fill[] = [];
  const perPool = new Map<string, number>();
  lists.forEach((list, i) => {
    for (const t of list) {
      if (t.tx_from_address !== wallet || t.kind !== "sell" || t.from_token_address !== mint) continue;
      const key = `${t.tx_hash}:${t.from_token_amount}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const sold = Number(t.from_token_amount);
      const receivedUsd = Number(t.volume_in_usd);
      if (!(sold > 0) || !(receivedUsd > 0)) continue;
      fills.push({ sig: t.tx_hash, at: Date.parse(t.block_timestamp), sold, receivedUsd });
      perPool.set(top[i].address, (perPool.get(top[i].address) ?? 0) + receivedUsd);
    }
  });
  const best = [...perPool.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const pool = top.find((p) => p.address === best) ?? top[0] ?? null;
  return { fills, pool: pool ? { address: pool.address, name: pool.name } : null, sourceId: src.id };
}

interface TokenBalance {
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

interface ParsedTx {
  blockTime: number | null;
  meta: {
    err: unknown;
    fee: number;
    preTokenBalances?: TokenBalance[];
    postTokenBalances?: TokenBalance[];
  } | null;
  transaction: { message: { accountKeys: Array<{ pubkey: string; signer: boolean }> } };
}

/** Token balance changes for `owner` in one transaction, in token units, by mint. */
export function ownerDeltas(tx: ParsedTx, owner: string): Map<string, number> {
  const out = new Map<string, number>();
  const add = (list: TokenBalance[] | undefined, sign: number) => {
    for (const b of list ?? []) {
      if (b.owner !== owner) continue;
      const v = Number(b.uiTokenAmount.amount) / 10 ** b.uiTokenAmount.decimals;
      out.set(b.mint, (out.get(b.mint) ?? 0) + sign * v);
    }
  };
  add(tx.meta?.preTokenBalances, -1);
  add(tx.meta?.postTokenBalances, 1);
  return out;
}

const rpcLimit = limiter(3);

/** Fills read from the chain: each signature must sell `mint` (or the token it sold most of) for USDC or USDT. */
async function fillsFromSignatures(sigs: string[], walletIn: string | null, mintIn: string | null, log: SourceLog, vault: string | null = null) {
  const src = log.add("solana-rpc", "Solana RPC · your transactions (token balance changes)", "getTransaction(signature, jsonParsed)");
  const skipped: string[] = [];
  const parsed = await Promise.all(
    sigs.map((sig) =>
      rpcLimit(() => rpc<ParsedTx | null>("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]))
        .then((tx) => ({ sig, tx }))
        .catch(() => ({ sig, tx: null })),
    ),
  );
  let wallet = walletIn;
  let mint = mintIn;
  const fills: Fill[] = [];
  for (const { sig, tx } of parsed) {
    if (!tx || !tx.meta || tx.meta.err || !tx.blockTime) {
      skipped.push(`${sig.slice(0, 8)}… not found or failed`);
      continue;
    }
    const owner = wallet ?? tx.transaction.message.accountKeys.find((k) => k.signer)?.pubkey ?? null;
    if (!owner) continue;
    wallet = owner;
    const d = ownerDeltas(tx, owner);
    // An auto-run round sells from the seller's Jupiter vault and pays the USDC to the wallet: count both as the seller.
    if (vault && vault !== owner) for (const [m, v] of ownerDeltas(tx, vault)) d.set(m, (d.get(m) ?? 0) + v);
    const sold = mint ?? [...d.entries()].filter(([m, v]) => v < 0 && !STABLES.has(m)).sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
    if (!sold) {
      skipped.push(`${sig.slice(0, 8)}… sold nothing we can read`);
      continue;
    }
    mint = sold;
    const soldAmt = -(d.get(sold) ?? 0);
    const got = [...STABLES].reduce((a, m) => a + Math.max(0, d.get(m) ?? 0), 0);
    if (!(soldAmt > 0) || !(got > 0)) {
      skipped.push(`${sig.slice(0, 8)}… isn't a sale of this token for USDC or USDT`);
      continue;
    }
    fills.push({ sig, at: tx.blockTime * 1000, sold: soldAmt, receivedUsd: got });
  }
  return { fills, wallet, mint, skipped, sourceId: src.id };
}

async function candlesFor(pool: string, mint: string, firstMs: number, lastMs: number) {
  const c = candlePlan(firstMs - 30 * 60_000, lastMs);
  const res = await onchain<{ data?: { attributes?: { ohlcv_list?: Candle[] } } }>(
    `/networks/solana/pools/${pool}/ohlcv/${c.timeframe}?aggregate=${c.aggregate}&limit=${c.limit}&before_timestamp=${c.beforeSec}&currency=usd&token=${mint}`,
    10 * 60_000,
  );
  const list = [...(res.data?.attributes?.ohlcv_list ?? [])].sort((a, b) => a[0] - b[0]);
  return { candles: list, timeframe: c.timeframe === "minute" ? "5-minute" : "hourly" };
}

export async function buildReportData(q: { mint?: string | null; wallet?: string | null; tx?: string[]; vault?: string | null }): Promise<ReportData> {
  const log = new SourceLog();
  const wallet = q.wallet && isValidSolanaAddress(q.wallet) ? q.wallet : null;
  if (q.wallet && !wallet) throw new ReportError("invalid-input", "That isn't a Solana wallet address.");
  const vault = q.vault && isValidSolanaAddress(q.vault) ? q.vault : null;
  const sigs = (q.tx ?? []).filter((s) => /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(s)).slice(0, 64);
  let mint = q.mint && isValidSolanaAddress(q.mint) ? q.mint : null;
  if (!sigs.length && !(mint && wallet)) throw new ReportError("invalid-input", "Give a token and a wallet, or the signatures of the sales.");

  let fills: Fill[];
  let pool: { address: string; name: string } | null = null;
  let fillsSourceId: string;
  let skipped: string[] = [];
  let who = wallet;
  if (sigs.length) {
    const r = await fillsFromSignatures(sigs, wallet, mint, log, vault);
    fills = r.fills;
    who = r.wallet;
    mint = r.mint;
    skipped = r.skipped;
    fillsSourceId = r.sourceId;
  } else {
    const r = await fillsFromFeed(mint as string, wallet as string, log);
    fills = r.fills;
    pool = r.pool;
    fillsSourceId = r.sourceId;
  }
  if (!mint || !fills.length) throw new ReportError("no-fills", sigs.length ? "None of those transactions is a sale we can read." : "The trade feed lists no sells of this token by this wallet in the last 24 h.");

  const { market } = await tokensMarket([mint], log);
  const t = market.get(mint);
  if (!t) throw new ReportError("unknown-token", "CoinGecko has no Solana token at this address.");
  if (!pool) {
    const { pools } = await tokenPools(mint, log).catch(() => ({ pools: [] as Array<{ address: string; name: string }> }));
    pool = pools[0] ? { address: pools[0].address, name: pools[0].name } : t.topPool ? { address: t.topPool.address, name: t.topPool.name } : null;
  }
  const firstMs = Math.min(...fills.map((f) => f.at));
  const lastMs = Math.max(...fills.map((f) => f.at));
  let candles: Candle[] = [];
  let timeframe = "";
  let candlesSourceId: string | null = null;
  if (pool) {
    const c = await candlesFor(pool.address, mint, firstMs, lastMs).catch(() => null);
    if (c) {
      candles = c.candles;
      timeframe = c.timeframe;
      candlesSourceId = log.add(providerFor(dataMode()), `CoinGecko · ${c.timeframe} candles of the pool sold into`, `/onchain/networks/solana/pools/{pool}/ohlcv/${c.timeframe === "hourly" ? "hour" : "minute"}?before_timestamp={t}&token={address}`).id;
    }
  }
  const report = buildReport(fills, candles);
  if (!report) throw new ReportError("no-fills", "No sale with a size and a price to measure.");

  // Today's single-swap quote for the same amount: what one jump would pay now (not then).
  let nowQuote: ReportData["nowQuote"] = null;
  const raw = BigInt(Math.floor(report.totalSold * 10 ** Math.min(t.decimals, 12))) * BigInt(10) ** BigInt(Math.max(0, t.decimals - 12));
  if (raw > BigInt(0)) {
    const qr = await quoteToUsdc(mint, raw.toString()).catch(() => null);
    const src = log.add("jupiter", "Jupiter · quote to sell the same amount in one swap now", JUPITER_QUOTE_ENDPOINT);
    if (qr && qr.ok) nowQuote = { outUsd: qr.outUsdc, sourceId: src.id };
  }

  const margin = (lastMs - firstMs) * 0.08 + 30 * 60_000;
  return {
    generatedAt: new Date().toISOString(),
    kind: sigs.length ? "signatures" : "feed",
    wallet: who,
    token: { mint, symbol: t.symbol, name: t.name, decimals: t.decimals, priceUsd: t.priceUsd, priceSourceId: t.sourceId },
    pool,
    report,
    candles: candles.filter((c) => c[0] * 1000 >= firstMs - margin && c[0] * 1000 <= lastMs + margin),
    timeframe,
    candlesSourceId,
    fillsSourceId,
    nowQuote,
    feedMinUsd: sigs.length ? null : FEED_MIN_USD,
    skipped,
    sources: log.sources,
  };
}
