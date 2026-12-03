import { describe, expect, it } from "vitest";
import { classifyHolder, isWhaleCandidate, decimalToRaw, holderTrend, rawForUsdAtPrice, tokenHeadline } from "./token-math";

describe("rawForUsdAtPrice", () => {
  it("converts dollars to raw units", () => {
    expect(rawForUsdAtPrice(1000, 2, 6)).toBe("500000000");
    expect(rawForUsdAtPrice(1_000_000, 0.5, 5)).toBe("200000000000");
  });
  it("returns 0 for unusable prices", () => {
    expect(rawForUsdAtPrice(100, 0, 6)).toBe("0");
    expect(rawForUsdAtPrice(100, Number.NaN, 6)).toBe("0");
  });
});

describe("decimalToRaw", () => {
  it("does exact string math", () => {
    expect(decimalToRaw("9147095173273.732", 5)).toBe("914709517327373200");
    expect(decimalToRaw("1.1234567", 6)).toBe("1123456");
    expect(decimalToRaw("42", 2)).toBe("4200");
  });
  it("rejects anything that is not a plain positive decimal", () => {
    expect(decimalToRaw("1e9", 6)).toBe("0");
    expect(decimalToRaw("minus", 6)).toBe("0");
  });
});

describe("holderTrend", () => {
  it("compares the last point to the first", () => {
    const t = holderTrend([
      ["2026-11-03T00:00:00.000Z", 1000],
      ["2026-11-20T00:00:00.000Z", 1100],
      ["2026-12-03T00:00:00.000Z", 900],
    ]);
    expect(t).toEqual({ now: 900, then: 1000, changePct: -0.1, days: 30 });
  });
  it("needs two points", () => {
    expect(holderTrend([["2026-12-03T00:00:00.000Z", 5]])).toBeNull();
  });
});

describe("classifyHolder", () => {
  it("treats System-owned and on-curve missing accounts as wallets", () => {
    expect(classifyHolder("11111111111111111111111111111111", true, true)).toBe("wallet");
    expect(classifyHolder(null, false, true)).toBe("wallet");
  });
  it("treats program-owned accounts and off-curve PDAs as programs", () => {
    expect(classifyHolder("675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8", true, false)).toBe("program");
    expect(classifyHolder(null, false, false)).toBe("program");
  });
});

describe("tokenHeadline", () => {
  const fmt = (n: number) => `$${n}`;
  it("covers the three cases", () => {
    expect(tokenHeadline("BONK", { okUsd: 1_000_000, capped: true }, fmt)).toBe("You could sell over $1000000 of BONK at once and keep 95%.");
    expect(tokenHeadline("X", { okUsd: 5000, capped: false }, fmt)).toBe("The ice under X holds about $5000 at once.");
    expect(tokenHeadline("Y", { okUsd: null, capped: false }, fmt)).toBe("There is almost no clean exit for Y.");
  });
});

describe("isWhaleCandidate", () => {
  it("skips programs and pool, lock or burn labels", () => {
    expect(isWhaleCandidate({ kind: "wallet", label: null })).toBe(true);
    expect(isWhaleCandidate({ kind: "wallet", label: "Wallet 3" })).toBe(true);
    expect(isWhaleCandidate({ kind: "wallet", label: "LP" })).toBe(false);
    expect(isWhaleCandidate({ kind: "wallet", label: "Team vesting" })).toBe(false);
    expect(isWhaleCandidate({ kind: "program", label: null })).toBe(false);
  });
});
