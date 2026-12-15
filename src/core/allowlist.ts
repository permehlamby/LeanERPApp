// The only core commands this app may call. Everything else is refused before a request leaves the app.
// READ = read.* permissions. POST = journal.post. ACCOUNT_WRITE = gl-accounts maintenance (write.config). Other master data changes, reversals and administration are NOT here (clearings:post is in CLEARING_COMMANDS).
export const READ_COMMANDS = [
  "gl-accounts:list",
  "gl-accounts:get",
  "journal-documents:list",
  "journal-documents:get",
  "account-ledgers:query",
  "balances:query",
  "trial-balances:query",
  "open-items:query",
  "partner-balances:query",
  "aging:query",
  "business-partners:list",
  "business-partners:get",
  "business-partners:search",
  // Master data the screens need as context: which company, which fiscal years. Read only (read.config).
  "companies:list",
  "fiscal-years:list",
  // Pickers for the journal lines: VAT codes and classes, dimension types and values. Read only (read.config).
  "tax-codes:list",
  "tax-code-versions:list",
  "tax-classes:list",
  "dimension-types:list",
  "dimension-values:list",
  "dimension-values:get",
  // Organisation screen: groups, company data, memberships (read.config).
  "company-groups:list",
  "company-groups:get",
  "companies:get",
  "group-memberships:list",
  "companies:check-readiness",
  // Posting screen: one document with its lines, clearings and reversal (read.ledger).
  "documents:get-context",
] as const;

export const POST_COMMANDS = ["journal-documents:post"] as const;

// Chart-of-accounts maintenance (write.config), a deliberate exception requested by the owner of the core: ONLY these four, ONLY for gl-accounts.
// The user needs write.config in the token (see supabase/migrations/0004). Nothing else of write.config may be added.
export const ACCOUNT_WRITE_COMMANDS = [
  "gl-accounts:create",
  "gl-accounts:update",
  "gl-accounts:deactivate",
  "gl-accounts:reactivate",
] as const;

// Organisation maintenance, a second deliberate exception requested by the owner of the core (2026-12-09): company groups and the descriptive data of a
// company (write.config), and the values of the cost centre and profit centre dimensions (write.master). Activating a company (companies:activate, permission company.activate) was added at the owner's request the same day; the country package stays a platform CLI job.
export const ORGANISATION_WRITE_COMMANDS = [
  "company-groups:create",
  "company-groups:update",
  "company-groups:deactivate",
  "company-groups:reactivate",
  "companies:create",
  "companies:update",
  "group-memberships:assign",
  "companies:activate",
  "companies:copy-setup",
  "fiscal-years:open",
  "dimension-values:create",
  "dimension-values:update",
  "dimension-values:deactivate",
  "dimension-values:reactivate",
] as const;

// Clearing of open items (clearing.post), a third deliberate exception requested by the owner of the core (2026-12-15): ONLY clearings:post, to allocate an
// incoming payment (or any credit item) against one or more open items of a debtor or creditor, in full or in part, and clearings:reset to undo such a clearing (clearing.reset).
export const CLEARING_COMMANDS = ["clearings:post", "clearings:reset"] as const;

// Reversal of a posted document (journal.reverse), a fourth deliberate exception (2026-12-15, same owner): ONLY journal-documents:reverse, reason CORRECTION or ERROR.
// journal-documents:change-open-fields and the other reversal commands stay out.
export const REVERSAL_COMMANDS = ["journal-documents:reverse"] as const;

export type ReadCommand = (typeof READ_COMMANDS)[number];
export type PostCommand = (typeof POST_COMMANDS)[number];
export type AccountWriteCommand = (typeof ACCOUNT_WRITE_COMMANDS)[number];
export type OrganisationWriteCommand = (typeof ORGANISATION_WRITE_COMMANDS)[number];
export type ReversalCommand = (typeof REVERSAL_COMMANDS)[number];
export type ClearingCommand = (typeof CLEARING_COMMANDS)[number];
export type AllowedCommand = ReadCommand | PostCommand | AccountWriteCommand | OrganisationWriteCommand | ClearingCommand | ReversalCommand;

const ALL = new Set<string>([...READ_COMMANDS, ...POST_COMMANDS, ...ACCOUNT_WRITE_COMMANDS, ...ORGANISATION_WRITE_COMMANDS, ...CLEARING_COMMANDS, ...REVERSAL_COMMANDS]);
export const isAllowed = (c: string): c is AllowedCommand => ALL.has(c);
