import "server-only";
import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import { ogFonts } from "@/lib/share-card-data";
import { cardMoney, cardStamp, type CardFigures } from "@/lib/share-card";

/**
 * The share cards (Open Graph / X), one layout for every route: brand, a two-line headline, one comparison or one
 * pitch line, a footer, and the stairwell drawn as a building section on the exit-green field.
 */
export const OG_SIZE = { width: 1200, height: 630 };
export const OG_TYPE = "image/png";

// Brand tokens (src/app/globals.css).
const CONCRETE = "#edebe6";
const INK = "#151513";
const MUTED = "#55534d";
const EXIT = "#0a6640";
const JUMP = "#a3301c";
/** The jump in the drawing: light warm red on exit green (about 4.6:1). */
const JUMP_ON_EXIT = "#f6b4a3";
const HOST = "stairwell-phi.vercel.app";

/** Draws a card. `head` is two lines; the second is set in exit green. */
export async function renderCard(head: readonly [string, string], body: ReactNode, opts: { headSize?: number } = {}) {
  const fonts = await ogFonts();
  return new ImageResponse(<Card head={head} headSize={opts.headSize ?? 92}>{body}</Card>, { ...OG_SIZE, fonts });
}

function Card({ head, headSize, children }: { head: readonly [string, string]; headSize: number; children: ReactNode }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", background: CONCRETE, color: INK, fontFamily: "Overpass" }}>
      {/* Bottom padding 72: clears the domain pill X lays over the bottom-left of large cards. */}
      <div style={{ display: "flex", flexDirection: "column", width: 760, padding: "60px 0 72px 64px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Mark />
          <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: -0.5, lineHeight: 1, paddingTop: 6 }}>Stairwell</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 32, fontSize: headSize, fontWeight: 900, lineHeight: 0.98, letterSpacing: -3 }}>
          <div style={{ display: "flex" }}>{head[0]}</div>
          <div style={{ display: "flex", color: EXIT }}>{head[1]}</div>
        </div>

        {children}

        <div style={{ display: "flex", marginTop: "auto", fontFamily: "Mono", fontSize: 19, fontWeight: 500, color: MUTED }}>
          {HOST} · Data by CoinGecko API
        </div>
      </div>
      <Drawing />
    </div>
  );
}

/** The live example: what the same position pays sold at once vs in the picked number of steps. */
export function Comparison({ f }: { f: CardFigures }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", marginTop: 24 }}>
      <div style={{ display: "flex", fontSize: 28, fontWeight: 800, lineHeight: 1.1 }}>
        Selling {cardMoney(f.sizeUsd)} of {f.symbol}
      </div>
      <div style={{ display: "flex", gap: 56, marginTop: 14 }}>
        <Figure label="All at once" value={cardMoney(f.jumpUsd)} color={JUMP} />
        <Figure label={`${f.steps} steps, if the price holds`} value={cardMoney(f.stairsUsd)} color={EXIT} />
      </div>
      <div style={{ display: "flex", marginTop: 10, fontSize: 20, fontWeight: 600, lineHeight: 1.2, color: MUTED }}>
        Jupiter quotes, {cardStamp(f.at, { year: false })}
      </div>
    </div>
  );
}

function Figure({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 26, fontWeight: 800, lineHeight: 1.15, color: INK }}>{label}</div>
      <div style={{ display: "flex", fontFamily: "Mono", fontSize: 72, fontWeight: 700, letterSpacing: -3, lineHeight: 1, color, marginTop: 4 }}>{value}</div>
    </div>
  );
}

/** Two short lines in place of numbers (fallback, and routes with no live example). */
export function Pitch({ lines }: { lines: readonly [string, string] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", marginTop: 40, fontSize: 32, fontWeight: 600, lineHeight: 1.25, color: MUTED }}>
      <div style={{ display: "flex" }}>{lines[0]}</div>
      <div style={{ display: "flex" }}>{lines[1]}</div>
    </div>
  );
}

/** The logo: a staircase down to an exit arrow (same paths as the site header). */
function Mark() {
  return (
    <svg width="44" height="44" viewBox="0 0 30 30">
      <rect x="0.5" y="0.5" width="29" height="29" rx="6" fill={EXIT} />
      <path d="M6 9 H11 V14 H16 V19 H21 V24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M19.5 9 H24 V13.5 M24 9 L18.5 14.5" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * A building section on the exit-green field: the top floor comes out of the wall (left edge), and from it two ways
 * down to the same ground floor: a straight drop (the jump, red) or the stairs (white).
 */
function Drawing() {
  const steps = 7;
  const x0 = 64;
  const y0 = 160; // top floor in line with the headline
  const w = 38;
  const h = 52;
  const ground = y0 + steps * h; // 524
  let d = `M 0 ${y0}`;
  for (let i = 0; i < steps; i++) d += ` H ${x0 + (i + 1) * w} V ${y0 + (i + 1) * h}`;
  d += ` H ${x0 + steps * w + 36}`; // last run ends at x 366 (1126 on the card), cap inside the 60 px margin
  return (
    <div style={{ display: "flex", width: 440, height: 630, background: EXIT }}>
      <svg width="440" height="630" viewBox="0 0 440 630">
        <path d={`M 0 ${ground} H 440`} fill="none" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="6" />
        <path d={`M ${x0} ${y0 + 18} V ${ground - 14}`} fill="none" stroke={JUMP_ON_EXIT} strokeWidth="8" strokeDasharray="6 14" strokeLinecap="round" />
        <path d={`M ${x0 - 16} ${ground - 34} L ${x0} ${ground - 12} L ${x0 + 16} ${ground - 34}`} fill="none" stroke={JUMP_ON_EXIT} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <path d={d} fill="none" stroke="#ffffff" strokeWidth="14" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </div>
  );
}
