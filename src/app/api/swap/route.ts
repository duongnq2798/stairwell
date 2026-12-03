import { z } from "zod";
import { buildSellToUsdc, SwapError } from "@/lib/swap";

export const maxDuration = 30;

const Body = z.object({
  owner: z.string().min(32).max(44),
  mint: z.string().min(32).max(44),
  amountRaw: z.string().regex(/^\d{1,30}$/),
});

/** Builds an unsigned Jupiter swap (token → USDC) for the user's own wallet to sign. Nothing is sent from here. */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid-input", message: "Bad request." }, { status: 400 });
  try {
    return Response.json(await buildSellToUsdc(parsed.data), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof SwapError) {
      const status = e.code === "invalid-input" ? 400 : e.code === "upstream" ? 502 : 422;
      return Response.json({ error: e.code, message: e.message }, { status });
    }
    return Response.json({ error: "internal", message: "Something went wrong building the swap." }, { status: 500 });
  }
}
