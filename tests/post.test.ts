import { describe, it, expect, vi } from "vitest";
import { createCoreClient, CoreError } from "../src/core/client";
import { createReads } from "../src/core/reads";
import { postBatch, type JournalStore } from "../src/journal/post";
import type { JournalBatch, JournalLine } from "../src/journal/journal";

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const batch: JournalBatch = {
  id: U(1), company_id: U(2), document_type: "JOURNAL", document_date: "2026-12-01", posting_date: "2026-12-01",
  transaction_currency: "DKK", status: "OPEN", content_version: 7,
};
const lines: JournalLine[] = [
  { line_ref: "1", position: 1, account_id: U(11), amount_tc: "250.00" },
  { line_ref: "2", position: 2, account_id: U(12), amount_tc: "-250.00" },
];
const doc = { document_id: U(99), document_number: "JV-0001" };
const envelope = (replay = false) => ({ status: "OK", idempotent_replay: replay, command_log_id: null, result: { ...doc, lines: [] }, warnings: [] });

function fakeStore(over: Partial<JournalStore> = {}, b: JournalBatch = batch) {
  const s = {
    load: vi.fn(async () => ({ batch: b, lines })),
    markPosted: vi.fn(async () => true),
    saveRejection: vi.fn(async () => undefined),
    ...over,
  };
  return s as typeof s & JournalStore;
}
const failing = (status: number, problem: unknown = { errors: [{ code: "POSTING.OUTSIDE_WINDOW" }] }) =>
  vi.fn(async () => { throw new CoreError(status, problem); });

describe("postBatch", () => {
  it("posts with the batch key, records the document and returns posted", async () => {
    const store = fakeStore();
    const call = vi.fn(async () => envelope());
    const r = await postBatch({ store, call: call as never }, batch.id);
    expect(r.kind).toBe("posted");
    expect(call).toHaveBeenCalledWith("journal-documents:post", expect.objectContaining({ company_id: U(2) }), `finance-ui:${batch.id}:7`);
    expect(store.markPosted).toHaveBeenCalledWith(batch.id, 7, doc);
  });

  it("reports a core replay", async () => {
    const r = await postBatch({ store: fakeStore(), call: (async () => envelope(true)) as never }, batch.id);
    expect(r).toMatchObject({ kind: "posted", replay: true });
  });

  it("does not call the core when local checks fail", async () => {
    const store = fakeStore({ load: async () => ({ batch, lines: [lines[0]] }) });
    const call = vi.fn();
    const r = await postBatch({ store, call: call as never }, batch.id);
    expect(r.kind).toBe("invalid");
    expect(call).not.toHaveBeenCalled();
  });

  it("does not call the core for a posted batch or a missing batch", async () => {
    const call = vi.fn();
    expect((await postBatch({ store: fakeStore({}, { ...batch, status: "POSTED" }), call: call as never }, batch.id)).kind).toBe("already_posted");
    expect((await postBatch({ store: fakeStore({ load: async () => null }), call: call as never }, batch.id)).kind).toBe("not_found");
    expect(call).not.toHaveBeenCalled();
  });

  it("stores a rejection (422) and leaves the batch open", async () => {
    const store = fakeStore();
    const r = await postBatch({ store, call: failing(422) as never }, batch.id);
    expect(r).toMatchObject({ kind: "rejected", status: 422 });
    expect(store.saveRejection).toHaveBeenCalled();
    expect(store.markPosted).not.toHaveBeenCalled();
  });

  it("maps 401 and 403 to denied without storing a rejection", async () => {
    for (const s of [401, 403]) {
      const store = fakeStore();
      const r = await postBatch({ store, call: failing(s) as never }, batch.id);
      expect(r).toMatchObject({ kind: "denied", status: s });
      expect(store.saveRejection).not.toHaveBeenCalled();
    }
  });

  it("treats 5xx, 429 and network errors as unknown, never as rejected", async () => {
    for (const call of [failing(503), failing(500), failing(429), vi.fn(async () => { throw new TypeError("fetch failed"); })]) {
      const store = fakeStore();
      const r = await postBatch({ store, call: call as never }, batch.id);
      expect(r.kind).toBe("unknown");
      expect(store.saveRejection).not.toHaveBeenCalled();
      expect(store.markPosted).not.toHaveBeenCalled();
    }
  });

  it("flags posted_unrecorded when the store fails or the batch changed", async () => {
    const call = (async () => envelope()) as never;
    expect(await postBatch({ store: fakeStore({ markPosted: async () => { throw new Error("db"); } }), call }, batch.id))
      .toMatchObject({ kind: "posted_unrecorded", reason: "store_error" });
    expect(await postBatch({ store: fakeStore({ markPosted: async () => false }), call }, batch.id))
      .toMatchObject({ kind: "posted_unrecorded", reason: "batch_changed" });
  });
});

describe("core client and reads", () => {
  const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("sends the user token, an idempotency key and the source system", async () => {
    const f = vi.fn(async () => ok({ status: "OK", result: { rows: [] }, warnings: [] }));
    const call = createCoreClient({ baseUrl: "https://core.test", getToken: async () => "user-jwt", fetchImpl: f as never });
    const reads = createReads(call);
    await reads.glAccounts();
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://core.test/v1/gl-accounts:list");
    const h = init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer user-jwt");
    expect(h["X-Source-System"]).toBe("finance-ui");
    expect(h["Idempotency-Key"]).toBeTruthy();
  });

  it("refuses a command outside the allowlist and a post without a key", async () => {
    const f = vi.fn();
    const call = createCoreClient({ baseUrl: "https://core.test", getToken: async () => "t", fetchImpl: f as never });
    await expect(call("journal-documents:change-open-fields" as never, {})).rejects.toThrow(/not allowed/);
    await expect(call("journal-documents:post", {})).rejects.toThrow(/idempotency/i);
    expect(f).not.toHaveBeenCalled();
  });

  it("turns a non-2xx into CoreError with the problem body", async () => {
    const f = vi.fn(async () => ok({ title: "REJECTED", errors: [{ code: "BALANCE.UNBALANCED_TC" }] }, 422));
    const call = createCoreClient({ baseUrl: "https://core.test", getToken: async () => "t", fetchImpl: f as never });
    await expect(call("journal-documents:post", {}, "k")).rejects.toMatchObject({ status: 422 });
  });
});
