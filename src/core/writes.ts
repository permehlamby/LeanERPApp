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
