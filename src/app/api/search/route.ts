import type { NextRequest } from "next/server";
import { searchTokens } from "@/lib/market";

/** Token search for the planner's input (CoinGecko onchain pool search, Solana only). */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 2 || q.length > 40) return Response.json({ hits: [] });
  try {
    return Response.json({ hits: await searchTokens(q) }, { headers: { "cache-control": "public, max-age=60" } });
  } catch {
    return Response.json({ hits: [], error: "upstream" }, { status: 502 });
  }
}
