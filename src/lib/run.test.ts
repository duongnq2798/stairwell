import { describe, expect, it } from "vitest";
import { buildIcs, cleanSymbol, ledgerKey, readLedger, stepAmountRaw } from "./run";

describe("stepAmountRaw", () => {
  it("gives the last step the remainder", () => {
    expect(stepAmountRaw("1003", "250", 4, 0)).toBe("250");
    expect(stepAmountRaw("1003", "250", 4, 3)).toBe("253");
    expect(stepAmountRaw("1000", "1000", 1, 0)).toBe("1000");
  });
});

describe("ledger", () => {
  const sig = "5".repeat(88);
  it("keeps well-formed entries only", () => {
    const good = { step: 1, sig, receivedUsdc: 10, quotedUsdc: 10.1, soldRaw: "100", at: "2026-12-03T00:00:00Z", slot: 1 };
    const raw = JSON.stringify([good, { ...good, sig: "<script>" }, { ...good, soldRaw: "1e9" }, null]);
    expect(readLedger(raw)).toEqual([good]);
    expect(readLedger("not json")).toEqual([]);
    expect(readLedger("")).toEqual([]);
  });
  it("keys by token, size and steps", () => {
    expect(ledgerKey("M", "5", 4)).toBe("stairwell:v1:M:5:4");
  });
});

describe("calendar", () => {
  it("writes one event per step, gap apart, with escaped text", () => {
    const ics = buildIcs({
      symbol: "BONK",
      steps: 3,
      gapHours: 1.5,
      start: new Date("2026-12-03T10:00:00Z"),
      stepAmount: "1,000",
      minOutUsd: 9.5,
      url: "https://x/p?a=1",
    });
    expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(3);
    expect(ics).toContain("DTSTART:20261203T100000Z");
    expect(ics).toContain("DTSTART:20261203T113000Z");
    expect(ics).toContain("DTSTART:20261203T130000Z");
    expect(ics).toContain("SUMMARY:Stairwell step 2/3: sell 1\\,000 BONK");
    expect(ics).toContain("\\nToday's quote guaranteed at least $9.50 per step.");
    expect(ics.includes("\r\n")).toBe(true);
  });
  it("cleans symbols", () => {
    expect(cleanSymbol("$WIF")).toBe("$WIF");
    expect(cleanSymbol("BO\nNK<x>")).toBe("BONKx");
  });
});
