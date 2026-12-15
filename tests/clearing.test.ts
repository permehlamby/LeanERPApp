import { describe, it, expect } from "vitest";
import { autoAllocate, checkClearing, toClearingItems, type ClearCandidate } from "../src/screens/clearing-rules";

const c = (key: string, remaining: string, order: string): ClearCandidate => ({ key, document_id: `d-${key}`, line_no: 1, remaining, currency: "DKK", order });

describe("allocation of an incoming payment", () => {
  it("clears the oldest invoices first and part of the last one when the payment is smaller", () => {
    const items = [c("pay", "-1000", "2026-12-01"), c("i2", "300", "2026-11-20"), c("i1", "800", "2026-11-10")];
    const a = autoAllocate(items);
    expect(a).toEqual({ i1: "800", i2: "200", pay: "-1000" });
    expect(checkClearing(items, a).ok).toBe(true);
  });
  it("clears the payment in part when the invoices are smaller", () => {
    const items = [c("pay", "-1000", "2026-12-01"), c("i1", "400", "2026-11-10"), c("i2", "100.50", "2026-11-20")];
    const a = autoAllocate(items);
    expect(a).toEqual({ i1: "400", i2: "100.50", pay: "-500.5" });
    expect(checkClearing(items, a).ok).toBe(true);
  });
  it("handles several payments and credit notes against invoices", () => {
    const items = [c("p1", "-300", "a"), c("p2", "-200", "b"), c("i1", "450", "c")];
    const a = autoAllocate(items);
    expect(a).toEqual({ i1: "450", p1: "-300", p2: "-150" });
  });
  it("gives nothing when only one side is selected", () => {
    expect(autoAllocate([c("i1", "100", "a"), c("i2", "50", "b")])).toEqual({});
  });
});

describe("check of the entered amounts", () => {
  const items = [c("pay", "-1000", "a"), c("i1", "800", "b")];
  it("refuses amounts that do not net to zero, wrong sign or too much", () => {
    expect(checkClearing(items, { pay: "-1000", i1: "800" }).message).toMatch(/nul/);
    expect(checkClearing(items, { pay: "1000", i1: "800" }).problems.pay).toMatch(/fortegn/);
    expect(checkClearing(items, { pay: "-1000", i1: "900" }).problems.i1).toMatch(/Mere end/);
  });
  it("needs a debit and a credit item, and one currency", () => {
    expect(checkClearing(items, { i1: "800" }).ok).toBe(false);
    const mixed = [c("pay", "-100", "a"), { ...c("i1", "100", "b"), currency: "EUR" }];
    expect(checkClearing(mixed, { pay: "-100", i1: "100" }).message).toMatch(/valuta/);
  });
  it("accepts a decimal comma and builds the items of the command", () => {
    const it2 = [c("pay", "-100.5", "a"), c("i1", "100.5", "b")];
    const amounts = { pay: "-100,50", i1: "100,5" };
    expect(checkClearing(it2, amounts).ok).toBe(true);
    expect(toClearingItems(it2, amounts)).toEqual([
      { document_id: "d-pay", line_no: 1, cleared_amount_tc: "-100.50" },
      { document_id: "d-i1", line_no: 1, cleared_amount_tc: "100.5" },
    ]);
  });
});
