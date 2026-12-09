import { isDecimal, isZero, percentOf } from "./decimal";

const norm = (s: string) => s.trim().replace(",", ".");

/**
 * Debit and credit inputs of a journal line to the core's signed amount: debit positive, credit negative.
 * Returns null while the line is empty, has an invalid number, a negative input, or both sides filled.
 * Works on strings only, never floats.
 */
export function signedAmount(debit: string, credit: string): string | null {
  const d = norm(debit);
  const c = norm(credit);
  if (d === "" && c === "") return null;
  for (const v of [d, c]) if (v !== "" && (!isDecimal(v) || v.startsWith("-"))) return null;
  const dv = d !== "" && !isZero(d);
  const cv = c !== "" && !isZero(c);
  if (dv && cv) return null;
  if (dv) return d;
  if (cv) return `-${c}`;
  return "0";
}

/** The other way round, for editing a stored line. */
export function splitSigned(amount: string): { debit: string; credit: string } {
  if (!isDecimal(amount) || isZero(amount)) return { debit: "", credit: "" };
  return amount.startsWith("-") ? { debit: "", credit: amount.slice(1) } : { debit: amount, credit: "" };
}

/** Danish display format from an exact decimal string, without floats, always with two decimals (rounded half away from zero, for display only): 1234567.5 becomes 1.234.567,50 */
export function fmtAmount(s: string | null | undefined): string {
  if (s == null || s === "") return "";
  if (!isDecimal(s)) return s;
  const r = percentOf(s, "100", 2);
  const neg = r.startsWith("-");
  const [i, f] = (neg ? r.slice(1) : r).split(".");
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}${grouped}${f ? "," + f : ""}`;
}
