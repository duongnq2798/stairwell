import { describe, expect, it } from "vitest";
import { tokenDelta, type TokenBal } from "./receipt";

const OWNER = "Owner1111111111111111111111111111111111111";
const MINT = "Mint11111111111111111111111111111111111111";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const bal = (mint: string, amount: string, decimals: number, owner = OWNER): TokenBal => ({
  owner,
  mint,
  uiTokenAmount: { uiAmount: null, amount, decimals },
});

describe("tokenDelta", () => {
  it("reads what was sold and what was received", () => {
    const pre = [bal(MINT, "5000000", 6), bal(USDC, "1000000", 6)];
    const post = [bal(MINT, "1000000", 6), bal(USDC, "3500000", 6)];
    expect(tokenDelta(pre, post, OWNER, MINT)).toBeCloseTo(-4);
    expect(tokenDelta(pre, post, OWNER, USDC)).toBeCloseTo(2.5);
  });

  it("counts a USDC account created inside the swap", () => {
    expect(tokenDelta([], [bal(USDC, "7250000", 6)], OWNER, USDC)).toBeCloseTo(7.25);
  });

  it("ignores other owners (pool vaults) and says null when the owner never touched the mint", () => {
    const pre = [bal(USDC, "900000000", 6, "Vault")];
    const post = [bal(USDC, "800000000", 6, "Vault")];
    expect(tokenDelta(pre, post, OWNER, USDC)).toBeNull();
  });
});
