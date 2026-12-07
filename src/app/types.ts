// Rows of the core's master lists are untyped JSON in the contract. These are the fields the app reads
// (core spec 07, sections 5.4 and 6.1, and 04). Read defensively: a missing field shows as empty.
export interface Company {
  company_id: string;
  company_code: string;
  legal_name: string;
  local_currency: string;
  status?: string;
}
export interface Account {
  account_id: string;
  account_no: string;
  name: string;
  account_type: string;
  open_item_mode?: string; // NONE, CONTROL, GL_OPEN_ITEM
  currency_code?: string | null;
  posting_blocked?: boolean;
  active?: boolean;
}
export interface FiscalYear {
  fiscal_year: number;
  status?: string;
}

export const asRows = <T,>(list: { items: unknown[] } | undefined): T[] => (list?.items ?? []) as T[];
