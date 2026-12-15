import { isDecimal, isZero, sumDecimals } from "../journal/decimal";

/** An open item as the clearing sees it. remaining is signed in transaction currency: debit (invoice) positive, credit (payment) negative. */
export interface ClearCandidate {
  key: string;
  document_id: string;
  line_no: number;
  remaining: string;
  currency: string;
  /** Sort key for the automatic allocation: oldest due date first. */
  order: string;
}

const neg = (s: string) => (s.startsWith("-") ? s.slice(1) : s === "0" ? s : `-${s}`);
const sign = (s: string) => (isZero(s) ? 0 : s.startsWith("-") ? -1 : 1);
/** -1, 0 or 1 */
export const compareDecimals = (a: string, b: string) => sign(sumDecimals([a, neg(b)]));

/**
 * Allocates the selected items against each other so that the debit side and the credit side clear the same amount: the smaller side clears in full,
 * the larger side from the oldest item until the amount is used up (a partial clearing of the last item). Returns signed amounts by key; items that get nothing are left out.
 */
export function autoAllocate(items: ClearCandidate[]): Record<string, string> {
  const debits = items.filter((i) => sign(i.remaining) > 0).sort((a, b) => a.order.localeCompare(b.order));
  const credits = items.filter((i) => sign(i.remaining) < 0).sort((a, b) => a.order.localeCompare(b.order));
  const sumD = sumDecimals(debits.map((i) => i.remaining));
  const sumC = sumDecimals(credits.map((i) => neg(i.remaining))); // positive
  const target = compareDecimals(sumD, sumC) <= 0 ? sumD : sumC;
  const out: Record<string, string> = {};
  const fill = (side: ClearCandidate[], positive: boolean) => {
    let left = target;
    for (const i of side) {
      if (isZero(left)) break;
      const rem = positive ? i.remaining : neg(i.remaining);
      const take = compareDecimals(rem, left) <= 0 ? rem : left;
      out[i.key] = positive ? take : neg(take);
      left = sumDecimals([left, neg(take)]);
    }
  };
  fill(debits, true);
  fill(credits, false);
  return out;
}

export interface ClearingCheck {
  ok: boolean;
  /** Sum of the amounts: zero when the clearing balances. */
  sum: string;
  /** Problems by key, in Danish for the screen. */
  problems: Record<string, string>;
  message?: string;
}

/** Local check of the entered amounts. The core checks again; this only spares a round trip. */
export function checkClearing(items: ClearCandidate[], amounts: Record<string, string>): ClearingCheck {
  const problems: Record<string, string> = {};
  const used: ClearCandidate[] = [];
  for (const i of items) {
    const raw = (amounts[i.key] ?? "").trim().replace(",", ".");
    if (raw === "") continue;
    if (!isDecimal(raw)) { problems[i.key] = "Ugyldigt beløb"; continue; }
    if (isZero(raw)) continue;
    if (sign(raw) !== sign(i.remaining)) { problems[i.key] = "Beløbet skal have samme fortegn som posten"; continue; }
    if (compareDecimals(raw.startsWith("-") ? raw.slice(1) : raw, i.remaining.startsWith("-") ? i.remaining.slice(1) : i.remaining) > 0) { problems[i.key] = "Mere end det åbne beløb"; continue; }
    used.push(i);
  }
  const currencies = new Set(used.map((i) => i.currency));
  const sum = sumDecimals(used.map((i) => amounts[i.key].trim().replace(",", ".")).concat("0"));
  if (Object.keys(problems).length) return { ok: false, sum, problems, message: "Ret beløbene markeret i listen." };
  if (used.length < 2) return { ok: false, sum, problems, message: "Vælg mindst to poster, en betaling og en eller flere fakturaer." };
  if (!used.some((i) => sign(i.remaining) > 0) || !used.some((i) => sign(i.remaining) < 0)) return { ok: false, sum, problems, message: "Der skal være både en debet- og en kreditpost." };
  if (currencies.size > 1) return { ok: false, sum, problems, message: "Posterne er i forskellige valutaer; udlign dem hver for sig." };
  if (!isZero(sum)) return { ok: false, sum, problems, message: "Beløbene går ikke i nul." };
  return { ok: true, sum, problems };
}

/** The items[] of clearings:post from the entered amounts, in the order of the list. */
export function toClearingItems(items: ClearCandidate[], amounts: Record<string, string>) {
  return items
    .filter((i) => { const v = (amounts[i.key] ?? "").trim(); return v !== "" && !isZero(v.replace(",", ".")); })
    .map((i) => ({ document_id: i.document_id, line_no: i.line_no, cleared_amount_tc: amounts[i.key].trim().replace(",", ".") }));
}
