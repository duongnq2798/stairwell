export type PlanParams =
  | { ok: true; value: { mint: string; usd?: number; amount?: string; amountRaw?: string; participation?: number } }
  | { ok: false; message: string };

/** URL → plan request. The amount stays a decimal string here (decimals are known only after the token lookup). */
export function parsePlanParams(q: URLSearchParams | Record<string, string | string[] | undefined>, mintOverride?: string): PlanParams {
  const get = (k: string) => {
    const v = q instanceof URLSearchParams ? q.get(k) : q[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const mint = mintOverride ?? get("mint");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return { ok: false, message: "That isn't a Solana token address." };
  const usdRaw = get("usd").replace(/[$,_\s]/g, "");
  const amount = get("amount").replace(/[,_\s]/g, "");
  const pRaw = get("p");
  const participation = pRaw ? Number(pRaw) / 100 : undefined;
  if (participation !== undefined && !(participation > 0 && participation <= 0.5)) return { ok: false, message: "Pace must be between 1% and 50%." };
  const raw = get("raw");
  if (raw) {
    if (!/^\d{1,30}$/.test(raw) || /^0+$/.test(raw)) return { ok: false, message: "Enter a token amount above zero." };
    return { ok: true, value: { mint, amountRaw: raw, participation } };
  }
  if (amount) {
    if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) return { ok: false, message: "Enter a token amount above zero." };
    return { ok: true, value: { mint, amount, participation } };
  }
  const usd = Number(usdRaw || "10000");
  if (!(usd >= 1 && usd <= 1e9)) return { ok: false, message: "Enter a dollar size between $1 and $1B." };
  return { ok: true, value: { mint, usd, participation } };
}

