/** The optional columns of the journal lines. Account, debit and credit are always shown. The choice is kept per browser. */
export interface ColumnDef {
  id: string;
  label: string;
}

export const COLUMNS: readonly ColumnDef[] = [
  { id: "text", label: "Tekst" },
  { id: "partner", label: "Partner" },
  { id: "due", label: "Forfald" },
  { id: "tax_code", label: "Momskode" },
  { id: "tax_class", label: "Momsklasse" },
  { id: "tax_date", label: "Momsdato" },
  { id: "origin", label: "Oprindelsesland" },
  { id: "destination", label: "Bestemmelsesland" },
  { id: "tax_amount", label: "Forventet moms" },
  { id: "deductible", label: "Fradragsberettiget moms" },
  { id: "dim:COST_CENTER", label: "Kostcenter" },
  { id: "dim:PROFIT_CENTER", label: "Profitcenter" },
  { id: "dim:PROJECT", label: "Projekt" },
  { id: "dim:BUSINESS_UNIT", label: "Forretningsenhed" },
];

export const DEFAULT_COLUMNS: readonly string[] = ["text", "partner", "due", "tax_code", "dim:COST_CENTER", "dim:PROFIT_CENTER"];

const KEY = "finance-ui.journal-columns";
const KNOWN = new Set(COLUMNS.map((c) => c.id));

/** The saved choice, or the default when nothing valid is saved. Unknown ids (from an older version) are dropped. */
export function parseColumns(raw: string | null): string[] {
  if (!raw) return [...DEFAULT_COLUMNS];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [...DEFAULT_COLUMNS];
    return v.filter((x): x is string => typeof x === "string" && KNOWN.has(x));
  } catch {
    return [...DEFAULT_COLUMNS];
  }
}

export const loadColumns = (): string[] => {
  try { return parseColumns(localStorage.getItem(KEY)); } catch { return [...DEFAULT_COLUMNS]; }
};
export const saveColumns = (ids: string[]): void => {
  try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* storage unavailable: the choice lasts for the session only */ }
};

/** The columns to show, in catalogue order. Partner and due date are forced on when an account on the document needs them, so a required field is never hidden. */
export function visibleColumns(chosen: readonly string[], needsOpenItem: boolean): ColumnDef[] {
  const on = new Set(chosen);
  if (needsOpenItem) { on.add("partner"); on.add("due"); }
  return COLUMNS.filter((c) => on.has(c.id));
}

export const toggleColumn = (chosen: readonly string[], id: string): string[] =>
  chosen.includes(id) ? chosen.filter((c) => c !== id) : [...chosen, id];
