import type { CoreCall } from "./reads";

/** Fields of a gl_account the core lets a command set (core spec 07, 6.1). tax_account is the system's and cannot be sent. */
export interface AccountFields {
  account_no: string;
  name: string;
  account_type: string;
  account_group: string | null;
  standard_account_code: string | null;
  open_item_mode: string;
  currency_code: string | null;
  revalue_flag: boolean;
  tax_code_rule: string;
  default_tax_class_id: string | null;
  posting_blocked: boolean;
  valid_from: string;
  valid_to: string | null;
}

export interface MasterResult {
  entity_id: string;
  row_version: number;
  changed_fields: string[];
}
export interface Readiness {
  company_id: string;
  status: string;
  ready: boolean;
  checks: { check: string; passed: boolean; detail?: string | null; is_warning: boolean }[];
}
export interface OpenedYear {
  company_id: string;
  fiscal_year: number;
  start_date: string;
  end_date: string;
  periods: { period_no: number; period_type: string; start_date: string; end_date: string }[];
}
export interface CopyItem {
  entity_type: string;
  key: string;
  action: "CREATED" | "WOULD_CREATE" | "SKIPPED_EXISTS" | "NOT_COPIED";
  detail?: string | null;
}
export interface CopySetupRequest {
  source_company_id: string;
  target_company_id: string;
  first_fiscal_year_start: string;
  vat_id?: string | null;
  filing_frequency?: string | null;
  ec_list_frequency?: string | null;
  correction_method?: string | null;
  dry_run: boolean;
}
export interface CopySetupResult {
  dry_run: boolean;
  items: CopyItem[];
  created: number;
  skipped: number;
  copy_id?: string | null;
}
export interface Activated {
  company_id: string;
  status: string;
  created_chain_heads: string[];
}
interface Envelope<T> {
  status: "OK";
  result: T;
}

/**
 * Chart-of-accounts maintenance. Every call carries an idempotency key chosen by the caller: the screen makes one key per submitted form and keeps it
 * for a retry, so a double click or a lost answer never creates the account twice.
 */
export function createAccountWrites(call: CoreCall) {
  const run = async (command: Parameters<CoreCall>[0], body: unknown, key: string) =>
    (await call<Envelope<MasterResult>>(command, body, key)).result;
  return {
    create: (companyId: string, fields: Partial<AccountFields>, key: string) => run("gl-accounts:create", { company_id: companyId, fields }, key),
    update: (accountId: string, expectedVersion: number, fields: Partial<AccountFields>, key: string) =>
      run("gl-accounts:update", { account_id: accountId, expected_version: expectedVersion, fields }, key),
    deactivate: (accountId: string, expectedVersion: number, reason: string, key: string) =>
      run("gl-accounts:deactivate", { id: accountId, expected_version: expectedVersion, reason_code: reason }, key),
    reactivate: (accountId: string, expectedVersion: number, reason: string, key: string) =>
      run("gl-accounts:reactivate", { id: accountId, expected_version: expectedVersion, reason_code: reason }, key),
  };
}
export type AccountWrites = ReturnType<typeof createAccountWrites>;

/** Only the fields that differ from the current row go to the core (it rejects an update that changes nothing). */
export function changedFields(current: Partial<AccountFields>, next: Partial<AccountFields>): Partial<AccountFields> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next)) if ((current as Record<string, unknown>)[k] !== v) out[k] = v;
  return out as Partial<AccountFields>;
}

/** The permissions in the signed-in user's token, for showing or hiding maintenance. The core still decides. */
export function permissionsOf(accessToken: string | null | undefined): string[] {
  if (!accessToken) return [];
  try {
    const payload = JSON.parse(atob(accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const p = payload.permissions ?? payload.scope ?? [];
    return Array.isArray(p) ? p.map(String) : String(p).split(" ");
  } catch {
    return [];
  }
}

/** Fields of a company_group (core spec 07, 5.3). */
export interface GroupFields {
  group_code: string;
  name: string;
  group_currency: string;
  inventory_cost_scope: string;
}
/** The descriptive data of a company that companies:update may change. Country, currencies and calendar are never changed by a command. */
export interface CompanyFields {
  legal_name: string;
  legal_registration_id: string | null;
  legal_registration_scheme: string | null;
  electronic_address: string | null;
  electronic_address_scheme: string | null;
}
/** What a new company is created with. Country, currencies and the first month of the fiscal year are fixed once it has postings or fiscal years. */
export interface CompanyCreateFields extends CompanyFields {
  company_code: string;
  country_code: string;
  local_currency: string;
  reporting_currency: string | null;
}

/** Fields of a dimension value (core spec 07, 6.5): a cost centre or a profit centre is a value of the dimension type with that standard role. */
export interface ValueFields {
  dimension_type_id: string;
  company_id: string | null;
  value_code: string;
  name: string;
  parent_value_id: string | null;
  valid_from: string;
  valid_to: string | null;
}

/** Organisation maintenance: groups and companies (write.config), cost and profit centres (write.master). One idempotency key per submitted form. */
export function createOrganisationWrites(call: CoreCall) {
  const run = async (command: Parameters<CoreCall>[0], body: unknown, key: string) => (await call<Envelope<MasterResult>>(command, body, key)).result;
  const status = (command: Parameters<CoreCall>[0]) => (id: string, expectedVersion: number, reason: string, key: string) =>
    run(command, { id, expected_version: expectedVersion, reason_code: reason }, key);
  return {
    createGroup: (fields: Partial<GroupFields>, key: string) => run("company-groups:create", { fields }, key),
    updateGroup: (id: string, v: number, fields: Partial<GroupFields>, key: string) => run("company-groups:update", { group_id: id, expected_version: v, fields }, key),
    deactivateGroup: status("company-groups:deactivate"),
    reactivateGroup: status("company-groups:reactivate"),
    checkReadiness: async (companyId: string) => (await call<Envelope<Readiness>>("companies:check-readiness", { company_id: companyId })).result,
    /** Copies the basic set-up of one company to a DRAFT company. With dry_run nothing is written and the result lists what would be created. */
    copySetup: async (req: CopySetupRequest, key: string) => (await call<Envelope<CopySetupResult>>("companies:copy-setup", req, key)).result,
    activateCompany: async (companyId: string, key: string) => (await call<Envelope<Activated>>("companies:activate", { company_id: companyId }, key)).result,
    openFiscalYear: async (companyId: string, fiscalYear: number, startDate: string | null, key: string) =>
      (await call<Envelope<OpenedYear>>("fiscal-years:open", { company_id: companyId, fiscal_year: fiscalYear, start_date: startDate }, key)).result,
    createCompany: (fields: Partial<CompanyCreateFields>, firstMonth: number, groupId: string | null, validFrom: string, key: string) =>
      run("companies:create", { fields, first_month: firstMonth, group_id: groupId, valid_from: validFrom }, key),
    assignGroup: (companyId: string, groupId: string, validFrom: string, key: string) =>
      run("group-memberships:assign", { company_id: companyId, group_id: groupId, valid_from: validFrom }, key),
    updateCompany: (id: string, v: number, fields: Partial<CompanyFields>, key: string) => run("companies:update", { company_id: id, expected_version: v, fields }, key),
    createValue: (fields: Partial<ValueFields>, key: string) => run("dimension-values:create", { fields }, key),
    updateValue: (id: string, v: number, fields: Partial<ValueFields>, key: string) =>
      run("dimension-values:update", { dimension_value_id: id, expected_version: v, fields }, key),
    deactivateValue: status("dimension-values:deactivate"),
    reactivateValue: status("dimension-values:reactivate"),
  };
}
export type OrganisationWrites = ReturnType<typeof createOrganisationWrites>;

export interface ClearingItemInput {
  document_id: string;
  line_no: number;
  cleared_amount_tc: string;
}
export interface PostClearing {
  company_id: string;
  account_id: string;
  partner_id: string;
  clearing_date: string;
  matching_ref?: string | null;
  note?: string | null;
  items: ClearingItemInput[];
}
export interface ClearedResult {
  clearing_id: string;
  clearing_date: string;
  document_number?: string | null;
  items: { item_no: number; document_id: string; line_no: number; amount_tc: string; status_after: string }[];
}

/** Clearing of open items: one command, clearings:post, method PAYMENT_ALLOCATION. One idempotency key per submitted allocation. */
export function createClearingWrites(call: CoreCall) {
  return {
    post: async (req: PostClearing, key: string) =>
      (await call<Envelope<ClearedResult>>("clearings:post", { ...req, clearing_method: "PAYMENT_ALLOCATION" }, key)).result,
  };
}
export type ClearingWrites = ReturnType<typeof createClearingWrites>;

/** Reasons an external caller may give for a reversal or a reset (core spec 06, 5.3 and 7.1). */
export const REVERSE_REASONS = [["CORRECTION", "Rettelse"], ["ERROR", "Fejl"]] as const;

export interface Reversed { document_id: string; document_number?: string | null }
export interface ResetDone { clearing_id: string; clearing_date: string; document_number?: string | null }

/** Reversal of a document (journal.reverse) and reset of a clearing (clearing.reset). One idempotency key per submitted form. */
export function createReversalWrites(call: CoreCall) {
  return {
    reverseDocument: async (documentId: string, reversalDate: string | null, reasonCode: string, reasonText: string | null, key: string) =>
      (await call<Envelope<Reversed>>("journal-documents:reverse", { document_id: documentId, reversal_date: reversalDate, reason_code: reasonCode, reason_text: reasonText }, key)).result,
    resetClearing: async (companyId: string, clearingId: string, clearingDate: string, reasonCode: string, reasonText: string | null, key: string) =>
      (await call<Envelope<ResetDone>>("clearings:reset", { company_id: companyId, clearing_id: clearingId, clearing_date: clearingDate, reason_code: reasonCode, reason_text: reasonText }, key)).result,
  };
}
export type ReversalWrites = ReturnType<typeof createReversalWrites>;

/** Generic form of changedFields: only what differs from the current row. */
export function diffOf<T extends object>(current: T, next: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(next) as (keyof T)[]) if (current[k] !== next[k]) out[k] = next[k];
  return out;
}
