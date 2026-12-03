import { ImageResponse } from "next/og";

export const alt = "Stairwell: jump, or take the stairs? An exit planner for Solana positions.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Static share image: the brand question and the drawn metaphor. No live numbers, so it can't go stale. */
export default function OpengraphImage() {
  const steps = 8;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#edebe6", color: "#151513", padding: 72, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 640 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <div style={{ width: 56, height: 56, borderRadius: 12, background: "#0a6640", display: "flex" }} />
            <div style={{ fontSize: 44, fontWeight: 800 }}>Stairwell</div>
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 84, fontWeight: 800, lineHeight: 1, letterSpacing: -2 }}>Jump, or take</div>
            <div style={{ fontSize: 84, fontWeight: 800, lineHeight: 1, letterSpacing: -2 }}>the stairs?</div>
            <div style={{ fontSize: 30, color: "#55534d", marginTop: 28, lineHeight: 1.3 }}>
              Exit plans for Solana positions: live Jupiter quotes, paced by CoinGecko volume, with the price risk of waiting.
            </div>
          </div>
          <div style={{ fontSize: 22, color: "#55534d" }}>Data by CoinGecko API · Quotes by Jupiter</div>
        </div>
        <div style={{ display: "flex", position: "relative", width: 420, height: 486, marginLeft: 0 }}>
          <div style={{ position: "absolute", left: 30, top: 20, width: 6, height: 440, background: "#a3301c", opacity: 0.85 }} />
          {Array.from({ length: steps }, (_, i) => (
            <div
              key={i}
              style={{
                position: "absolute",
                left: 70 + i * 42,
                top: 20 + i * 55,
                width: 42,
                height: 55,
                borderTop: "8px solid #0a6640",
                borderRight: "8px solid #0a6640",
              }}
            />
          ))}
        </div>
      </div>
    ),
    size,
  );
}
