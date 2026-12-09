import { describe, it, expect } from "vitest";
import { EMPTY_FILTER, NONE, distinct, isFiltered, matches, sortRows, type LedgerRow } from "../src/screens/ledger-view";

const row = (no: number, over: Partial<LedgerRow> & { text?: string; lc?: string; date?: string; seq?: number; docType?: string } = {}): LedgerRow => ({
  line: {
    document_id: "d" + no, document_number: "JRN-" + no, document_type: over.docType ?? "GL_JOURNAL", chain_seq: over.seq ?? no, line_no: 1, posting_date: over.date ?? "2026-01-0" + no,
    line_type: "BASE", line_text: over.text ?? null, amount_tc: over.lc ?? "100.00", currency_tc: "DKK", amounts: { lc: over.lc ?? "100.00" }, running_balance: { lc: "0" },
  } as LedgerRow["line"],
  taxCode: over.taxCode ?? "", costCentre: over.costCentre ?? "", profitCentre: over.profitCentre ?? "",
});

describe("account card search, filter and sort", () => {
  const rows = [
    row(1, { text: "Husleje januar", taxCode: "I25", costCentre: "K100", profitCentre: "P1", lc: "5000.00" }),
    row(2, { text: "Kontorartikler", taxCode: "I25", costCentre: "K200", lc: "250.00" }),
    row(3, { text: "Salg", lc: "-900.00", docType: "AR_INVOICE", profitCentre: "P2" }),
  ];
  it("searches every word across text, document, VAT code and centres", () => {
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, search: "husleje k100" }))).toHaveLength(1);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, search: "I25" }))).toHaveLength(2);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, search: "jrn-3" }))).toHaveLength(1);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, search: "findes ikke" }))).toHaveLength(0);
  });
  it("filters on VAT code, centres (including none), direction and document type", () => {
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, taxCode: "I25" }))).toHaveLength(2);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, taxCode: NONE }))).toHaveLength(1);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, costCentre: NONE }))).toHaveLength(1);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, profitCentre: "P2" }))).toHaveLength(1);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, direction: "CREDIT" }))).toHaveLength(1);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, direction: "DEBIT" }))).toHaveLength(2);
    expect(rows.filter((r) => matches(r, { ...EMPTY_FILTER, documentType: "AR_INVOICE" }))).toHaveLength(1);
  });
  it("sorts by amount and text, either way, and by date in the order of the core", () => {
    expect(sortRows(rows, "amount", false).map((r) => r.line.document_number)).toEqual(["JRN-3", "JRN-2", "JRN-1"]);
    expect(sortRows(rows, "amount", true).map((r) => r.line.document_number)).toEqual(["JRN-1", "JRN-2", "JRN-3"]);
    expect(sortRows(rows, "text", false).map((r) => r.line.line_text)).toEqual(["Husleje januar", "Kontorartikler", "Salg"]);
    expect(sortRows([rows[2], rows[0], rows[1]], "date", false).map((r) => r.line.document_number)).toEqual(["JRN-1", "JRN-2", "JRN-3"]);
  });
  it("lists distinct option values and knows when a filter is on", () => {
    expect(distinct(["b", "a", "", "b"])).toEqual(["a", "b"]);
    expect(isFiltered(EMPTY_FILTER)).toBe(false);
    expect(isFiltered({ ...EMPTY_FILTER, search: "x" })).toBe(true);
  });
});
