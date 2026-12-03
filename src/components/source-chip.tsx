import type { Source } from "@/lib/types";

/** Small provider tag that links a number to the API call it came from (listed in the x-ray section). */
export function SourceChip({ id, sources }: { id: string | null | undefined; sources: Map<string, Source> | Record<string, Source> }) {
  if (!id) return null;
  const s = sources instanceof Map ? sources.get(id) : sources[id];
  if (!s) return null;
  const short = s.provider === "coingecko" ? "CG" : s.provider === "geckoterminal" ? "GT" : s.provider === "jupiter" ? "JUP" : "RPC";
  return (
    <a
      href={`#${s.id}`}
      className="ledger inline-flex items-center rounded border border-line px-1 text-[0.6875rem] leading-4 text-muted no-underline align-middle hover:border-accent hover:text-accent"
      title={`${s.label} · ${s.endpoint} · ${s.fetchedAt}`}
    >
      {short}
    </a>
  );
}
