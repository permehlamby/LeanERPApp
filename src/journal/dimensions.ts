import type { components } from "../core/schema";
import type { DimensionType } from "../app/types";

export type LineDimensions = components["schemas"]["LineDimensions"];
/** The user's choice per dimension type: dimension_type_id to dimension_value_id. Empty string means none. */
export type Selected = Record<string, string>;

const ROLE_FIELD: Record<string, "cost_center_id" | "project_id" | "profit_center_id" | "business_unit_id"> = {
  COST_CENTER: "cost_center_id",
  PROJECT: "project_id",
  PROFIT_CENTER: "profit_center_id",
  BUSINESS_UNIT: "business_unit_id",
};

/** The four standard types map to the typed columns of the core, free types to the `free` list (core spec 07, ADR-034). */
export function toLineDimensions(selected: Selected, types: DimensionType[]): LineDimensions | null {
  const dims: LineDimensions = {};
  const free: { dimension_type_id: string; dimension_value_id: string }[] = [];
  for (const t of types) {
    const v = selected[t.dimension_type_id];
    if (!v) continue;
    const field = t.kind === "STANDARD" && t.standard_role ? ROLE_FIELD[t.standard_role] : undefined;
    if (field) dims[field] = v;
    else free.push({ dimension_type_id: t.dimension_type_id, dimension_value_id: v });
  }
  if (free.length) dims.free = free;
  return Object.keys(dims).length ? dims : null;
}

/** The other way round, to show a stored line. */
export function fromLineDimensions(dims: LineDimensions | null | undefined, types: DimensionType[]): Selected {
  const out: Selected = {};
  if (!dims) return out;
  for (const t of types) {
    const field = t.kind === "STANDARD" && t.standard_role ? ROLE_FIELD[t.standard_role] : undefined;
    if (field && dims[field]) out[t.dimension_type_id] = dims[field] as string;
  }
  for (const f of dims.free ?? []) out[f.dimension_type_id] = f.dimension_value_id;
  return out;
}
