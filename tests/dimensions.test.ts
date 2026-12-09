import { describe, it, expect } from "vitest";
import { fromLineDimensions, toLineDimensions } from "../src/journal/dimensions";
import { checkLocally, isTaxedLine, toPostRequest, type JournalBatch, type JournalLine } from "../src/journal/journal";
import { detailCount, emptyRow, normAmount } from "../src/screens/journal-row";
import type { DimensionType } from "../src/app/types";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const types: DimensionType[] = [
  { dimension_type_id: U(1), type_code: "CC", kind: "STANDARD", standard_role: "COST_CENTER" },
  { dimension_type_id: U(2), type_code: "PRJ", kind: "STANDARD", standard_role: "PROJECT" },
  { dimension_type_id: U(3), type_code: "REGION", kind: "FREE" },
];

describe("dimensions", () => {
  it("maps standard types to typed columns and free types to the free list", () => {
    const d = toLineDimensions({ [U(1)]: U(11), [U(3)]: U(33), [U(2)]: "" }, types);
    expect(d).toEqual({ cost_center_id: U(11), free: [{ dimension_type_id: U(3), dimension_value_id: U(33) }] });
  });
  it("is null when nothing is chosen, and round-trips", () => {
    expect(toLineDimensions({}, types)).toBeNull();
    const sel = { [U(1)]: U(11), [U(2)]: U(22), [U(3)]: U(33) };
    expect(fromLineDimensions(toLineDimensions(sel, types), types)).toEqual(sel);
    expect(fromLineDimensions(null, types)).toEqual({});
  });
});

describe("VAT on lines", () => {
  const batch: JournalBatch = {
    id: U(9), company_id: U(8), document_type: "JOURNAL", document_date: "2026-12-01", posting_date: "2026-12-01",
    transaction_currency: "DKK", status: "OPEN", content_version: 1,
  };
  const lines: JournalLine[] = [
    { line_ref: "1", position: 1, account_id: U(21), amount_tc: "125.00" },
    { line_ref: "2", position: 2, account_id: U(22), amount_tc: "-100.00", tax_code_id: U(5) },
  ];

  it("a line is taxed with a code, or on a MANDATORY account (the core's own test)", () => {
    expect(isTaxedLine({ tax_code_id: U(5) }, "OPTIONAL")).toBe(true);
    expect(isTaxedLine({ tax_code_id: null }, "MANDATORY")).toBe(true);
    expect(isTaxedLine({ tax_code_id: null }, "OPTIONAL")).toBe(false);
    expect(isTaxedLine({ tax_code_id: null }, undefined)).toBe(false);
  });
  it("does not demand zero balance when the core generates VAT lines", () => {
    expect(checkLocally(batch, lines).map((i) => i.code)).toContain("UNBALANCED");
    expect(checkLocally(batch, lines, { taxIsGenerated: true }).map((i) => i.code)).not.toContain("UNBALANCED");
  });
  it("sends tax fields, dimensions and the open item to the core and leaves out empty ones", () => {
    const l: JournalLine = { ...lines[1], tax_amount_tc: "-25.00", dimensions: { cost_center_id: U(11) }, open_item: { partner_id: null, due_date: "2026-12-31" }, tax_date: null };
    const r = toPostRequest(batch, [lines[0], l]);
    expect(r.lines[1]).toMatchObject({ tax_code_id: U(5), tax_amount_tc: "-25.00", dimensions: { cost_center_id: U(11) }, open_item: { partner_id: null, due_date: "2026-12-31" } });
    expect("tax_date" in r.lines[1]).toBe(false);
  });
});

describe("row helpers", () => {
  it("counts filled details and normalises decimal commas", () => {
    expect(detailCount(emptyRow())).toBe(0);
    expect(detailCount({ ...emptyRow(), tax_code_id: U(5), dims: { [U(1)]: U(11), [U(2)]: "" } })).toBe(2);
    expect(normAmount(" 12,50 ")).toBe("12.50");
    expect(normAmount("  ")).toBeNull();
  });
});

describe("tax amount sign", () => {
  it("takes the sign of the base line, however the user typed it", async () => {
    const { withSignOf } = await import("../src/screens/journal-row");
    expect(withSignOf("400", "-1600")).toBe("-400");
    expect(withSignOf("-400", "-1600")).toBe("-400");
    expect(withSignOf("400", "1600")).toBe("400");
    expect(withSignOf("-400", "1600")).toBe("400");
    expect(withSignOf(null, "-1600")).toBeNull();
  });
});
