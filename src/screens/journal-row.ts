import { isDecimal, isZero } from "../journal/decimal";
import type { Selected } from "../journal/dimensions";

/** One line of the journal editor, as typed by the user (strings everywhere; amounts are converted when the line is built). */
export interface Row {
  key: string;
  accountText: string;
  account_id: string;
  debit: string;
  credit: string;
  text: string;
  partner_id: string;
  due_date: string;
  // VAT
  tax_code_id: string;
  tax_class_id: string;
  tax_date: string;
  origin_country: string;
  destination_country: string;
  tax_amount: string;
  deductible_tax: string;
  // dimensions: dimension_type_id to dimension_value_id
  dims: Selected;
  open: boolean; // the details panel is shown
}

export const emptyRow = (): Row => ({
  key: crypto.randomUUID(), accountText: "", account_id: "", debit: "", credit: "", text: "", partner_id: "", due_date: "",
  tax_code_id: "", tax_class_id: "", tax_date: "", origin_country: "", destination_country: "", tax_amount: "", deductible_tax: "",
  dims: {}, open: false,
});

/** How many detail fields (VAT and dimensions) have a value, for the badge on the details button. */
export const detailCount = (r: Row): number =>
  [r.tax_code_id, r.tax_class_id, r.tax_date, r.origin_country, r.destination_country, r.tax_amount, r.deductible_tax].filter((v) => v.trim()).length +
  Object.values(r.dims).filter(Boolean).length;

/** An amount typed with a decimal comma or point to the exact decimal string the core takes, or null when empty. */
export const normAmount = (s: string): string | null => (s.trim() ? s.trim().replace(",", ".") : null);

/** An expected or deductible tax amount typed without a sign, given the sign of its base line (debit positive, credit negative), as the core compares them. */
export const withSignOf = (value: string | null, base: string): string | null => {
  if (value === null || !isDecimal(value) || !isDecimal(base)) return value;
  const abs = value.startsWith("-") ? value.slice(1) : value;
  return base.startsWith("-") && !isZero(abs) ? `-${abs}` : abs;
};
