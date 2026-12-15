import type { components } from "./schema";
import type { AllowedCommand, ReadCommand } from "./allowlist";

type S = components["schemas"];

/** What createCoreClient returns: the command envelope of core spec 06 (status OK, result, warnings). */
export type CoreCall = <TRes>(command: AllowedCommand, body: unknown, idempotencyKey?: string) => Promise<TRes>;
interface Envelope<T> {
  status: "OK";
  result: T;
  warnings: S["Error"][];
}

/** The read side of the app: one typed function per allowed read command. Reads never change the core. */
export function createReads(call: CoreCall) {
  const read = async <T>(command: ReadCommand, body: unknown): Promise<T> => (await call<Envelope<T>>(command, body)).result;

  /** The core caps a page at 500 rows (ReadRules.MaxLimit). Master lists the screens need whole are read page by page. */
  const allPages = async <T>(page: (cursor: string | null) => Promise<{ items: T[]; page: { next_cursor?: string | null } }>): Promise<T[]> => {
    const out: T[] = [];
    let cursor: string | null = null;
    for (let guard = 0; guard < 200; guard++) {
      const p = await page(cursor);
      out.push(...p.items);
      cursor = p.page.next_cursor ?? null;
      if (!cursor) break;
    }
    return out;
  };

  return {
    /** Every active account of a company, all pages. */
    allGlAccounts: (companyId: string, includeInactive = false) =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("gl-accounts:list", { include_inactive: includeInactive, filter: { company_id: companyId }, limit: 500, cursor })),
    /** Pickers for journal lines: VAT codes of the company, VAT classes, dimension types and dimension values (all pages). */
    allTaxCodes: (companyId: string) =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("tax-codes:list", { include_inactive: false, filter: { company_id: companyId }, limit: 500, cursor })),
    allTaxCodeVersions: (companyId: string) =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("tax-code-versions:list", { include_inactive: false, filter: { company_id: companyId }, limit: 500, cursor })),
    allTaxClasses: () =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("tax-classes:list", { include_inactive: false, limit: 500, cursor })),
    allDimensionTypes: () =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("dimension-types:list", { include_inactive: false, limit: 500, cursor })),
    allDimensionValues: (includeInactive = false) =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("dimension-values:list", { include_inactive: includeInactive, limit: 500, cursor })),
    dimensionValue: (id: string) => read<unknown>("dimension-values:get", { id }),
    /** Organisation: groups, companies (also the inactive and draft ones), memberships. */
    allCompanyGroups: (includeInactive = true) =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("company-groups:list", { include_inactive: includeInactive, limit: 500, cursor })),
    companyGroup: (id: string) => read<unknown>("company-groups:get", { id }),
    allCompanies: () => allPages<unknown>((cursor) => read<S["MasterRowList"]>("companies:list", { include_inactive: true, limit: 500, cursor })),
    company: (id: string) => read<unknown>("companies:get", { id }),
    allGroupMemberships: () =>
      allPages<unknown>((cursor) => read<S["MasterRowList"]>("group-memberships:list", { include_inactive: true, limit: 500, cursor })),

    /** Every partner (codes only, no personal data), all pages. */
    allPartners: () =>
      allPages<S["PartnerRead"]>((cursor) => read<S["PartnerList"]>("business-partners:list", { include_pii: false, include_extensions: false, limit: 500, cursor })),

    /** Chart of accounts. Inactive accounts are excluded unless include_inactive is true. */
    glAccounts: (req: S["ListMasterRequest"] = { include_inactive: false }) =>
      read<S["MasterRowList"]>("gl-accounts:list", req),
    glAccount: (id: string) => read<unknown>("gl-accounts:get", { id }),

    /** Context: the companies the user may see, and the fiscal years of the company's calendar. */
    companies: () => read<S["MasterRowList"]>("companies:list", { include_inactive: false }),
    fiscalYears: (companyId: string) =>
      read<S["MasterRowList"]>("fiscal-years:list", { include_inactive: false, filter: { company_id: companyId } }),

    /** Postings: documents (optionally with lines) and the ledger of one account. */
    journalDocuments: (req: S["ListJournalDocumentsRequest"]) => read<S["JournalDocumentList"]>("journal-documents:list", req),
    journalDocument: (req: S["GetJournalDocumentRequest"]) => read<S["JournalDocumentResult"]>("journal-documents:get", req),
    accountLedger: (req: S["AccountLedgerRequest"]) => read<S["AccountLedgerResult"]>("account-ledgers:query", req),
    trialBalance: (req: S["TrialBalanceRequest"]) => read<S["TrialBalanceResult"]>("trial-balances:query", req),
    balances: (req: S["BalancesRequest"]) => read<S["BalancesResult"]>("balances:query", req),

    /** One document with lines, clearings and reversal. */
    documentContext: (req: S["DocumentContextRequest"]) => read<S["DocumentContextResult"]>("documents:get-context", req),

    /** AR / AP: open items, partner balances and aging. Set account_id to the control account of AR or AP. */
    openItems: (req: S["OpenItemsRequest"]) => read<S["OpenItemsResult"]>("open-items:query", req),
    partnerBalances: (req: S["PartnerBalancesRequest"]) => read<S["PartnerBalancesResult"]>("partner-balances:query", req),
    aging: (req: S["AgingRequest"]) => read<S["AgingResult"]>("aging:query", req),

    /** Partners for the partner picker. */
    partners: (req: S["ListPartnersRequest"]) => read<S["PartnerList"]>("business-partners:list", req),
    searchPartners: (req: S["SearchPartnersRequest"]) => read<S["PartnerList"]>("business-partners:search", req),
  };
}
export type Reads = ReturnType<typeof createReads>;
