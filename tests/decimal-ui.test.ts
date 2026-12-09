import { describe, it, expect } from "vitest";
import { fmtAmount, signedAmount, splitSigned } from "../src/journal/decimal-ui";

describe("signedAmount", () => {
  it("debit is positive, credit is negative, as exact strings", () => {
    expect(signedAmount("100.50", "")).toBe("100.50");
    expect(signedAmount("", "100.50")).toBe("-100.50");
    expect(signedAmount("", "0,25")).toBe("-0.25");
  });
  it("is null for empty, invalid, negative or two-sided input", () => {
    expect(signedAmount("", "")).toBeNull();
    expect(signedAmount("abc", "")).toBeNull();
    expect(signedAmount("-5", "")).toBeNull();
    expect(signedAmount("5", "5")).toBeNull();
  });
  it("lets a zero on one side be ignored when the other side is filled", () => {
    expect(signedAmount("0", "7")).toBe("-7");
    expect(signedAmount("0", "")).toBe("0");
  });
});

describe("splitSigned", () => {
  it("round-trips", () => {
    expect(splitSigned("12.30")).toEqual({ debit: "12.30", credit: "" });
    expect(splitSigned("-12.30")).toEqual({ debit: "", credit: "12.30" });
    expect(splitSigned("0")).toEqual({ debit: "", credit: "" });
  });
});

describe("fmtAmount", () => {
  it("groups with dots and uses a decimal comma, without floats", () => {
    expect(fmtAmount("1234567.5")).toBe("1.234.567,50");
    expect(fmtAmount("-1000")).toBe("-1.000,00");
    expect(fmtAmount("123456789012345678901234.12")).toBe("123.456.789.012.345.678.901.234,12");
    expect(fmtAmount("0")).toBe("0,00");
    expect(fmtAmount("12.3456")).toBe("12,35");
    expect(fmtAmount("-0.004")).toBe("0,00");
    expect(fmtAmount(null)).toBe("");
  });
});
