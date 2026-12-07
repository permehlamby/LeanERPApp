import type { SupabaseClient } from "@supabase/supabase-js";
import type { JournalBatch, JournalLine } from "./journal";
import type { JournalStore } from "./post";

// Numeric columns are selected with ::text so PostgREST returns exact decimal strings, never JS numbers.
const BATCH_COLS =
  "id,company_id,ledger_id,partner_id,document_type,document_date,posting_date,transaction_currency,header_text,external_reference,status,content_version";
const LINE_COLS =
  "line_ref,position,account_id,amount_tc::text,line_text,open_item,dimensions,tax_class_id,tax_code_id," +
  "tax_amount_tc::text,deductible_tax_amount_tc::text,tax_date,origin_country,destination_country";

/**
 * JournalStore on the app's OWN Supabase project (never the core's). The client carries the signed-in user's
 * session, so row level security limits everything to that user's batches.
 */
export function createSupabaseJournalStore(db: SupabaseClient): JournalStore {
  return {
    async load(batchId) {
      const { data: b, error: be } = await db.from("journal_batch").select(BATCH_COLS).eq("id", batchId).maybeSingle();
      if (be) throw be;
      if (!b) return null;
      const { data: ls, error: le } = await db.from("journal_line").select(LINE_COLS).eq("batch_id", batchId).order("position");
      if (le) throw le;
      // The ::text casts come back under the column's own name.
      return { batch: b as unknown as JournalBatch, lines: (ls ?? []) as unknown as JournalLine[] };
    },

    async markPosted(batchId, expectedVersion, doc) {
      const { data, error } = await db
        .from("journal_batch")
        .update({
          status: "POSTED",
          posted_document_id: doc.document_id,
          posted_document_number: doc.document_number,
          posted_at: new Date().toISOString(),
          last_rejection: null,
        })
        .eq("id", batchId)
        .eq("status", "OPEN")
        .eq("content_version", expectedVersion)
        .select("id");
      if (error) throw error;
      return (data?.length ?? 0) === 1;
    },

    async saveRejection(batchId, problem) {
      const { error } = await db.from("journal_batch").update({ last_rejection: problem }).eq("id", batchId).eq("status", "OPEN");
      if (error) throw error;
    },
  };
}
