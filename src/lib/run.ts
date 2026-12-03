/** Run-sheet helpers (pure, unit-tested): step amounts, the local step ledger, and the calendar file. */

export interface LedgerEntry {
  step: number;
  sig: string;
  receivedUsdc: number | null;
  quotedUsdc: number;
  soldRaw: string;
  at: string;
  slot: number;
}

/** Raw amount of step `i` (0-based): every step sells one slice; the last also sells the rounding remainder. */
export function stepAmountRaw(totalRaw: string, sliceRaw: string, steps: number, i: number): string {
  if (i < steps - 1) return sliceRaw;
  return (BigInt(totalRaw) - BigInt(sliceRaw) * BigInt(steps - 1)).toString();
}

export function ledgerKey(mint: string, amountRaw: string, steps: number): string {
  return `stairwell:v1:${mint}:${amountRaw}:${steps}`;
}

/** Parses what this browser stored; anything malformed is dropped rather than trusted. */
export function readLedger(raw: string): LedgerEntry[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(
      (e): e is LedgerEntry =>
        !!e &&
        typeof e.step === "number" &&
        typeof e.sig === "string" &&
        /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(e.sig) &&
        typeof e.quotedUsdc === "number" &&
        typeof e.soldRaw === "string" &&
        /^\d+$/.test(e.soldRaw) &&
        typeof e.at === "string" &&
        typeof e.slot === "number" &&
        (e.receivedUsdc === null || typeof e.receivedUsdc === "number"),
    );
  } catch {
    return [];
  }
}

export function writeLedger(key: string, entries: LedgerEntry[]): void {
  window.localStorage.setItem(key, JSON.stringify(entries));
}

/** Token symbols come from onchain metadata (anyone sets them): keep only plain characters for file names and calendar text. */
export function cleanSymbol(s: string): string {
  return s.replace(/[^A-Za-z0-9$_.-]/g, "").slice(0, 12);
}

function icsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** One 10-minute event per step, starting at `start`, `gapHours` apart. CRLF line endings per RFC 5545. */
export function buildIcs(p: {
  symbol: string;
  steps: number;
  gapHours: number;
  start: Date;
  stepAmount: string;
  minOutUsd: number | null;
  url: string;
}): string {
  const stamp = icsDate(p.start);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Stairwell//Exit plan//EN", "CALSCALE:GREGORIAN"];
  for (let i = 0; i < p.steps; i++) {
    const at = new Date(p.start.getTime() + i * p.gapHours * 3_600_000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:stairwell-${stamp}-${i + 1}@stairwell`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(at)}`,
      "DURATION:PT10M",
      `SUMMARY:${icsText(`Stairwell step ${i + 1}/${p.steps}: sell ${p.stepAmount} ${p.symbol}`)}`,
      `DESCRIPTION:${icsText(
        `Re-quote before selling. Plan: ${p.url}${p.minOutUsd !== null ? `\nToday's quote guaranteed at least $${p.minOutUsd.toFixed(2)} per step.` : ""}`,
      )}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

/* ---------------- Auto-run (Jupiter DCA) ---------------- */

/** Jupiter's DCA rules, with a margin on the $10-per-round minimum so a small price dip doesn't fail the order. */
export const AUTO = { minRoundUsd: 10, safeRoundUsd: 11, minRounds: 2, minIntervalS: 60, maxIntervalS: 31_536_000 } as const;

export interface AutoRunShape {
  ok: boolean;
  /** Why it can't run, in plain words (empty when ok). */
  reasons: string[];
  /** What the order would sell: the steps not yet taken. */
  amountRaw: string;
  rounds: number;
  intervalSeconds: number;
  /** One round at the plan's screen price. */
  roundUsd: number;
}

/** The remaining steps of a plan as one Jupiter DCA order: same total, same number of steps, same gap. */
export function autoRunShape(p: { totalRaw: string; sliceRaw: string; steps: number; done: number; gapHours: number; sliceUsd: number; isUsdc: boolean }): AutoRunShape {
  const rounds = Math.max(0, p.steps - p.done);
  let amount = BigInt(0);
  for (let i = p.done; i < p.steps; i++) amount += BigInt(stepAmountRaw(p.totalRaw, p.sliceRaw, p.steps, i));
  const intervalSeconds = Math.min(AUTO.maxIntervalS, Math.max(AUTO.minIntervalS, Math.round(p.gapHours * 3600)));
  const reasons: string[] = [];
  if (p.isUsdc) reasons.push("This is already USDC.");
  if (rounds < AUTO.minRounds) reasons.push(rounds === 1 ? "Only one step is left: take it yourself." : "No steps are left.");
  if (p.sliceUsd < AUTO.safeRoundUsd)
    reasons.push(
      `Each step is worth about $${p.sliceUsd.toFixed(2)}. Jupiter needs at least $${AUTO.minRoundUsd} a round, and we ask for $${AUTO.safeRoundUsd} so a small dip doesn't fail it. Pick fewer steps.`,
    );
  return { ok: reasons.length === 0, reasons, amountRaw: amount.toString(), rounds, intervalSeconds, roundUsd: p.sliceUsd };
}

export interface AutoRecord {
  id: string;
  wallet: string;
  mint: string;
  vault: string;
  amountRaw: string;
  rounds: number;
  intervalSeconds: number;
  createdAt: string;
  depositSig: string | null;
}

export function autoKey(wallet: string, mint: string): string {
  return `stairwell:auto:v1:${wallet}:${mint}`;
}

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,90}$/;

/** Parses the stored auto-run record; anything malformed is dropped rather than trusted. */
export function readAuto(raw: string | null): AutoRecord | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<AutoRecord>;
    if (typeof o.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(o.id)) return null;
    for (const k of ["wallet", "mint", "vault"] as const) if (typeof o[k] !== "string" || !B58.test(o[k] as string)) return null;
    if (typeof o.amountRaw !== "string" || !/^\d{1,30}$/.test(o.amountRaw)) return null;
    if (!Number.isInteger(o.rounds) || !Number.isInteger(o.intervalSeconds)) return null;
    return {
      id: o.id,
      wallet: o.wallet as string,
      mint: o.mint as string,
      vault: o.vault as string,
      amountRaw: o.amountRaw,
      rounds: o.rounds as number,
      intervalSeconds: o.intervalSeconds as number,
      createdAt: typeof o.createdAt === "string" ? o.createdAt : new Date(0).toISOString(),
      depositSig: typeof o.depositSig === "string" && B58.test(o.depositSig) ? o.depositSig : null,
    };
  } catch {
    return null;
  }
}
