/**
 * A chance as 100 dots: red dots are past starts that ended worse than selling at once, out of every 100.
 * Counts are rounded to whole dots; a chance above 0 but under half a dot still shows one dot and says so.
 */
export function DotChance({ share, starts, size = "md" }: { share: number; starts: number; size?: "sm" | "md" }) {
  const exact = share * 100;
  const red = share <= 0 ? 0 : Math.max(1, Math.round(exact));
  const worse = Math.round(share * starts);
  const said =
    share <= 0
      ? `None of ${starts.toLocaleString("en-US")} past starts ended worse than selling at once.`
      : exact < 0.5
        ? `${worse.toLocaleString("en-US")} of ${starts.toLocaleString("en-US")} past starts ended worse: less than 1 in 100 (shown as one dot).`
        : `${red} in 100 past starts ended worse than selling at once (${worse.toLocaleString("en-US")} of ${starts.toLocaleString("en-US")}).`;
  const dot = size === "sm" ? "size-2" : "size-3 sm:size-3.5";
  return (
    <figure className="m-0">
      <div role="img" aria-label={said} className={`grid w-fit grid-cols-10 ${size === "sm" ? "gap-1" : "gap-1.5"}`}>
        {Array.from({ length: 100 }, (_, i) => (
          <span key={i} className={`${dot} rounded-full ${i < red ? "bg-jump" : "bg-exit"}`} style={i < red ? undefined : { opacity: 0.85 }} />
        ))}
      </div>
      <figcaption className="mt-2 max-w-[34ch] text-caption text-muted">
        <span className="mr-1 inline-block size-2 rounded-full bg-exit align-middle" />
        paid more than selling at once ·{" "}
        <span className="mr-1 inline-block size-2 rounded-full bg-jump align-middle" />
        paid less. {said}
      </figcaption>
    </figure>
  );
}
