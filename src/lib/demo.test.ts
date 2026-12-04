import { closeSync, existsSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO, clock, mp4Seconds, spokenLength } from "./demo";

const publicDir = join(__dirname, "..", "..", "public");

function head(file: string, bytes: number): Uint8Array {
  const buf = new Uint8Array(bytes);
  const fd = openSync(file, "r");
  try {
    const n = readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

describe("clock", () => {
  it("writes minutes and two-digit seconds", () => {
    expect(clock(176.32)).toBe("2:56");
    expect(clock(65)).toBe("1:05");
    expect(clock(59.9)).toBe("0:59");
    expect(clock(-3)).toBe("0:00");
  });
});

describe("spokenLength", () => {
  it("says the length in words", () => {
    expect(spokenLength(176)).toBe("2 minutes 56 seconds");
    expect(spokenLength(61)).toBe("1 minute 1 second");
    expect(spokenLength(120)).toBe("2 minutes");
    expect(spokenLength(0)).toBe("0 seconds");
  });
});

describe("mp4Seconds", () => {
  it("reads a version 0 mvhd box", () => {
    const b = new Uint8Array(40);
    const v = new DataView(b.buffer);
    v.setUint32(0, 108);
    b.set([0x6d, 0x76, 0x68, 0x64], 4); // mvhd
    v.setUint32(20, 1000); // timescale
    v.setUint32(24, 176320); // duration
    expect(mp4Seconds(b)).toBeCloseTo(176.32, 5);
  });

  it("returns null without an mvhd box", () => {
    expect(mp4Seconds(new Uint8Array(64))).toBeNull();
  });
});

describe("demo video files", () => {
  it("shows the real length of public/demo.mp4", () => {
    const file = join(publicDir, "demo.mp4");
    const seconds = mp4Seconds(head(file, 1 << 20));
    expect(seconds).not.toBeNull();
    expect(clock(seconds!)).toBe(clock(DEMO.seconds));
  });

  it("has a poster next to it", () => {
    expect(existsSync(join(publicDir, "demo-poster.jpg"))).toBe(true);
  });
});
