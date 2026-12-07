import { describe, it, expect } from "vitest";
import { sumDecimals, isZero } from "../src/journal/decimal";
import { checkLocally, idempotencyKey, toPostRequest, type JournalBatch, type JournalLine } from "../src/journal/journal";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const batch = (o: Partial<JournalBatch> = {}): JournalBatch => ({
  id: U(1), company_id: U(2), document_type: "JOURNAL", document_date: "2026-12-01", posting_date: "2026-12-01",
  transaction_currency: "DKK", status: "OPEN", content_version: 3, ...o,
});
const line = (ref: string, pos: number, amount: string, o: Partial<JournalLine> = {}): JournalLine => ({
  line_ref: ref, position: pos, account_id: U(10 + pos), amount_tc: amount, ...o,
});

describe("decimal", () => {
  it("sums exactly where floats fail", () => {
    expect(sumDecimals(["0.1", "0.2", "-0.3"])).toBe("0");
    expect(isZero(sumDecimals(["0.1", "0.2", "-0.3"]))).toBe(true);
  });
  it("handles mixed scales and signs", () => {
    expect(sumDecimals(["100", "-99.995"])).toBe("0.005");
    expect(sumDecimals(["-1.50", "0.25"])).toBe("-1.25");
    expect(sumDecimals(["123456789012345678901234567890.12", "-0.12"])).toBe("123456789012345678901234567890");
  });
});

describe("checkLocally", () => {
  it("accepts a balanced journal", () => {
    expect(checkLocally(batch(), [line("1", 1, "1000.00"), line("2", 2, "-1000.00")])).toEqual([]);
  });
  it("reports the imbalance", () => {
    const i = checkLocally(batch(), [line("1", 1, "1000.00"), line("2", 2, "-999.99")]);
    expect(i.map((x) => x.code)).toContain("UNBALANCED");
  });
  it("requires a partner on AR/AP types, not on JOURNAL", () => {
    const ls = [line("1", 1, "10"), line("2", 2, "-10")];
    expect(checkLocally(batch({ document_type: "AR_INVOICE" }), ls).some((x) => x.field === "partner_id")).toBe(true);
    expect(checkLocally(batch({ document_type: "AR_INVOICE", partner_id: U(5) }), ls)).toEqual([]);
  });
  it("rejects duplicate line_ref, bad decimals, posted batches and one-line batches", () => {
    const codes = (b: JournalBatch, ls: JournalLine[]) => checkLocally(b, ls).map((x) => x.code);
    expect(codes(batch(), [line("1", 1, "5"), line("1", 2, "-5")])).toContain("DUPLICATE_REF");
    expect(codes(batch(), [line("1", 1, "1e3"), line("2", 2, "-5")])).toContain("DECIMAL");
    expect(codes(batch({ status: "POSTED" }), [line("1", 1, "5"), line("2", 2, "-5")])).toContain("NOT_OPEN");
    expect(codes(batch(), [line("1", 1, "0")])).toContain("TOO_FEW");
  });
});

describe("idempotencyKey", () => {
  it("is stable per content version, changes on edit, and fits 100 characters", () => {
    const b = batch();
    expect(idempotencyKey(b)).toBe(idempotencyKey({ ...b }));
    expect(idempotencyKey({ ...b, content_version: 4 })).not.toBe(idempotencyKey(b));
    expect(idempotencyKey(b).length).toBeLessThanOrEqual(100);
  });
});

describe("toPostRequest", () => {
  it("orders lines, keeps amounts as strings and omits null optionals", () => {
    const r = toPostRequest(batch({ header_text: null, partner_id: null }), [
      line("b", 2, "-10.50"), line("a", 1, "10.50", { line_text: "x", tax_code_id: null }),
    ]);
    expect(r.lines.map((l) => l.line_ref)).toEqual(["a", "b"]);
    expect(r.lines[0].amount_tc).toBe("10.50");
    expect(r.lines[0].line_text).toBe("x");
    expect("tax_code_id" in r.lines[0]).toBe(false);
    expect("header_text" in r).toBe(false);
    expect("partner_id" in r).toBe(false);
    expect(r.company_id).toBe(U(2));
  });
});
