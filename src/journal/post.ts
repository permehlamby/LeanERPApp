import { CoreError } from "../core/client";
import type { CoreCall } from "../core/reads";
import type { components } from "../core/schema";
import { checkLocally, idempotencyKey, toPostRequest, type JournalBatch, type JournalLine, type LocalIssue } from "./journal";

type PostedDocument = components["schemas"]["PostedDocument"];
type CoreProblemError = components["schemas"]["Error"];

/** The app's own database, as the post flow sees it. Implemented against Supabase in supabase-store.ts. */
export interface JournalStore {
  load(batchId: string): Promise<{ batch: JournalBatch; lines: JournalLine[] } | null>;
  /**
   * Marks the batch POSTED, but only if it is still OPEN at expectedVersion.
   * Returns false if it was edited meanwhile (the core has then posted content the batch no longer shows).
   */
  markPosted(batchId: string, expectedVersion: number, doc: { document_id: string; document_number: string }): Promise<boolean>;
  /** Stores the core's last rejection for display; the batch stays OPEN. */
  saveRejection(batchId: string, problem: unknown): Promise<void>;
}

export type PostOutcome =
  | { kind: "posted"; document: PostedDocument; replay: boolean; warnings: CoreProblemError[] }
  /** The core posted, but the app could not record it (store error, or the batch was edited meanwhile). Retrying the post is safe: same key, core replays. */
  | { kind: "posted_unrecorded"; document: PostedDocument; reason: "store_error" | "batch_changed" }
  | { kind: "not_found" }
  | { kind: "already_posted" }
  | { kind: "invalid"; issues: LocalIssue[] }
  /** The core refused the content (4xx). The batch stays OPEN with last_rejection set. */
  | { kind: "rejected"; status: number; errors: CoreProblemError[] }
  /** The token lacks journal.post, or is missing or expired (401, 403). Nothing was posted. */
  | { kind: "denied"; status: number; errors: CoreProblemError[] }
  /** Outcome unknown (network error, 5xx, 429). The batch stays OPEN; retry with the same key is safe. */
  | { kind: "unknown"; error: string };

interface Envelope {
  status: string;
  idempotent_replay: boolean;
  result: PostedDocument;
  warnings: CoreProblemError[];
}

const problemErrors = (p: unknown): CoreProblemError[] =>
  p && typeof p === "object" && Array.isArray((p as { errors?: unknown }).errors) ? ((p as { errors: CoreProblemError[] }).errors) : [];

/**
 * Posts one batch to the core as the signed-in user (the call carries that user's token).
 * Order: load, local checks, post with the batch's idempotency key, then record the result.
 * The core is the authority: nothing here retries by itself and nothing is marked POSTED without a core OK.
 */
export async function postBatch(
  deps: { store: JournalStore; call: CoreCall },
  batchId: string,
  opts: { taxIsGenerated?: boolean } = {},
): Promise<PostOutcome> {
  const loaded = await deps.store.load(batchId);
  if (!loaded) return { kind: "not_found" };
  const { batch, lines } = loaded;
  if (batch.status === "POSTED") return { kind: "already_posted" };

  const issues = checkLocally(batch, lines, opts);
  if (issues.length) return { kind: "invalid", issues };

  let env: Envelope;
  try {
    env = await deps.call<Envelope>("journal-documents:post", toPostRequest(batch, lines), idempotencyKey(batch));
  } catch (e) {
    if (e instanceof CoreError) {
      const errors = problemErrors(e.problem);
      if (e.status === 401 || e.status === 403) return { kind: "denied", status: e.status, errors };
      // 429 and 5xx: the core may or may not have committed. 409 and 422 and 400 are rejections of this content.
      if (e.status === 429 || e.status >= 500) return { kind: "unknown", error: `Core ${e.status}` };
      await deps.store.saveRejection(batchId, e.problem).catch(() => undefined);
      return { kind: "rejected", status: e.status, errors };
    }
    return { kind: "unknown", error: e instanceof Error ? e.message : String(e) };
  }

  const document = env.result;
  try {
    const ok = await deps.store.markPosted(batchId, batch.content_version, {
      document_id: document.document_id,
      document_number: document.document_number,
    });
    if (!ok) return { kind: "posted_unrecorded", document, reason: "batch_changed" };
  } catch {
    return { kind: "posted_unrecorded", document, reason: "store_error" };
  }
  return { kind: "posted", document, replay: env.idempotent_replay, warnings: env.warnings ?? [] };
}
