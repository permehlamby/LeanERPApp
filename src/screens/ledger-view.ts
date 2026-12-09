import type { components } from "../core/schema";

export type LedgerLine = components["schemas"]["AccountLedgerLine"];

/** A line with the names the account card shows, so search, filter and sort work on what the user sees. */
export interface LedgerRow {
  line: LedgerLine;
  taxCode: string;
  costCentre: string;
  profitCentre: string;
}

export interface LedgerFilter {
  search: string;
  documentType: string;
  lineType: string;
  taxCode: string;
  costCentre: string;
  profitCentre: string;
  direction: "" | "DEBIT" | "CREDIT";
}
export const EMPTY_FILTER: LedgerFilter = { search: "", documentType: "", lineType: "", taxCode: "", costCentre: "", profitCentre: "", direction: "" };

export const SORT_KEYS = ["date", "document", "type", "text", "tax", "cost", "profit", "amount"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export const SORT_LABEL: Record<SortKey, string> = {
  date: "Dato (kontoens rækkefølge)", document: "Bilagsnummer", type: "Bilagstype", text: "Tekst", tax: "Momskode", cost: "Kostcenter", profit: "Profitcenter", amount: "Beløb (lokal)",
};

/** Sentinel for "no value" in the dimension and VAT filters. */
export const NONE = "__none__";

const num = (s: string | undefined) => Number(s ?? "0");

export function isFiltered(f: LedgerFilter): boolean {
  return (Object.keys(f) as (keyof LedgerFilter)[]).some((k) => f[k] !== "");
}

/** Search is case-insensitive and every word must match somewhere in the line (text, document, type, VAT code, centres, date). */
export function matches(r: LedgerRow, f: LedgerFilter): boolean {
  const l = r.line;
  if (f.documentType && l.document_type !== f.documentType) return false;
  if (f.lineType && l.line_type !== f.lineType) return false;
  if (f.taxCode && (f.taxCode === NONE ? r.taxCode !== "" : r.taxCode !== f.taxCode)) return false;
  if (f.costCentre && (f.costCentre === NONE ? r.costCentre !== "" : r.costCentre !== f.costCentre)) return false;
  if (f.profitCentre && (f.profitCentre === NONE ? r.profitCentre !== "" : r.profitCentre !== f.profitCentre)) return false;
  const lc = num(l.amounts.lc);
  if (f.direction === "DEBIT" && !(lc > 0)) return false;
  if (f.direction === "CREDIT" && !(lc < 0)) return false;
  const words = f.search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const hay = [l.line_text ?? "", l.document_number, l.document_type, l.line_type, r.taxCode, r.costCentre, r.profitCentre, l.posting_date, l.amounts.lc, l.amount_tc].join(" ").toLowerCase();
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

const text = (a: string, b: string) => a.localeCompare(b, "da", { numeric: true, sensitivity: "base" });

/** "date" keeps the order of the core (posting date, document sequence, line), the only order in which the running balance reads correctly. */
export function sortRows(rows: LedgerRow[], key: SortKey, descending: boolean): LedgerRow[] {
  const cmp: Record<SortKey, (a: LedgerRow, b: LedgerRow) => number> = {
    date: (a, b) => a.line.posting_date.localeCompare(b.line.posting_date) || a.line.chain_seq - b.line.chain_seq || a.line.line_no - b.line.line_no,
    document: (a, b) => text(a.line.document_number, b.line.document_number) || a.line.line_no - b.line.line_no,
    type: (a, b) => text(a.line.document_type, b.line.document_type),
    text: (a, b) => text(a.line.line_text ?? "", b.line.line_text ?? ""),
    tax: (a, b) => text(a.taxCode, b.taxCode),
    cost: (a, b) => text(a.costCentre, b.costCentre),
    profit: (a, b) => text(a.profitCentre, b.profitCentre),
    amount: (a, b) => num(a.line.amounts.lc) - num(b.line.amounts.lc),
  };
  const out = [...rows].sort(cmp[key]);
  return descending ? out.reverse() : out;
}

/** The distinct values of one column, for a filter's options. */
export const distinct = (values: string[]): string[] => [...new Set(values.filter(Boolean))].sort(text);
