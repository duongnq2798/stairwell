import "server-only";
import { ataOf, checkCancel, checkDeposit, TOKEN, TOKEN_2022 } from "./trigger-check";

/**
 * Auto-run through Jupiter's Trigger API v2 (DCA orders). Stairwell is a pass-through: the seller's wallet signs
 * the login challenge, the deposit and any cancel; Jupiter's keeper sells one step per interval from the seller's
 * vault (custodial, managed by Privy) and sends the USDC to the seller's wallet.
 * The API key, when set, stays on the server. The seller's session token travels with each request and is never stored.
 */

export const TRIGGER_BASE = "https://api.jup.ag/trigger/v2";
export const TRIGGER_HOST = "api.jup.ag/trigger/v2";
/** Jupiter's rules for a DCA order (docs: developers.jup.ag/docs/trigger/dca). */
export const DCA_MIN_ROUND_USD = 10;
export const DCA_MIN_ROUNDS = 2;
export const DCA_MIN_INTERVAL_S = 60;
export const DCA_MAX_INTERVAL_S = 31_536_000;
export const DCA_MAX_ACTIVE = 10;

export class TriggerError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: "upstream" | "rejected" | "unauthorized" | "unsafe" = "upstream",
  ) {
    super(message);
  }
}

function headers(token?: string): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json" };
  const key = process.env.JUPITER_API_KEY?.trim();
  if (key) h["x-api-key"] = key;
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}

/** One call to the Trigger API. Retries a rate limit once; never retries anything that could move funds twice. */
async function call<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown; token?: string; retryable?: boolean } = {}): Promise<T> {
  const { method = "GET", body, token, retryable = method === "GET" } = init;
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    let res: Response;
    try {
      res = await fetch(`${TRIGGER_BASE}${path}`, {
        method,
        headers: headers(token),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        cache: "no-store",
      });
    } catch {
      throw new TriggerError(502, "Jupiter didn't answer. Try again in a moment.");
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 429 && attempt < 2 && (retryable || path.startsWith("/auth/"))) {
      await new Promise((r) => setTimeout(r, 2_100 * (attempt + 1)));
      continue;
    }
    const text = await res.text().catch(() => "");
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.ok) return json as T;
    const msg = messageOf(json) ?? `Jupiter answered ${res.status}.`;
    if (res.status === 401) throw new TriggerError(401, "Your Jupiter session ran out. Sign in again.", "unauthorized");
    if (res.status === 429) throw new TriggerError(429, "Jupiter is rate-limiting us. Wait a few seconds and try again.");
    throw new TriggerError(res.status, msg, res.status < 500 ? "rejected" : "upstream");
  }
}

function messageOf(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  const m = o.error ?? o.message ?? o.msg;
  if (typeof m === "string") return m.slice(0, 240);
  if (m && typeof m === "object" && typeof (m as Record<string, unknown>).message === "string") return String((m as Record<string, unknown>).message).slice(0, 240);
  return null;
}

/* ---------------- Session ---------------- */

export async function challenge(wallet: string): Promise<string> {
  const r = await call<{ challenge?: string }>("/auth/challenge", { method: "POST", body: { walletPubkey: wallet, type: "message" } });
  if (!r?.challenge) throw new TriggerError(502, "Jupiter sent no login message.");
  return r.challenge;
}

export async function verify(wallet: string, signature: string): Promise<{ accessToken: string; expiresAt: string }> {
  const r = await call<{ accessToken?: string; expiresAt?: string }>("/auth/verify", {
    method: "POST",
    body: { type: "message", walletPubkey: wallet, signature, authMode: "access_refresh" },
  });
  if (!r?.accessToken) throw new TriggerError(502, "Jupiter didn't return a session.");
  // The refresh token is dropped on purpose: a session lasts 15 minutes and signing in again is one click.
  return { accessToken: r.accessToken, expiresAt: r.expiresAt ?? new Date(Date.now() + 14 * 60_000).toISOString() };
}

/* ---------------- Vault and deposit ---------------- */

export async function vaultOf(token: string, create: boolean): Promise<string | null> {
  try {
    const v = await call<{ vaultPubkey?: string }>("/vault", { token });
    if (v?.vaultPubkey) return v.vaultPubkey;
  } catch (e) {
    if (!(e instanceof TriggerError) || (e.status !== 404 && e.status !== 400)) throw e;
  }
  if (!create) return null;
  const r = await call<{ vaultPubkey?: string }>("/vault/register", { token });
  return r?.vaultPubkey ?? null;
}

export interface PreparedDeposit {
  transaction: string;
  requestId: string;
  vault: string;
  movedRaw: string;
  priorityLamports: number;
}

/** Crafts the deposit and checks it before the wallet ever sees it. */
export async function prepareDeposit(input: { token: string; wallet: string; mint: string; outputMint: string; amountRaw: string }): Promise<PreparedDeposit> {
  const vault = await vaultOf(input.token, true);
  if (!vault) throw new TriggerError(502, "Jupiter didn't give your wallet a vault.");
  const d = await call<{ transaction?: string; requestId?: string; receiverAddress?: string }>("/deposit/craft", {
    method: "POST",
    token: input.token,
    body: { inputMint: input.mint, outputMint: input.outputMint, userAddress: input.wallet, amount: input.amountRaw, orderType: "dca" },
  });
  if (!d?.transaction || !d.requestId) throw new TriggerError(502, "Jupiter didn't build the deposit.");
  if (d.receiverAddress && d.receiverAddress !== vault && ![TOKEN, TOKEN_2022].some((p) => ataOf(vault, input.mint, p) === d.receiverAddress))
    throw new TriggerError(422, "The deposit points at a vault that isn't yours, so we stopped.", "unsafe");
  const check = checkDeposit(d.transaction, { owner: input.wallet, mint: input.mint, amountRaw: input.amountRaw, receiver: vault });
  if (!check.ok) throw new TriggerError(422, `${check.reason} We stopped before your wallet saw it.`, "unsafe");
  return { transaction: d.transaction, requestId: d.requestId, vault, movedRaw: check.movedRaw, priorityLamports: check.priorityLamports };
}

/** Submits the signed deposit with the schedule. The signed bytes are checked again against the seller's own vault. */
export async function createDca(input: {
  token: string;
  wallet: string;
  mint: string;
  outputMint: string;
  amountRaw: string;
  orderCount: number;
  intervalSeconds: number;
  depositRequestId: string;
  depositSignedTx: string;
}): Promise<{ id: string; txSignature: string | null }> {
  const vault = await vaultOf(input.token, false);
  if (!vault) throw new TriggerError(409, "Your vault wasn't found. Start again.");
  const check = checkDeposit(input.depositSignedTx, { owner: input.wallet, mint: input.mint, amountRaw: input.amountRaw, receiver: vault });
  if (!check.ok) throw new TriggerError(422, `${check.reason} Nothing was sent.`, "unsafe");
  const r = await call<{ id?: string; txSignature?: string }>("/orders/dca", {
    method: "POST",
    token: input.token,
    retryable: false,
    body: {
      depositRequestId: input.depositRequestId,
      depositSignedTx: input.depositSignedTx,
      userPubkey: input.wallet,
      inputMint: input.mint,
      outputMint: input.outputMint,
      inputAmount: input.amountRaw,
      orderCount: input.orderCount,
      intervalSeconds: input.intervalSeconds,
      orderType: "time_based",
    },
  });
  if (!r?.id) throw new TriggerError(502, "Jupiter didn't confirm the order. Check your orders before trying again.");
  return { id: r.id, txSignature: r.txSignature ?? null };
}

/* ---------------- Tracking and cancel ---------------- */

export interface DcaEvent {
  type: string;
  timestamp: string;
  txSignature?: string | null;
  roundNumber?: number | null;
  inputAmount?: string | null;
  outputAmount?: string | null;
  state?: string | null;
}

export interface DcaOrder {
  id: string;
  inputMint: string;
  outputMint: string;
  inputAmountInitial: string;
  inputAmountRemaining?: string | null;
  inputAmountUsed?: string | null;
  outputAmountTotal?: string | null;
  amountPerRound?: string | null;
  numberOfRounds?: number | null;
  roundsFilled?: number | null;
  intervalSeconds?: number | null;
  nextFillAt?: string | null;
  lastFillAt?: string | null;
  createdAt?: string | null;
  state: string;
  displayState?: string | null;
  events?: DcaEvent[];
}

function pickOrder(o: Record<string, unknown>): DcaOrder {
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : o[k] == null ? null : String(o[k]));
  const n = (k: string) => (typeof o[k] === "number" ? (o[k] as number) : o[k] == null ? null : Number(o[k]));
  const events = Array.isArray(o.events)
    ? (o.events as Array<Record<string, unknown>>).slice(0, 500).map((e) => ({
        type: String(e.type ?? ""),
        timestamp: String(e.timestamp ?? ""),
        txSignature: typeof e.txSignature === "string" ? e.txSignature : null,
        roundNumber: typeof e.roundNumber === "number" ? e.roundNumber : null,
        inputAmount: e.inputAmount == null ? null : String(e.inputAmount),
        outputAmount: e.outputAmount == null ? null : String(e.outputAmount),
        state: typeof e.state === "string" ? e.state : null,
      }))
    : [];
  return {
    id: String(o.id ?? ""),
    inputMint: s("inputMint") ?? "",
    outputMint: s("outputMint") ?? "",
    inputAmountInitial: s("inputAmountInitial") ?? "0",
    inputAmountRemaining: s("inputAmountRemaining"),
    inputAmountUsed: s("inputAmountUsed"),
    outputAmountTotal: s("outputAmountTotal"),
    amountPerRound: s("amountPerRound"),
    numberOfRounds: n("numberOfRounds"),
    roundsFilled: n("roundsFilled"),
    intervalSeconds: n("intervalSeconds"),
    nextFillAt: s("nextFillAt"),
    lastFillAt: s("lastFillAt"),
    createdAt: s("createdAt"),
    state: s("state") ?? "unknown",
    displayState: s("displayState"),
    events,
  };
}

function listOf(r: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(r)) return r as Array<Record<string, unknown>>;
  if (r && typeof r === "object") {
    const o = r as Record<string, unknown>;
    for (const k of ["orders", "data", "items", "results"]) if (Array.isArray(o[k])) return o[k] as Array<Record<string, unknown>>;
  }
  return [];
}

export async function ordersFor(token: string, mint: string): Promise<DcaOrder[]> {
  const [active, past] = await Promise.all([
    call<unknown>(`/orders/history/dca?state=active&mint=${encodeURIComponent(mint)}&limit=20&sort=created_at&dir=desc`, { token }),
    call<unknown>(`/orders/history/dca?state=past&mint=${encodeURIComponent(mint)}&limit=20&sort=created_at&dir=desc`, { token }),
  ]);
  return [...listOf(active), ...listOf(past)].map(pickOrder).filter((o) => o.id);
}

export async function orderById(token: string, id: string): Promise<DcaOrder> {
  const r = await call<Record<string, unknown>>(`/orders/history/dca/${encodeURIComponent(id)}`, { token });
  const o = (r && typeof r === "object" && "order" in r ? (r.order as Record<string, unknown>) : r) ?? {};
  return pickOrder(o);
}

export async function startCancel(input: { token: string; wallet: string; id: string }): Promise<{ transaction: string; requestId: string; refundAmount: string | null; roundsRemaining: number | null }> {
  const r = await call<{ transaction?: string; requestId?: string; refundAmount?: unknown; roundsRemaining?: unknown }>(`/orders/dca/cancel/${encodeURIComponent(input.id)}`, {
    method: "POST",
    token: input.token,
    retryable: false,
  });
  if (!r?.transaction || !r.requestId) throw new TriggerError(502, "Jupiter didn't build the withdrawal.");
  const check = checkCancel(r.transaction, { owner: input.wallet });
  if (!check.ok) throw new TriggerError(422, `${check.reason} We stopped before your wallet saw it.`, "unsafe");
  return {
    transaction: r.transaction,
    requestId: r.requestId,
    refundAmount: r.refundAmount == null ? null : String(r.refundAmount),
    roundsRemaining: typeof r.roundsRemaining === "number" ? r.roundsRemaining : null,
  };
}

export async function confirmCancel(input: { token: string; wallet: string; id: string; signedTransaction: string; cancelRequestId: string }): Promise<{ txSignature: string | null }> {
  const check = checkCancel(input.signedTransaction, { owner: input.wallet });
  if (!check.ok) throw new TriggerError(422, `${check.reason} Nothing was sent.`, "unsafe");
  const r = await call<{ txSignature?: string }>(`/orders/dca/confirm-cancel/${encodeURIComponent(input.id)}`, {
    method: "POST",
    token: input.token,
    retryable: false,
    body: { signedTransaction: input.signedTransaction, cancelRequestId: input.cancelRequestId },
  });
  return { txSignature: r?.txSignature ?? null };
}
