// Exact decimal arithmetic on strings. Amounts never pass through JS floats.
const RE = /^-?[0-9]+(\.[0-9]+)?$/;

export const isDecimal = (s: string): boolean => RE.test(s);

/** Scale of a decimal string (digits after the point). */
export const scaleOf = (s: string): number => (s.includes(".") ? s.length - s.indexOf(".") - 1 : 0);

function toScaled(s: string, scale: number): bigint {
  if (!isDecimal(s)) throw new Error(`Not a decimal: ${s}`);
  const neg = s.startsWith("-");
  const [i, f = ""] = (neg ? s.slice(1) : s).split(".");
  const v = BigInt(i + f.padEnd(scale, "0"));
  return neg ? -v : v;
}

/** Exact sum of decimal strings, returned normalised (no trailing zeros, "0" for zero). */
export function sumDecimals(values: string[]): string {
  const scale = Math.max(0, ...values.map(scaleOf));
  const total = values.reduce((a, v) => a + toScaled(v, scale), 0n);
  const neg = total < 0n;
  const digits = (neg ? -total : total).toString().padStart(scale + 1, "0");
  const intPart = scale ? digits.slice(0, -scale) : digits;
  const frac = scale ? digits.slice(-scale).replace(/0+$/, "") : "";
  const out = frac ? `${intPart}.${frac}` : intPart;
  return neg && out !== "0" ? `-${out}` : out;
}

export const isZero = (s: string): boolean => sumDecimals([s]) === "0";

/** amount x rate / 100, rounded half away from zero to `scale` fraction digits, exact (no floats). The rate is in percent ("25", "6.5"). */
export function percentOf(amount: string, ratePct: string, scale = 2): string {
  const sa = scaleOf(amount), sr = scaleOf(ratePct);
  const a = toScaled(amount, sa), r = toScaled(ratePct, sr);
  const neg = (a < 0n) !== (r < 0n);
  const num = (a < 0n ? -a : a) * (r < 0n ? -r : r) * 10n ** BigInt(scale);
  const den = 10n ** BigInt(sa + sr + 2);
  let q = num / den;
  if ((num % den) * 2n >= den) q += 1n;
  const digits = q.toString().padStart(scale + 1, "0");
  const out = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  return neg && q !== 0n ? `-${out}` : out;
}
