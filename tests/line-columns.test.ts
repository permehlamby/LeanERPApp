import { describe, it, expect } from "vitest";
import { DEFAULT_COLUMNS, parseColumns, toggleColumn, visibleColumns } from "../src/screens/line-columns";

describe("journal line columns", () => {
  it("defaults to text, partner, due date, VAT code, cost centre and profit centre", () => {
    expect(parseColumns(null)).toEqual([...DEFAULT_COLUMNS]);
    expect(DEFAULT_COLUMNS).toEqual(expect.arrayContaining(["tax_code", "dim:COST_CENTER", "dim:PROFIT_CENTER"]));
  });
  it("keeps a saved choice, drops unknown ids and falls back on garbage", () => {
    expect(parseColumns(JSON.stringify(["text", "old_column", "dim:PROJECT"]))).toEqual(["text", "dim:PROJECT"]);
    expect(parseColumns("not json")).toEqual([...DEFAULT_COLUMNS]);
    expect(parseColumns("{}")).toEqual([...DEFAULT_COLUMNS]);
    expect(parseColumns("[]")).toEqual([]);
  });
  it("shows columns in catalogue order and forces partner and due date when an account needs them", () => {
    expect(visibleColumns(["dim:COST_CENTER", "text"], false).map((c) => c.id)).toEqual(["text", "dim:COST_CENTER"]);
    expect(visibleColumns(["text"], true).map((c) => c.id)).toEqual(["text", "partner", "due"]);
  });
  it("toggles a column", () => {
    expect(toggleColumn(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleColumn(["a", "b"], "a")).toEqual(["b"]);
  });
});
