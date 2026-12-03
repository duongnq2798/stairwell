import type { NextRequest } from "next/server";
import { SourceLog, USDC, walletBalances } from "@/lib/coingecko";
import { isValidSolanaAddress } from "@/lib/solana-rpc";

const SOL_FEE_RESERVE = BigInt(20_000_000);

/** A connected wallet's Solana positions worth planning an exit for (CoinGecko wallet balances). Read-only. */
export async function GET(req: NextRequest) {
  const owner = req.nextUrl.searchParams.get("owner") ?? "";
  if (!isValidSolanaAddress(owner)) return Response.json({ error: "invalid-input" }, { status: 400 });
  try {
    const rows = await walletBalances(owner, new SourceLog());
    const positions = rows
      .filter((r) => r.mint !== USDC && (r.valueUsd ?? 0) >= 20)
      .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0))
      .slice(0, 12)
      .map((r) => ({
        mint: r.mint,
        symbol: r.symbol,
        decimals: r.decimals,
        // Native SOL keeps 0.02 SOL back to pay the fees of every step.
        amountRaw: r.isNative ? (BigInt(r.amountRaw) > SOL_FEE_RESERVE ? (BigInt(r.amountRaw) - SOL_FEE_RESERVE).toString() : "0") : r.amountRaw,
        valueUsd: r.valueUsd,
        isNative: r.isNative,
      }));
    return Response.json({ positions }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "upstream", message: "CoinGecko didn't answer for this wallet. Try again." }, { status: 502 });
  }
}
