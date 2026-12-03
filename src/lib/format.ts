export function usd(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  const abs = Math.abs(n);
  if (opts.compact && abs >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1)}B`;
  if (opts.compact && abs >= 100 && abs < 10_000) return `$${Math.round(n).toLocaleString("en-US")}`;
  if (opts.compact && abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (opts.compact && abs >= 10_000) return `$${(n / 1_000).toFixed(0)}k`;
  if (abs >= 1) return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: abs >= 1000 ? 0 : 2 });
  if (abs === 0) return "$0";
  return `$${n.toPrecision(2)}`;
}

export function price(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  return `$${n.toPrecision(3)}`;
}

export function pct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  return `${(n * 100).toFixed(digits)}%`;
}

export function amount(n: number): string {
  if (n >= 1_000_000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 3 });
  return n.toPrecision(4);
}

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

/** Addresses shown in full, grouped by 4, so two can be compared row by row. */
export function groupAddress(a: string): string[] {
  return a.match(/.{1,4}/g) ?? [a];
}

/** A loss as a share of each dollar, in words: "63 cents of every dollar", "half a cent of every dollar". */
export function centsOfDollar(share: number): string {
  const c = Math.abs(share) * 100;
  if (c >= 1.5) return `${Math.round(c)} cents of every dollar`;
  if (c >= 0.95) return "1 cent of every dollar";
  if (c >= 0.1) return `${(Math.round(c * 10) / 10).toString()} cents of every dollar`;
  return "less than a tenth of a cent per dollar";
}
