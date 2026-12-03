import { z } from "zod";
import {
  challenge,
  confirmCancel,
  createDca,
  DCA_MAX_INTERVAL_S,
  DCA_MIN_INTERVAL_S,
  DCA_MIN_ROUNDS,
  orderById,
  ordersFor,
  prepareDeposit,
  startCancel,
  TriggerError,
  verify,
} from "@/lib/jup-trigger";
import { isValidSolanaAddress } from "@/lib/solana-rpc";

export const maxDuration = 60;

/** Stairwell sells into USDC only. */
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const addr = z.string().min(32).max(44).refine(isValidSolanaAddress, "Invalid address.");
const token = z.string().min(20).max(4000);
const raw = z.string().regex(/^\d{1,30}$/).refine((s) => BigInt(s) > BigInt(0), "Invalid amount.");
const b64 = z.string().min(40).max(8000).regex(/^[A-Za-z0-9+/=]+$/);
const id = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("challenge"), wallet: addr }),
  z.object({ action: z.literal("verify"), wallet: addr, signature: z.string().min(40).max(120).regex(/^[1-9A-HJ-NP-Za-km-z]+$/) }),
  z.object({ action: z.literal("prepare"), token, wallet: addr, mint: addr, amountRaw: raw }),
  z.object({
    action: z.literal("create"),
    token,
    wallet: addr,
    mint: addr,
    amountRaw: raw,
    orderCount: z.number().int().min(DCA_MIN_ROUNDS).max(1000),
    intervalSeconds: z.number().int().min(DCA_MIN_INTERVAL_S).max(DCA_MAX_INTERVAL_S),
    depositRequestId: id,
    depositSignedTx: b64,
  }),
  z.object({ action: z.literal("orders"), token, mint: addr }),
  z.object({ action: z.literal("order"), token, id }),
  z.object({ action: z.literal("cancel"), token, wallet: addr, id }),
  z.object({ action: z.literal("confirm-cancel"), token, wallet: addr, id, signedTransaction: b64, cancelRequestId: id }),
]);

/**
 * Pass-through to Jupiter's Trigger API for the auto-run. Every transaction it returns has been checked
 * (see lib/trigger-check); every signature comes from the seller's wallet. Nothing is stored here.
 */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid-input", message: "Bad request." }, { status: 400 });
  const b = parsed.data;
  try {
    const out = await (async () => {
      switch (b.action) {
        case "challenge":
          return { challenge: await challenge(b.wallet) };
        case "verify":
          return await verify(b.wallet, b.signature);
        case "prepare":
          if (b.mint === USDC) throw new TriggerError(400, "This is already USDC.", "rejected");
          return await prepareDeposit({ token: b.token, wallet: b.wallet, mint: b.mint, outputMint: USDC, amountRaw: b.amountRaw });
        case "create":
          return await createDca({ ...b, outputMint: USDC });
        case "orders":
          return { orders: await ordersFor(b.token, b.mint) };
        case "order":
          return { order: await orderById(b.token, b.id) };
        case "cancel":
          return await startCancel(b);
        case "confirm-cancel":
          return await confirmCancel(b);
      }
    })();
    return Response.json(out, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof TriggerError) return Response.json({ error: e.code, message: e.message }, { status: e.status >= 400 && e.status < 600 ? e.status : 502 });
    return Response.json({ error: "internal", message: "Something went wrong talking to Jupiter." }, { status: 500 });
  }
}
