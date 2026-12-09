import { isDecimal, percentOf } from "./decimal";

/** A version of a VAT code as the core lists it (tax-code-versions:list). Read-only context for the preview. */
export interface TaxCodeVersion {
  tax_code_id: string;
  valid_from: string;
  valid_to?: string | null;
  rate: number | string;
  vat_account_id: string;
  reverse_charge?: boolean;
  reverse_charge_account_id?: string | null;
  deductible_pct?: number | string;
  deduction_cap?: string;
}

export interface PreviewLine {
  /** The base line (index in the lines that are posted) the VAT belongs to. */
  baseIndex: number;
  account_id: string;
  amount: string; // signed like the base: debit positive, credit negative
  rate: string;
  reverseCharge: boolean;
}
export interface TaxPreview {
  lines: PreviewLine[];
  /** True when a taxed line is left out or only partly counted (code chosen by rules, partial deduction): the difference is then indicative. */
  incomplete: boolean;
}

/** The version in force at a date: the latest one that has started and not ended. */
export function versionAt(versions: TaxCodeVersion[], taxCodeId: string, date: string): TaxCodeVersion | undefined {
  return versions
    .filter((v) => v.tax_code_id === taxCodeId && v.valid_from <= date && (!v.valid_to || v.valid_to >= date))
    .sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0];
}

/**
 * What the core will add as VAT lines, estimated from the code of each line: base x rate, rounded to `scale`. The core stays the authority (its rounding
 * mode, the deductible share and the rules for a line without a code are not repeated here); the preview only makes the difference of the document readable.
 */
export function previewTax(
  lines: { amount_tc: string; tax_code_id?: string | null; taxedWithoutCode: boolean }[], versions: TaxCodeVersion[], postingDate: string, scale = 2,
): TaxPreview {
  const out: PreviewLine[] = [];
  let incomplete = false;
  lines.forEach((l, baseIndex) => {
    if (!l.tax_code_id) { if (l.taxedWithoutCode) incomplete = true; return; }
    if (!isDecimal(l.amount_tc)) return;
    const v = versionAt(versions, l.tax_code_id, postingDate);
    if (!v) { incomplete = true; return; }
    const rate = String(v.rate);
    const tax = percentOf(l.amount_tc, rate, scale);
    if (v.reverse_charge && v.reverse_charge_account_id) {
      out.push({ baseIndex, account_id: v.vat_account_id, amount: tax, rate, reverseCharge: true });
      out.push({ baseIndex, account_id: v.reverse_charge_account_id, amount: tax.startsWith("-") ? tax.slice(1) : `-${tax}`, rate, reverseCharge: true });
      return;
    }
    if ((v.deductible_pct != null && Number(v.deductible_pct) < 100) || v.deduction_cap === "SUPPLIED_AMOUNT") incomplete = true;
    out.push({ baseIndex, account_id: v.vat_account_id, amount: tax, rate, reverseCharge: false });
  });
  return { lines: out, incomplete };
}
