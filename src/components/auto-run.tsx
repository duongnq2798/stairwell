"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { amount as fmtAmount, groupAddress, pct, usd } from "@/lib/format";
import { duration } from "@/lib/plan";
import { autoKey, autoRunShape, readAuto, AUTO, type AutoRecord } from "@/lib/run";
import type { Plan, PlanOption } from "@/lib/types";
import { HoldButton } from "./hold-button";
import { Term } from "./term";
import { Untrusted } from "./untrusted";
import { ConnectButton, isRejection, messageOf, useWallet } from "./wallet";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const REFRESH_MS = 60_000;

/* ---------------- Local record of the order (this browser only) ---------------- */

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener("stairwell-auto", cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener("stairwell-auto", cb);
  };
};

/** The auto-run order this browser started for the connected wallet and this token, if any. */
export function useAutoRecord(mint: string): AutoRecord | null {
  const { address } = useWallet();
  const raw = useSyncExternalStore(
    subscribe,
    () => (address ? (window.localStorage.getItem(autoKey(address, mint)) ?? "") : ""),
    () => "",
  );
  return readAuto(raw || null);
}

function saveRecord(r: AutoRecord | null, wallet: string, mint: string) {
  const k = autoKey(wallet, mint);
  if (r) window.localStorage.setItem(k, JSON.stringify(r));
  else window.localStorage.removeItem(k);
  window.dispatchEvent(new Event("stairwell-auto"));
}

/* ---------------- Talking to /api/dca ---------------- */

class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function api<T>(body: Record<string, unknown>): Promise<T> {
  let r: Response;
  try {
    r = await fetch("/api/dca", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  } catch {
    throw new ApiError("network", "Couldn't reach Stairwell. Check your connection.");
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error ?? "upstream", j.message ?? `Error ${r.status}`);
  return j as T;
}

interface DcaEvent {
  type: string;
  timestamp: string;
  txSignature: string | null;
  roundNumber: number | null;
  inputAmount: string | null;
  outputAmount: string | null;
  state: string | null;
}
interface DcaOrder {
  id: string;
  inputAmountInitial: string;
  inputAmountRemaining: string | null;
  inputAmountUsed: string | null;
  outputAmountTotal: string | null;
  numberOfRounds: number | null;
  roundsFilled: number | null;
  nextFillAt: string | null;
  state: string;
  displayState: string | null;
  events: DcaEvent[];
}

const LIVE_STATES = new Set(["depositing", "active", "executing", "withdrawing"]);

interface Session {
  token: string;
  expiresAt: number;
  wallet: string;
}

/** A session is usable for this wallet until a minute before it expires. */
function usable(s: Session | null, wallet: string | null): s is Session {
  return !!s && s.wallet === wallet && s.expiresAt - 60_000 > Date.now();
}

function expiryOf(iso: string): number {
  return Date.parse(iso) || Date.now() + 14 * 60_000;
}

type Phase =
  | { k: "idle" }
  | { k: "signin" }
  | { k: "preparing" }
  | { k: "wallet"; what: "deposit" | "withdrawal" }
  | { k: "submitting"; what: "order" | "withdrawal" }
  | { k: "failed"; title: string; hint: string; detail?: string };

/**
 * Auto-run: the remaining steps become one Jupiter DCA order. The seller signs in to Jupiter (a message, no
 * transaction), signs one deposit into their own Jupiter vault, and Jupiter's keeper sells one step per gap.
 */
export function AutoRun({ plan, option, done }: { plan: Plan; option: PlanOption; done: number }) {
  const wallet = useWallet();
  const { address } = wallet;
  const mint = plan.token.mint;
  const record = useAutoRecord(mint);
  const [session, setSession] = useState<Session | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [order, setOrder] = useState<DcaOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);

  const shape = autoRunShape({
    totalRaw: plan.position.amountRaw,
    sliceRaw: option.sliceRaw,
    steps: option.slices,
    done,
    gapHours: option.gapHours,
    sliceUsd: option.sliceUsd,
    isUsdc: mint === USDC,
  });
  const dec = plan.token.decimals;
  const sym = plan.token.symbol;
  // Whether a session exists for this wallet; its expiry is checked when it is used.
  const signedIn = !!session && session.wallet === address;

  useEffect(() => {
    if (phase.k === "failed") headRef.current?.focus();
  }, [phase.k]);

  async function ensureSession(): Promise<string> {
    if (!address) throw new ApiError("wallet", "Connect your wallet first.");
    if (usable(session, address)) return session.token;
    setPhase({ k: "signin" });
    const { challenge } = await api<{ challenge: string }>({ action: "challenge", wallet: address });
    const signature = await wallet.signMessage(challenge);
    const v = await api<{ accessToken: string; expiresAt: string }>({ action: "verify", wallet: address, signature });
    const s = { token: v.accessToken, expiresAt: expiryOf(v.expiresAt), wallet: address };
    setSession(s);
    return s.token;
  }

  function fail(e: unknown, fallback: { title: string; hint: string }) {
    if (isRejection(e)) {
      setPhase({ k: "failed", title: "You cancelled in your wallet", hint: "Nothing was sent." });
      return;
    }
    if (e instanceof ApiError && e.code === "unsafe") {
      setPhase({ k: "failed", title: "We stopped a transaction we didn't like", hint: "Your wallet never saw it and nothing moved.", detail: e.message });
      return;
    }
    if (e instanceof ApiError && e.code === "unauthorized") setSession(null);
    setPhase({ k: "failed", ...fallback, detail: e instanceof Error ? e.message : messageOf(e) });
  }

  async function start() {
    if (!address || !shape.ok) return;
    try {
      const token = await ensureSession();
      setPhase({ k: "preparing" });
      const prep = await api<{ transaction: string; requestId: string; vault: string }>({ action: "prepare", token, wallet: address, mint, amountRaw: shape.amountRaw });
      setPhase({ k: "wallet", what: "deposit" });
      const signed = await wallet.signTransaction(prep.transaction);
      setPhase({ k: "submitting", what: "order" });
      const made = await api<{ id: string; txSignature: string | null }>({
        action: "create",
        token,
        wallet: address,
        mint,
        amountRaw: shape.amountRaw,
        orderCount: shape.rounds,
        intervalSeconds: shape.intervalSeconds,
        depositRequestId: prep.requestId,
        depositSignedTx: signed,
      });
      saveRecord(
        {
          id: made.id,
          wallet: address,
          mint,
          vault: prep.vault,
          amountRaw: shape.amountRaw,
          rounds: shape.rounds,
          intervalSeconds: shape.intervalSeconds,
          createdAt: new Date().toISOString(),
          depositSig: made.txSignature,
        },
        address,
        mint,
      );
      setPhase({ k: "idle" });
      void refresh(token, made.id);
    } catch (e) {
      fail(e, { title: "The auto-run didn't start", hint: "If your wallet signed the deposit, check your Jupiter orders before trying again; otherwise nothing moved." });
    }
  }

  async function refresh(tokenIn?: string, idIn?: string) {
    const id = idIn ?? record?.id;
    if (!id) return;
    setLoading(true);
    try {
      const token = tokenIn ?? (await ensureSession());
      const { order: o } = await api<{ order: DcaOrder }>({ action: "order", token, id });
      setOrder(o);
      setPhase((p) => (p.k === "signin" ? { k: "idle" } : p));
    } catch (e) {
      fail(e, { title: "Couldn't read the order", hint: "Jupiter didn't answer. Your order keeps running; try again in a moment." });
    } finally {
      setLoading(false);
    }
  }

  async function cancel() {
    if (!address || !record) return;
    try {
      const token = await ensureSession();
      setPhase({ k: "preparing" });
      const c = await api<{ transaction: string; requestId: string }>({ action: "cancel", token, wallet: address, id: record.id });
      setPhase({ k: "wallet", what: "withdrawal" });
      const signed = await wallet.signTransaction(c.transaction);
      setPhase({ k: "submitting", what: "withdrawal" });
      await api({ action: "confirm-cancel", token, wallet: address, id: record.id, signedTransaction: signed, cancelRequestId: c.requestId });
      setPhase({ k: "idle" });
      void refresh(token);
    } catch (e) {
      fail(e, { title: "The stop didn't go through", hint: "The order may now be stopping without the withdrawal: press Stop again to re-send it." });
    }
  }

  // Keep a live order fresh while signed in.
  const live = order ? LIVE_STATES.has(order.state) : !!record;
  useEffect(() => {
    if (!record || !signedIn || !live) return;
    // Refresh quietly while the session lasts; never open a wallet prompt on a timer.
    const t = setInterval(() => {
      if (usable(session, address)) void refresh(session.token);
      else setSession(null);
    }, REFRESH_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record?.id, session, address, live]);

  const busy = phase.k !== "idle" && phase.k !== "failed";

  if (!address) {
    return (
      <Shell>
        <div className="flex flex-wrap items-center gap-3 text-small text-muted">
          <ConnectButton />
          <span>to hand the remaining steps to Jupiter. You sign in to Jupiter and sign one deposit; Stairwell never holds keys or funds.</span>
        </div>
      </Shell>
    );
  }
  if (!wallet.canSignMessage || !wallet.canSignTransaction) {
    return (
      <Shell>
        <p className="text-small text-ink">
          This wallet can&apos;t sign a message or a transaction without sending it, and Jupiter&apos;s auto-run needs both. Use a wallet such as Phantom, Solflare or Backpack, or take the
          steps yourself.
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      {phase.k === "failed" ? (
        <div>
          <h3 ref={headRef} tabIndex={-1} className="text-title text-jump outline-none">
            {phase.title}
          </h3>
          <p className="mt-1 text-small text-ink">{phase.hint}</p>
          {phase.detail && <p className="ledger mt-2 break-all text-caption text-muted">{phase.detail}</p>}
          <button type="button" onClick={() => setPhase({ k: "idle" })} className="press mt-4 h-10 rounded-pill border border-line-strong bg-surface px-4 text-small">
            Back
          </button>
        </div>
      ) : record ? (
        <Tracker
          plan={plan}
          option={option}
          record={record}
          order={order}
          loading={loading}
          signedIn={signedIn}
          busy={busy}
          phase={phase}
          onRefresh={() => void refresh()}
          onCancel={() => void cancel()}
          onForget={() => {
            saveRecord(null, record.wallet, record.mint);
            setOrder(null);
          }}
        />
      ) : (
        <>
          <h3 className="text-title">
            Let Jupiter sell the {shape.rounds} remaining pieces for you
          </h3>
          <p className="mt-1 text-small text-ink">
            An automatic sale in installments (<Term k="dca">Jupiter DCA</Term>): Jupiter sells <span className="ledger">{fmtAmount(Number(shape.amountRaw) / 10 ** dec)}</span> <Untrusted text={sym} max={12} /> into dollars (USDC) in {shape.rounds} equal rounds, one
            every {duration(shape.intervalSeconds / 3600)}, starting as soon as the deposit lands. About {usd(shape.roundUsd)} a round at the plan&apos;s price.
          </p>
          <AutoFlow every={duration(shape.intervalSeconds / 3600)} rounds={shape.rounds} />
          <ul className="mt-4 space-y-2 text-small text-ink">
            <Fact label="Where your tokens wait">
              In your own <Term k="vault">Jupiter vault</Term>, an account Privy (a wallet company) holds for Jupiter, until each round sells. Never with
              Stairwell: we hold no keys and no funds.
            </Fact>
            <Fact label="Slippage">
              Set by Jupiter&apos;s <Term k="keeper">selling robot</Term> each round from live markets. You can&apos;t cap it, so the 1% minimum on a hand-signed step doesn&apos;t apply. Watch the fills on the report card.
            </Fact>
            <Fact label="Fees">Jupiter&apos;s robot pays the network fees; any swap fee is inside what you receive. You pay the network fee for the deposit.</Fact>
            <Fact label="Stopping">Stop any time: the unsold rest comes back to your wallet. Rounds already sold stay sold.</Fact>
            <Fact label="Limits">
              At least ${AUTO.minRoundUsd} a round and 2 rounds; at most 10 live auto-runs per wallet. Rounds are equal, so the risk lab&apos;s bigger-first shapes need hand-signed steps.
            </Fact>
          </ul>
          <div className="mt-5" aria-live="polite">
            {!shape.ok ? (
              <ul className="space-y-1 text-small text-caution">
                {shape.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : phase.k === "idle" ? (
              <HoldButton
                label="Hold to deposit and start"
                hint="Press and hold, or press Enter. Your wallet asks you to sign in to Jupiter (a message), then to sign the deposit."
                onConfirm={() => void start()}
              />
            ) : (
              <Working phase={phase} />
            )}
          </div>
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mt-6 rounded-card border border-exit bg-exit-soft/40 p-4 sm:p-5">{children}</div>;
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <li className="grid gap-x-3 sm:grid-cols-[10rem_1fr]">
      <span className="text-muted">{label}</span>
      <span>{children}</span>
    </li>
  );
}

function Working({ phase }: { phase: Phase }) {
  const text =
    phase.k === "signin"
      ? "Sign the Jupiter login message in your wallet (it moves nothing)"
      : phase.k === "preparing"
        ? "Asking Jupiter to build it, and checking what it built…"
        : phase.k === "wallet"
          ? phase.what === "deposit"
            ? "Now sign the deposit in your wallet"
            : "Now sign the withdrawal in your wallet"
          : phase.k === "submitting"
            ? phase.what === "order"
              ? "Sending the deposit and the schedule to Jupiter…"
              : "Sending the withdrawal…"
            : "";
  return (
    <p className="flex items-center gap-3 text-lead text-ink">
      <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-exit" />
      {text}
    </p>
  );
}

function Tracker({
  plan,
  option,
  record,
  order,
  loading,
  signedIn,
  busy,
  phase,
  onRefresh,
  onCancel,
  onForget,
}: {
  plan: Plan;
  option: PlanOption;
  record: AutoRecord;
  order: DcaOrder | null;
  loading: boolean;
  signedIn: boolean;
  busy: boolean;
  phase: Phase;
  onRefresh: () => void;
  onCancel: () => void;
  onForget: () => void;
}) {
  const dec = plan.token.decimals;
  const fills = (order?.events ?? []).filter((e) => e.type === "fill" && (e.state ?? "success") === "success" && e.inputAmount && e.outputAmount);
  const soldUi = fills.reduce((a, e) => a + Number(e.inputAmount) / 10 ** dec, 0);
  const receivedUsdc = fills.reduce((a, e) => a + Number(e.outputAmount) / 1e6, 0);
  const arrival = soldUi * plan.token.priceUsd;
  const plannedPerToken = option.sliceOutUsd !== null ? option.sliceOutUsd / (Number(option.sliceRaw) / 10 ** dec) : null;
  const liveState = order ? LIVE_STATES.has(order.state) : true;
  const state = order?.displayState ?? order?.state ?? null;
  const sigs = fills.map((e) => e.txSignature).filter((s): s is string => !!s);

  return (
    <div>
      <p className="sign text-exit">Auto-run on Jupiter</p>
      <h3 className="mt-1 text-title">
        {order ? `${order.roundsFilled ?? fills.length} of ${order.numberOfRounds ?? record.rounds} rounds sold` : `${record.rounds} rounds, one every ${duration(record.intervalSeconds / 3600)}`}
        {state && <span className="ledger ml-2 align-middle text-caption text-muted">· {state.replace(/_/g, " ")}</span>}
      </h3>
      <p className="mt-1 text-caption text-muted">
        Order <span className="ledger">{record.id}</span> · started {new Date(record.createdAt).toLocaleString()} your time
        {record.depositSig && (
          <>
            {" "}
            ·{" "}
            <a href={`https://solscan.io/tx/${record.depositSig}`} target="_blank" rel="noopener noreferrer" className="text-exit underline">
              deposit ↗
            </a>
          </>
        )}
      </p>

      {order && fills.length > 0 && (
        <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-small">
          <dt className="text-muted">Sold so far</dt>
          <dd className="ledger text-ink">
            {fmtAmount(soldUi)} <Untrusted text={plan.token.symbol} max={12} />
          </dd>
          <dt className="text-muted">Received (Jupiter&apos;s fill records)</dt>
          <dd className="ledger text-ink">{usd(receivedUsdc)} USDC</dd>
          <dt className="text-muted">Less than the CoinGecko price when you planned</dt>
          <dd className="ledger text-ink">{arrival > 0 ? pct((arrival - receivedUsdc) / arrival, 2) : "n/a"}</dd>
          {plannedPerToken !== null && soldUi > 0 && (
            <>
              <dt className="text-muted">Versus the plan&apos;s quotes</dt>
              <dd className="ledger text-ink">{pct(receivedUsdc / (soldUi * plannedPerToken) - 1, 2)}</dd>
            </>
          )}
          {order.nextFillAt && liveState && (
            <>
              <dt className="text-muted">Next round</dt>
              <dd className="ledger text-ink">{new Date(order.nextFillAt).toLocaleString()}</dd>
            </>
          )}
        </dl>
      )}
      {order && fills.length === 0 && <p className="mt-3 text-small text-muted">No round has sold yet. The first one runs shortly after the deposit lands.</p>}

      {fills.length > 0 && (
        <ol className="mt-4 divide-y divide-line border-y border-line text-small">
          {fills.slice(-6).map((e, i) => (
            <li key={e.txSignature ?? i} className="grid grid-cols-[3rem_1fr_auto] items-baseline gap-3 py-2">
              <span className="ledger text-exit">✓ {e.roundNumber ?? "·"}</span>
              <span className="ledger text-ink">
                {fmtAmount(Number(e.inputAmount) / 10 ** dec)} → {usd(Number(e.outputAmount) / 1e6)}
                <span className="text-muted"> · {new Date(e.timestamp).toLocaleTimeString()}</span>
              </span>
              {e.txSignature ? (
                <a href={`https://solscan.io/tx/${e.txSignature}`} target="_blank" rel="noopener noreferrer" className="text-exit underline">
                  <span className="sr-only">Round {e.roundNumber} on Solscan: {e.txSignature}</span>
                  <span aria-hidden="true" className="ledger">
                    {groupAddress(e.txSignature)[0]}… ↗
                  </span>
                </a>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ol>
      )}
      {sigs.length > 0 && (
        <p className="mt-3 text-small">
          <a href={`/report?mint=${plan.token.mint}&tx=${sigs.slice(0, 64).join(",")}&wallet=${record.wallet}&vault=${record.vault}`} className="text-exit underline">
            Report card for these rounds →
          </a>{" "}
          <span className="text-caption text-muted">every round against CoinGecko candles, read from the chain.</span>
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3" aria-live="polite">
        {busy ? (
          <Working phase={phase} />
        ) : (
          <>
            <button type="button" onClick={onRefresh} disabled={loading} className="press h-10 rounded-pill border border-exit bg-surface px-4 text-small font-medium text-exit disabled:opacity-60">
              {loading ? "Reading the order…" : signedIn ? "Refresh" : order ? "Sign in to refresh" : "Sign in to see progress"}
            </button>
            {liveState ? (
              <button type="button" onClick={onCancel} className="press h-10 rounded-pill border border-line-strong bg-surface px-4 text-small text-ink hover:border-jump">
                Stop and return the rest
              </button>
            ) : (
              <button type="button" onClick={onForget} className="press h-10 rounded-pill border border-line-strong bg-surface px-4 text-small text-ink">
                Clear it from this browser
              </button>
            )}
          </>
        )}
      </div>
      <p className="mt-3 text-caption text-muted">
        Signing in to Jupiter signs a message, not a transaction: it moves nothing and lasts 15 minutes. The order id is kept only in this browser; the order runs on Jupiter whether or not
        this page is open.
      </p>
    </div>
  );
}

/** Who holds what, step by step: wallet -> vault (Privy, for Jupiter) -> Jupiter's robot sells -> USDC back to the wallet. */
function AutoFlow({ every, rounds }: { every: string; rounds: number }) {
  const nodes: { who: string; what: string; holds: string; tone: string }[] = [
    { who: "Your wallet", what: "You sign one deposit", holds: "You hold it", tone: "border-exit" },
    { who: "Your Jupiter vault", what: "Tokens wait here", holds: "Privy holds it for Jupiter", tone: "border-caution" },
    { who: "Jupiter's selling robot", what: `Sells 1 of ${rounds} rounds every ${every}`, holds: "Jupiter runs it", tone: "border-caution" },
    { who: "Your wallet", what: "Dollars (USDC) arrive", holds: "You hold it", tone: "border-exit" },
  ];
  return (
    <figure className="mt-4">
      <ol className="flex flex-col gap-1.5 sm:flex-row sm:items-stretch sm:gap-0">
        {nodes.map((n, i) => (
          <li key={i} className="flex flex-col sm:flex-1 sm:flex-row sm:items-center">
            <div className={`min-w-0 flex-1 rounded-lg border-l-4 ${n.tone} bg-concrete px-3 py-2`}>
              <p className="text-caption font-medium text-ink">{n.who}</p>
              <p className="text-caption text-muted">{n.what}</p>
              <p className="sign mt-1 text-[0.625rem] text-muted">{n.holds}</p>
            </div>
            {i < nodes.length - 1 && (
              <span aria-hidden="true" className="self-center px-1 text-muted">
                <span className="sm:hidden">↓</span>
                <span className="hidden sm:inline">→</span>
              </span>
            )}
          </li>
        ))}
      </ol>
      <figcaption className="mt-1.5 text-caption text-muted">Green edge: you hold it. Amber edge: someone else holds it for you until it sells. Stairwell holds nothing at any point.</figcaption>
    </figure>
  );
}
