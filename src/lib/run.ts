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
