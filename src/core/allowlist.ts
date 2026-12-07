// The only core commands this app may call. Everything else is refused before a request leaves the app.
// READ = read.* permissions. POST = journal.post. Master data changes, reversals, clearings and administration are NOT here.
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
  "tax-classes:list",
  "dimension-types:list",
  "dimension-values:list",
] as const;

export const POST_COMMANDS = ["journal-documents:post"] as const;

export type ReadCommand = (typeof READ_COMMANDS)[number];
export type PostCommand = (typeof POST_COMMANDS)[number];
export type AllowedCommand = ReadCommand | PostCommand;

const ALL = new Set<string>([...READ_COMMANDS, ...POST_COMMANDS]);
export const isAllowed = (c: string): c is AllowedCommand => ALL.has(c);
