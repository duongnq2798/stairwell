import type { NextRequest } from "next/server";
import { isValidSolanaAddress } from "@/lib/solana-rpc";
import { swapStatus } from "@/lib/swap";

/** Status and receipt of a swap the user sent from their wallet. Read-only. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const signature = q.get("sig") ?? "";
  const owner = q.get("owner") ?? "";
  const mint = q.get("mint") ?? "";
  const lvbh = Number(q.get("lvbh"));
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature) || !isValidSolanaAddress(owner) || !isValidSolanaAddress(mint) || !Number.isFinite(lvbh)) {
    return Response.json({ error: "invalid-input" }, { status: 400 });
  }
  try {
    return Response.json(await swapStatus({ signature, owner, mint, lastValidBlockHeight: lvbh }), { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "upstream", message: "Couldn't reach the Solana RPC. Retrying." }, { status: 502 });
  }
}
