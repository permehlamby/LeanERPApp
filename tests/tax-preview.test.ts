import { describe, it, expect } from "vitest";
import { percentOf, sumDecimals } from "../src/journal/decimal";
import { previewTax, versionAt, type TaxCodeVersion } from "../src/journal/tax-preview";

const v = (o: Partial<TaxCodeVersion> = {}): TaxCodeVersion => ({ tax_code_id: "S01", valid_from: "2000-01-01", rate: 25, vat_account_id: "vat", ...o });

describe("percentOf", () => {
  it("is exact and rounds half away from zero", () => {
    expect(percentOf("1600", "25")).toBe("400.00");
    expect(percentOf("-1600", "25")).toBe("-400.00");
    expect(percentOf("0.10", "25")).toBe("0.03");   // 0.025 rounds up
    expect(percentOf("-0.10", "25")).toBe("-0.03");
    expect(percentOf("100", "6.5", 2)).toBe("6.50");
  });
});

describe("previewTax", () => {
  it("makes the difference of a taxed document readable", () => {
    const p = previewTax([{ amount_tc: "-1600", tax_code_id: "S01", taxedWithoutCode: false }, { amount_tc: "2000", tax_code_id: null, taxedWithoutCode: false }], [v()], "2026-12-09");
    expect(p.lines).toHaveLength(1);
    expect(p.incomplete).toBe(false);
    expect(sumDecimals(["-1600", "2000", ...p.lines.map((l) => l.amount)])).toBe("0");
  });
  it("is incomplete without a code, without a version, or with partial deduction", () => {
    expect(previewTax([{ amount_tc: "100", tax_code_id: null, taxedWithoutCode: true }], [v()], "2026-12-09").incomplete).toBe(true);
    expect(previewTax([{ amount_tc: "100", tax_code_id: "S01", taxedWithoutCode: false }], [], "2026-12-09").incomplete).toBe(true);
    expect(previewTax([{ amount_tc: "100", tax_code_id: "S01", taxedWithoutCode: false }], [v({ deductible_pct: 50 })], "2026-12-09").incomplete).toBe(true);
  });
  it("nets a reverse-charge pair to zero and takes the version in force at the date", () => {
    const rc = previewTax([{ amount_tc: "100", tax_code_id: "S01", taxedWithoutCode: false }], [v({ reverse_charge: true, reverse_charge_account_id: "rc" })], "2026-12-09");
    expect(sumDecimals(rc.lines.map((l) => l.amount))).toBe("0");
    expect(versionAt([v({ valid_to: "2025-12-31", rate: 20 }), v({ valid_from: "2026-01-01" })], "S01", "2026-12-09")?.rate).toBe(25);
  });
});
