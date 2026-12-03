import "server-only";
import { cached, getJson, HttpError, limiter } from "./http";
import { USDC } from "./coingecko";

/**
 * With a Jupiter API key (server-only env), quotes and swaps use api.jup.ag with the key; without one, the keyless
 * lite-api endpoint. The key is sent only from this server and never reaches the browser.
 */
const JUP_KEY = process.env.JUPITER_API_KEY?.trim() || null;
export const JUP_BASE = process.env.JUPITER_API_BASE?.trim() || (JUP_KEY ? "https://api.jup.ag/swap/v1" : "https://lite-api.jup.ag/swap/v1");
export const JUP_HEADERS: Record<string, string> = JUP_KEY ? { "x-api-key": JUP_KEY } : {};
const limit = limiter(4);

export interface JupQuote {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: Array<{ swapInfo: { label?: string; ammKey: string; inputMint: string; outputMint: string }; percent: number }>;
  contextSlot?: number;
  timeTaken?: number;
}

export type QuoteResult =
  | { ok: true; quote: JupQuote; outUsdc: number; route: string[] }
  | { ok: false; reason: "no-route" | "error"; message: string };

/** Quote selling `amountRaw` of `mint` into USDC. Cached 30 s. */
export async function quoteToUsdc(mint: string, amountRaw: string, slippageBps = 100): Promise<QuoteResult> {
  if (!/^\d+$/.test(amountRaw) || amountRaw === "0") {
    return { ok: false, reason: "error", message: "Amount is zero" };
  }
  const url =
    `${JUP_BASE}/quote?inputMint=${mint}&outputMint=${USDC}` +
    `&amount=${amountRaw}&slippageBps=${slippageBps}&swapMode=ExactIn`;
  try {
    const quote = await cached(`jup:${mint}:${amountRaw}:${slippageBps}`, 30_000, () =>
      limit(() => getJson<JupQuote>(url, { timeoutMs: 10_000, retries: 1, headers: JUP_HEADERS })),
    );
    const route = [...new Set(quote.routePlan.map((r) => r.swapInfo.label ?? "Unknown venue"))];
    return { ok: true, quote, outUsdc: Number(quote.outAmount) / 1e6, route };
  } catch (e) {
    if (e instanceof HttpError && (e.status === 400 || e.status === 404)) {
      const body = e.body.toLowerCase();
      if (body.includes("route") || body.includes("not tradable") || body.includes("no_routes") || body.includes("could not find")) {
        return { ok: false, reason: "no-route", message: "No route to USDC" };
      }
      return { ok: false, reason: "no-route", message: e.body.slice(0, 160) };
    }
    return { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

export const JUPITER_QUOTE_ENDPOINT = `${JUP_BASE.replace(/^https?:\/\//, "")}/quote`;
