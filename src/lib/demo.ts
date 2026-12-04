// The demo video on the home page. Its length is shown next to the player, so it is checked against the file in demo.test.ts.
export const DEMO = {
  src: "/demo.mp4",
  poster: "/demo-poster.jpg",
  width: 1280,
  height: 720,
  seconds: 176,
} as const;

/** 176 → "2:56" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 176 → "2 minutes 56 seconds", for screen readers. */
export function spokenLength(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  const parts = [];
  if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (r || !m) parts.push(`${r} second${r === 1 ? "" : "s"}`);
  return parts.join(" ");
}

/** Duration in seconds from the mvhd box of an MP4 whose moov box sits near the start (faststart). Null when not found. */
export function mp4Seconds(head: Uint8Array): number | null {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  for (let i = 4; i + 24 <= head.byteLength; i++) {
    if (head[i] !== 0x6d || head[i + 1] !== 0x76 || head[i + 2] !== 0x68 || head[i + 3] !== 0x64) continue; // "mvhd"
    const version = head[i + 4];
    if (version === 1) {
      if (i + 36 > head.byteLength) return null;
      const timescale = view.getUint32(i + 24);
      const duration = Number(view.getBigUint64(i + 28));
      return timescale ? duration / timescale : null;
    }
    const timescale = view.getUint32(i + 16);
    const duration = view.getUint32(i + 20);
    return timescale ? duration / timescale : null;
  }
  return null;
}
