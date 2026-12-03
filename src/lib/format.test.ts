import { describe, expect, it } from "vitest";
import { centsOfDollar } from "./format";

describe("centsOfDollar", () => {
  it("says a loss as cents of every dollar", () => {
    expect(centsOfDollar(0.632)).toBe("63 cents of every dollar");
    expect(centsOfDollar(0.01)).toBe("1 cent of every dollar");
    expect(centsOfDollar(0.005)).toBe("0.5 cents of every dollar");
    expect(centsOfDollar(0.0004)).toBe("less than a tenth of a cent per dollar");
  });
});
