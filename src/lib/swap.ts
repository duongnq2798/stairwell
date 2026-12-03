import "server-only";
import { VersionedTransaction } from "@solana/web3.js";
import { USDC, WSOL } from "./coingecko";
import { getJson, HttpError } from "./http";
import type { JupQuote } from "./jupiter";
import { tokenDelta, type TokenBal } from "./receipt";
import { isValidSolanaAddress, rpc } from "./solana-rpc";

/**
 * "Step onto solid ground": sell part of a position into USDC.
 * The server only asks Jupiter to build the transaction for the user's own wallet; the user signs and
 * sends it from their wallet. Thin Ice never holds keys or funds.
 */

const JUP_BASE = process.env.JUPITER_API_BASE?.trim() || "https://lite-api.jup.ag/swap/v1";
export const SWAP_SLIPPAGE_BPS = 100;
/** Ceiling on the priority fee Jupiter may add: 0.0002 SOL. */
export const MAX_PRIORITY_LAMPORTS = 200_000;

export class SwapError extends Error {
  constructor(
    public code: "invalid-input" | "no-route" | "simulation-failed" | "unexpected-transaction" | "upstream",
    message: string,
  ) {
    super(message);
  }
}

export interface BuiltSwap {
  /** base64 VersionedTransaction, unsigned */
  transaction: string;
  lastValidBlockHeight: number;
  inAmountRaw: string;
  outUsdc: number;
  minOutUsdc: number;
  priceImpactPct: number;
  route: string[];
  slippageBps: number;
  priorityFeeLamports: number | null;
  builtAt: string;
}

export async function buildSellToUsdc(input: { owner: string; mint: string; amountRaw: string }): Promise<BuiltSwap> {
  const { owner, mint, amountRaw } = input;
  if (!isValidSolanaAddress(owner) || !isValidSolanaAddress(mint)) throw new SwapError("invalid-input", "Invalid address.");
  if (mint === USDC) throw new SwapError("invalid-input", "This is already USDC.");
  if (!/^\d{1,30}$/.test(amountRaw) || BigInt(amountRaw) <= BigInt(0)) throw new SwapError("invalid-input", "Invalid amount.");

  // Fresh quote: never reuse a cached one for a transaction.
  let quote: JupQuote;
  try {
    quote = await getJson<JupQuote>(
      `${JUP_BASE}/quote?inputMint=${mint}&outputMint=${USDC}&amount=${amountRaw}` +
        `&slippageBps=${SWAP_SLIPPAGE_BPS}&swapMode=ExactIn&restrictIntermediateTokens=true`,
      { timeoutMs: 10_000, retries: 1 },
    );
  } catch (e) {
    if (e instanceof HttpError && (e.status === 400 || e.status === 404)) throw new SwapError("no-route", "Jupiter found no route to USDC.");
    throw new SwapError("upstream", "Jupiter didn't answer. Try again in a moment.");
  }

  let built: {
    swapTransaction: string;
    lastValidBlockHeight: number;
    prioritizationFeeLamports?: number;
    simulationError?: { error?: string; errorCode?: string } | string | null;
  };
  try {
    built = await getJson(`${JUP_BASE}/swap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey: owner,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: MAX_PRIORITY_LAMPORTS, priorityLevel: "medium" } },
      }),
      timeoutMs: 15_000,
      retries: 0,
    });
  } catch {
    throw new SwapError("upstream", "Jupiter couldn't build the transaction. Try again in a moment.");
  }
  if (built.simulationError) {
    const msg = typeof built.simulationError === "string" ? built.simulationError : (built.simulationError.error ?? built.simulationError.errorCode);
    throw new SwapError("simulation-failed", `Jupiter's dry run failed: ${String(msg ?? "unknown error").slice(0, 160)}`);
  }

  // Check what we hand to the wallet: it must be paid for and signed by the owner only.
  const tx = VersionedTransaction.deserialize(Buffer.from(built.swapTransaction, "base64"));
  const payer = tx.message.staticAccountKeys[0]?.toBase58();
  if (payer !== owner || tx.message.header.numRequiredSignatures !== 1) {
    throw new SwapError("unexpected-transaction", "The transaction wasn't built for your wallet alone, so we stopped.");
  }

  return {
    transaction: built.swapTransaction,
    lastValidBlockHeight: built.lastValidBlockHeight,
    inAmountRaw: quote.inAmount,
    outUsdc: Number(quote.outAmount) / 1e6,
    minOutUsdc: Number(quote.otherAmountThreshold) / 1e6,
    priceImpactPct: Number(quote.priceImpactPct) * 100,
    route: [...new Set(quote.routePlan.map((r) => r.swapInfo.label ?? "Unknown venue"))],
    slippageBps: quote.slippageBps,
    priorityFeeLamports: built.prioritizationFeeLamports ?? null,
    builtAt: new Date().toISOString(),
  };
}

/* ---------------- Receipt ---------------- */

export type TxStatus =
  | { state: "pending" }
  | { state: "expired" }
  | { state: "failed"; error: string; slot: number | null; feeLamports: number | null }
  | {
      state: "confirmed";
      slot: number;
      blockTime: number | null;
      feeLamports: number;
      soldUi: number | null;
      receivedUsdc: number | null;
      commitment: string;
    };

export async function swapStatus(input: { signature: string; owner: string; mint: string; lastValidBlockHeight: number }): Promise<TxStatus> {
  const { signature, owner, mint, lastValidBlockHeight } = input;
  const st = await rpc<{ value: Array<{ slot: number; err: unknown; confirmationStatus: string | null } | null> }>("getSignatureStatuses", [
    [signature],
    { searchTransactionHistory: true },
  ]);
  const s = st.value[0];
  if (!s) {
    const height = await rpc<number>("getBlockHeight", [{ commitment: "confirmed" }]);
    return height > lastValidBlockHeight ? { state: "expired" } : { state: "pending" };
  }
  if (s.confirmationStatus !== "confirmed" && s.confirmationStatus !== "finalized") return { state: "pending" };

  const tx = await rpc<{
    slot: number;
    blockTime: number | null;
    meta: {
      err: unknown;
      fee: number;
      preBalances: number[];
      postBalances: number[];
      preTokenBalances: TokenBal[];
      postTokenBalances: TokenBal[];
    } | null;
  } | null>("getTransaction", [signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" }]);
  if (!tx?.meta) return { state: "pending" };
  if (s.err || tx.meta.err) {
    return { state: "failed", error: JSON.stringify(s.err ?? tx.meta.err).slice(0, 200), slot: tx.slot, feeLamports: tx.meta.fee };
  }

  // Native SOL is wrapped and unwrapped inside the swap, and lamport deltas include account rent, so for SOL
  // the exact-in quote amount is the sold amount (null here; the client shows the quoted input).
  const sold = mint === WSOL ? null : tokenDelta(tx.meta.preTokenBalances, tx.meta.postTokenBalances, owner, mint);
  return {
    state: "confirmed",
    slot: tx.slot,
    blockTime: tx.blockTime,
    feeLamports: tx.meta.fee,
    soldUi: sold === null ? null : Math.abs(sold),
    receivedUsdc: tokenDelta(tx.meta.preTokenBalances, tx.meta.postTokenBalances, owner, USDC),
    commitment: s.confirmationStatus,
  };
}
