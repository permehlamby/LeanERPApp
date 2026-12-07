import type { SupabaseClient } from "@supabase/supabase-js";
import type { DocumentType, JournalBatch, JournalLine } from "./journal";

/** What the editor changes on a batch. status, content_version and the posted_* columns are never written from here. */
export type BatchFields = Pick<
  JournalBatch,
  "company_id" | "ledger_id" | "partner_id" | "document_type" | "document_date" | "posting_date" | "transaction_currency" | "header_text" | "external_reference"
>;

export interface BatchSummary extends JournalBatch {
  posted_document_number: string | null;
  last_rejection: unknown;
  updated_at: string;
}

const SUMMARY_COLS =
  "id,company_id,ledger_id,partner_id,document_type,document_date,posting_date,transaction_currency,header_text,external_reference,status,content_version,posted_document_number,last_rejection,updated_at";
const LINE_COLS =
  "line_ref,position,account_id,amount_tc::text,line_text,open_item,dimensions,tax_class_id,tax_code_id,tax_amount_tc::text,deductible_tax_amount_tc::text,tax_date,origin_country,destination_country";

export const newBatchFields = (companyId: string, currency: string): BatchFields => {
  const today = new Date().toISOString().slice(0, 10);
  return {
    company_id: companyId, ledger_id: null, partner_id: null, document_type: "JOURNAL" as DocumentType,
    document_date: today, posting_date: today, transaction_currency: currency, header_text: null, external_reference: null,
  };
};

/** Create, list, edit and delete journal batches in the app's OWN Supabase project. Row level security limits it to the user's own. */
export function createJournalRepo(db: SupabaseClient) {
  const insertLines = async (batchId: string, lines: JournalLine[]) => {
    if (!lines.length) return;
    const rows = lines.map((l) => ({ ...l, batch_id: batchId }));
    const { error } = await db.from("journal_line").insert(rows);
    if (error) throw error;
  };

  return {
    async list(companyId: string): Promise<BatchSummary[]> {
      const { data, error } = await db.from("journal_batch").select(SUMMARY_COLS).eq("company_id", companyId).order("updated_at", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as BatchSummary[];
    },

    async get(batchId: string): Promise<{ batch: BatchSummary; lines: JournalLine[] } | null> {
      const { data: b, error: be } = await db.from("journal_batch").select(SUMMARY_COLS).eq("id", batchId).maybeSingle();
      if (be) throw be;
      if (!b) return null;
      const { data: ls, error: le } = await db.from("journal_line").select(LINE_COLS).eq("batch_id", batchId).order("position");
      if (le) throw le;
      return { batch: b as unknown as BatchSummary, lines: (ls ?? []) as unknown as JournalLine[] };
    },

    async create(fields: BatchFields, lines: JournalLine[]): Promise<string> {
      const { data, error } = await db.from("journal_batch").insert(fields).select("id").single();
      if (error) throw error;
      const id = (data as { id: string }).id;
      await insertLines(id, lines);
      return id;
    },

    /** Replaces header fields and all lines. Each change bumps content_version in the database, so the idempotency key moves with it. */
    async save(batchId: string, fields: BatchFields, lines: JournalLine[]): Promise<void> {
      const { error } = await db.from("journal_batch").update(fields).eq("id", batchId).eq("status", "OPEN");
      if (error) throw error;
      const { error: de } = await db.from("journal_line").delete().eq("batch_id", batchId);
      if (de) throw de;
      await insertLines(batchId, lines);
    },

    async remove(batchId: string): Promise<void> {
      const { error } = await db.from("journal_batch").delete().eq("id", batchId).eq("status", "OPEN");
      if (error) throw error;
    },
  };
}
export type JournalRepo = ReturnType<typeof createJournalRepo>;
