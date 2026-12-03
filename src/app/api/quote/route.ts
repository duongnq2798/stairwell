import type { NextRequest } from "next/server";
import { quoteToUsdc } from "@/lib/jupiter";
import { isValidSolanaAddress } from "@/lib/solana-rpc";

/** Preview quote (token → USDC) for an amount the user is considering. Read-only. */
export async function GET(req: NextRequest) {
  const mint = req.nextUrl.searchParams.get("mint") ?? "";
  const amountRaw = req.nextUrl.searchParams.get("amountRaw") ?? "";
  if (!isValidSolanaAddress(mint) || !/^\d{1,30}$/.test(amountRaw)) return Response.json({ error: "invalid-input" }, { status: 400 });
  const r = await quoteToUsdc(mint, amountRaw);
  if (!r.ok) return Response.json({ error: r.reason, message: r.message }, { status: r.reason === "no-route" ? 422 : 502 });
  return Response.json({
    outUsdc: r.outUsdc,
    minOutUsdc: Number(r.quote.otherAmountThreshold) / 1e6,
    priceImpactPct: Number(r.quote.priceImpactPct) * 100,
    route: r.route,
    quotedAt: new Date().toISOString(),
  });
}
