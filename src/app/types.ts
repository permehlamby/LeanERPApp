// Rows of the core's master lists are untyped JSON in the contract. These are the fields the app reads
// (core spec 07 and the setup read specs in the core). Read defensively: a missing field shows as empty.
export interface Company {
  company_id: string;
  company_code: string;
  legal_name: string;
  local_currency: string;
  country_code?: string;
  status?: string;
}
export interface Account {
  account_id: string;
  account_no: string;
  name: string;
  account_type: string;
  open_item_mode?: string; // NONE, CONTROL, GL_OPEN_ITEM
  currency_code?: string | null;
  tax_code_rule?: string; // MANDATORY, OPTIONAL, FORBIDDEN
  default_tax_class_id?: string | null;
  tax_account?: boolean; // VAT accounts accept tax lines only, never a direct posting
  posting_blocked?: boolean;
  active?: boolean;
}
export interface FiscalYear {
  fiscal_year: number;
  status?: string;
}
export interface TaxCode {
  tax_code_id: string;
  code: string;
  tax_type?: string;
  description?: string | null;
  name?: string | null;
}
export interface TaxClass {
  tax_class_id: string;
  code: string;
  description?: string | null;
  name?: string | null;
}
export interface DimensionType {
  dimension_type_id: string;
  type_code: string;
  kind: string; // STANDARD or FREE
  standard_role?: string | null; // COST_CENTER, PROJECT, PROFIT_CENTER, BUSINESS_UNIT
  name?: string | null;
}
export interface DimensionValue {
  dimension_value_id: string;
  dimension_type_id: string;
  company_id?: string | null; // null: usable in every company
  value_code: string;
  name?: string | null;
}

export const asRows = <T,>(list: { items: unknown[] } | undefined): T[] => (list?.items ?? []) as T[];
