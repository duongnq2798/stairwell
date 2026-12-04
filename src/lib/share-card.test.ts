import { describe, expect, it, vi } from "vitest";
import { cardFigures, cardMoney, cardStamp, withTimeout } from "./share-card";
import type { PlanOption } from "./types";

const opt = (slices: number, proceedsUsd: number | null) => ({ slices, proceedsUsd }) as PlanOption;
const ex = { symbol: "BONK", usd: 250_000 };
const at = "2026-12-04T13:05:41.000Z";
const stairs = { kind: "stairs", title: "", detail: "" } as const;

describe("cardFigures", () => {
  it("takes the jump and the picked stairs from the plan", () => {
    const plan = { options: [opt(1, 88_640), opt(8, 230_000), opt(16, 246_300)], pick: 16, generatedAt: at, verdict: stairs };
    expect(cardFigures(plan, ex)).toEqual({ symbol: "BONK", sizeUsd: 250_000, jumpUsd: 88_640, stairsUsd: 246_300, steps: 16, at });
  });

  it("shows no numbers when a quote is missing", () => {
    expect(cardFigures({ options: [opt(1, null), opt(16, 246_300)], pick: 16, generatedAt: at, verdict: stairs }, ex)).toBeNull();
    expect(cardFigures({ options: [opt(1, 88_640), opt(16, null)], pick: 16, generatedAt: at, verdict: stairs }, ex)).toBeNull();
    expect(cardFigures({ options: [opt(16, 246_300)], pick: 16, generatedAt: at, verdict: stairs }, ex)).toBeNull();
  });

  it("shows no numbers when there is no stairs pick or the stairs don't pay more", () => {
    expect(cardFigures({ options: [opt(1, 88_640), opt(16, 246_300)], pick: null, generatedAt: at, verdict: stairs }, ex)).toBeNull();
    expect(cardFigures({ options: [opt(1, 249_000), opt(2, 248_000)], pick: 2, generatedAt: at, verdict: stairs }, ex)).toBeNull();
    expect(cardFigures({ options: [opt(1, 1)], pick: 1, generatedAt: at, verdict: stairs }, ex)).toBeNull();
  });

  it("shows no numbers unless the plan's own verdict is the stairs", () => {
    const options = [opt(1, 88_640), opt(16, 246_300)];
    for (const kind of ["close", "jump", "no-jump", "no-route"] as const) {
      expect(cardFigures({ options, pick: 16, generatedAt: at, verdict: { kind, title: "", detail: "" } }, ex)).toBeNull();
    }
  });

  it("shows no numbers without a valid quote time", () => {
    expect(cardFigures({ options: [opt(1, 88_640), opt(16, 246_300)], pick: 16, generatedAt: "nope", verdict: stairs }, ex)).toBeNull();
  });
});

describe("cardMoney", () => {
  it("rounds to what reads at thumbnail size", () => {
    expect(cardMoney(88_640)).toBe("$89k");
    expect(cardMoney(246_300)).toBe("$246k");
    expect(cardMoney(250_000)).toBe("$250k");
    expect(cardMoney(8_940)).toBe("$8.9k");
    expect(cardMoney(950.4)).toBe("$950");
    expect(cardMoney(1_000_000)).toBe("$1.0M");
    expect(cardMoney(1_234_567)).toBe("$1.2M");
    expect(cardMoney(12_400_000)).toBe("$12M");
  });

  it("never prints $1000k or $10.0k", () => {
    expect(cardMoney(999_700)).toBe("$1.0M");
    expect(cardMoney(9_970)).toBe("$10k");
  });

  it("refuses nonsense", () => {
    expect(cardMoney(Number.NaN)).toBe("n/a");
    expect(cardMoney(-5)).toBe("n/a");
  });
});

describe("cardStamp", () => {
  it("dates the quotes in UTC", () => {
    expect(cardStamp(at)).toBe("4 Dec 2026, 13:05 UTC");
    expect(cardStamp("2026-12-15T23:59:00Z")).toBe("15 Dec 2026, 23:59 UTC");
    expect(cardStamp("bad")).toBe("");
  });

  it("can drop the year to keep the card short", () => {
    expect(cardStamp(at, { year: false })).toBe("4 Dec, 13:05 UTC");
    expect(cardStamp("bad", { year: false })).toBe("");
  });
});

describe("withTimeout", () => {
  it("passes a fast result through", async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
  });

  it("rejects a slow one so the card falls back", async () => {
    vi.useFakeTimers();
    const slow = new Promise<number>(() => {});
    const raced = withTimeout(slow, 8_000);
    vi.advanceTimersByTime(8_001);
    await expect(raced).rejects.toThrow("timed out after 8000 ms");
    vi.useRealTimers();
  });

  it("passes a failure through", async () => {
    await expect(withTimeout(Promise.reject(new Error("no route")), 50)).rejects.toThrow("no route");
  });
});
