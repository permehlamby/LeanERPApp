import type { components } from "../core/schema";
import { isDecimal, isZero, sumDecimals } from "./decimal";

export type PostJournalDocumentRequest = components["schemas"]["PostJournalDocumentRequest"];

/** Document types the core accepts from outside (core JournalDocumentPoster.ExternalTypes). */
export const DOCUMENT_TYPES = ["JOURNAL", "AP_INVOICE", "AP_CREDIT", "AR_INVOICE", "AR_CREDIT", "PAYMENT"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
const NEEDS_PARTNER = new Set<string>(["AP_INVOICE", "AP_CREDIT", "AR_INVOICE", "AR_CREDIT"]);

/** A row of public.journal_line, amounts as exact decimal strings (read numeric as text). */
export interface JournalLine {
  line_ref: string;
  position: number;
  account_id: string;
  amount_tc: string; // signed: debit positive, credit negative
  line_text?: string | null;
  open_item?: components["schemas"]["OpenItemRequest"] | null;
  dimensions?: components["schemas"]["LineDimensions"] | null;
  tax_class_id?: string | null;
  tax_code_id?: string | null;
  tax_amount_tc?: string | null;
  deductible_tax_amount_tc?: string | null;
  tax_date?: string | null;
  origin_country?: string | null;
  destination_country?: string | null;
}

/** A row of public.journal_batch. */
export interface JournalBatch {
  id: string;
  company_id: string;
  ledger_id?: string | null;
  partner_id?: string | null;
  document_type: DocumentType;
  document_date: string;
  posting_date: string;
  transaction_currency: string;
  header_text?: string | null;
  external_reference?: string | null;
  status: "OPEN" | "POSTED";
  content_version: number;
}

export interface LocalIssue {
  field: string;
  code: string;
  message: string;
}

/**
 * A line is taxed when it carries a tax code, or its account has tax_code_rule MANDATORY
 * (the core's own test, TaxPlanner). The core generates the VAT lines for taxed lines.
 */
export const isTaxedLine = (l: Pick<JournalLine, "tax_code_id">, accountRule: string | undefined): boolean =>
  Boolean(l.tax_code_id) || accountRule === "MANDATORY";

/**
 * Local checks only: structure and balance. Everything else (periods, accounts, dimensions, tax, number series,
 * permissions) is the core's rule and is shown from its rejection on post. The HTTP contract has no dry-run.
 */
export function checkLocally(batch: JournalBatch, lines: JournalLine[], opts: { taxIsGenerated?: boolean } = {}): LocalIssue[] {
  const issues: LocalIssue[] = [];
  const add = (field: string, code: string, message: string) => issues.push({ field, code, message });

  if (batch.status !== "OPEN") add("status", "NOT_OPEN", "The batch is already posted");
  if (!/^[A-Z]{3}$/.test(batch.transaction_currency)) add("transaction_currency", "CURRENCY", "Use a 3-letter currency code");
  if (!batch.document_date) add("document_date", "REQUIRED", "Document date is required");
  if (!batch.posting_date) add("posting_date", "REQUIRED", "Posting date is required");
  if (NEEDS_PARTNER.has(batch.document_type) && !batch.partner_id) add("partner_id", "REQUIRED", "Partner is required for this document type");
  if (lines.length < 2) add("lines", "TOO_FEW", "At least two lines");

  const seen = new Set<string>();
  for (const l of lines) {
    if (!l.line_ref) add("line_ref", "REQUIRED", "line_ref is required");
    else if (seen.has(l.line_ref)) add(`lines.${l.line_ref}`, "DUPLICATE_REF", "line_ref must be unique");
    seen.add(l.line_ref);
    if (!l.account_id) add(`lines.${l.line_ref}.account_id`, "REQUIRED", "Account is required");
    if (!isDecimal(l.amount_tc)) add(`lines.${l.line_ref}.amount_tc`, "DECIMAL", "Amount must be an exact decimal");
    for (const f of ["tax_amount_tc", "deductible_tax_amount_tc"] as const) {
      const v = l[f];
      if (v != null && !isDecimal(v)) add(`lines.${l.line_ref}.${f}`, "DECIMAL", "Must be an exact decimal");
    }
  }

  // When a line is taxed, the core adds the VAT lines itself (line type TAX), so the lines entered here
  // do not sum to zero by design. The core then checks the balance of the whole document.
  if (!opts.taxIsGenerated && lines.every((l) => isDecimal(l.amount_tc)) && lines.length > 0) {
    const sum = sumDecimals(lines.map((l) => l.amount_tc));
    if (!isZero(sum)) add("lines", "UNBALANCED", `Lines do not balance, difference ${sum}`);
  }
  return issues;
}

/**
 * Stable key for the core's idempotency. Same batch, same content version: same key, so a retry after a timeout
 * is a replay. Any edit bumps content_version (database trigger), so an edited batch never reuses a key with
 * a different request. Max 100 characters (06, 4).
 */
export const idempotencyKey = (batch: Pick<JournalBatch, "id" | "content_version">): string =>
  `finance-ui:${batch.id}:${batch.content_version}`;

const nil = <T>(v: T | null | undefined): T | undefined => (v == null ? undefined : v);

/** Maps a batch to the core's request. Optional fields that are null are left out. */
export function toPostRequest(batch: JournalBatch, lines: JournalLine[]): PostJournalDocumentRequest {
  const ordered = [...lines].sort((a, b) => a.position - b.position);
  const req: PostJournalDocumentRequest = {
    company_id: batch.company_id,
    document_type: batch.document_type,
    document_date: batch.document_date,
    posting_date: batch.posting_date,
    transaction_currency: batch.transaction_currency,
    lines: ordered.map((l) => {
      const line: PostJournalDocumentRequest["lines"][number] = {
        line_ref: l.line_ref,
        account_id: l.account_id,
        amount_tc: l.amount_tc,
      };
      const opt = {
        line_text: nil(l.line_text),
        open_item: nil(l.open_item),
        dimensions: nil(l.dimensions),
        tax_class_id: nil(l.tax_class_id),
        tax_code_id: nil(l.tax_code_id),
        tax_amount_tc: nil(l.tax_amount_tc),
        deductible_tax_amount_tc: nil(l.deductible_tax_amount_tc),
        tax_date: nil(l.tax_date),
        origin_country: nil(l.origin_country),
        destination_country: nil(l.destination_country),
      };
      for (const [k, v] of Object.entries(opt)) if (v !== undefined) (line as Record<string, unknown>)[k] = v;
      return line;
    }),
  };
  const head = {
    ledger_id: nil(batch.ledger_id),
    partner_id: nil(batch.partner_id),
    header_text: nil(batch.header_text),
    external_reference: nil(batch.external_reference),
  };
  for (const [k, v] of Object.entries(head)) if (v !== undefined) (req as Record<string, unknown>)[k] = v;
  return req;
}
