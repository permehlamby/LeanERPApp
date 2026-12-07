import { useEffect, useState } from "react";
import { AccountPicker } from "../app/AccountPicker";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { formatCoreError, useAsync, type CoreErrorLike } from "../app/hooks";
import { Empty, Loading, Problem } from "../app/ui";
import { isDecimal, isZero, sumDecimals } from "../journal/decimal";
import { fmtAmount, signedAmount, splitSigned } from "../journal/decimal-ui";
import { checkLocally, DOCUMENT_TYPES, type DocumentType, type JournalBatch, type JournalLine } from "../journal/journal";
import { newBatchFields, type BatchFields, type BatchSummary } from "../journal/journal-repo";
import { postBatch, type PostOutcome } from "../journal/post";

const TYPE_LABEL: Record<DocumentType, string> = {
  JOURNAL: "Finansbilag",
  AP_INVOICE: "Leverandørfaktura",
  AP_CREDIT: "Leverandørkreditnota",
  AR_INVOICE: "Kundefaktura",
  AR_CREDIT: "Kundekreditnota",
  PAYMENT: "Betaling",
};
const NEEDS_PARTNER = new Set<DocumentType>(["AP_INVOICE", "AP_CREDIT", "AR_INVOICE", "AR_CREDIT"]);

interface Row {
  key: string;
  accountText: string;
  account_id: string;
  debit: string;
  credit: string;
  text: string;
  partner_id: string;
  due_date: string;
}
const emptyRow = (): Row => ({ key: crypto.randomUUID(), accountText: "", account_id: "", debit: "", credit: "", text: "", partner_id: "", due_date: "" });

export function Journal() {
  const { repo } = useServices();
  const { company } = useCompany();
  const list = useAsync(() => repo.list(company.company_id), [repo, company.company_id]);
  const [selected, setSelected] = useState<string | "new" | null>(null);
  useEffect(() => setSelected(null), [company.company_id]);

  return (
    <section>
      <h1>Kassekladde</h1>
      <p className="muted">Kladder gemmes i appen og bogføres som ét samlet bilag i kernen, i dit eget navn.</p>
      <div className="split" style={{ marginTop: "1.5rem" }}>
        <div className="list">
          <button className="primary" onClick={() => setSelected("new")} style={{ marginBottom: "1rem" }}>Ny kladde</button>
          <Loading on={list.loading} />
          <Problem error={list.error} />
          {list.data && !list.data.length && <Empty>Ingen kladder endnu.</Empty>}
          {list.data?.map((b) => (
            <button key={b.id} className="item" aria-current={selected === b.id} onClick={() => setSelected(b.id)}>
              <strong>{b.posted_document_number ?? (b.header_text || "Uden tekst")}</strong>
              <div className="small muted">{TYPE_LABEL[b.document_type]} · {b.posting_date} · {b.status === "POSTED" ? "Bogført" : "Åben"}</div>
            </button>
          ))}
        </div>
        <div>
          {selected === null && <Empty>Vælg en kladde eller opret en ny.</Empty>}
          {selected !== null && (
            <Editor key={selected} batchId={selected === "new" ? null : selected} onChanged={() => list.reload()} onSelect={setSelected} />
          )}
        </div>
      </div>
    </section>
  );
}

function Editor({ batchId, onChanged, onSelect }: { batchId: string | null; onChanged: () => void; onSelect: (id: string | "new" | null) => void }) {
  const { repo, call, store, reads } = useServices();
  const { company, accounts, accountById, label } = useCompany();

  const loaded = useAsync(() => (batchId ? repo.get(batchId) : Promise.resolve(null)), [repo, batchId]);
  const partners = useAsync(() => reads.allPartners(), [reads, company.company_id]);

  const [fields, setFields] = useState<BatchFields>(() => newBatchFields(company.company_id, company.local_currency));
  const [rows, setRows] = useState<Row[]>(() => [emptyRow(), emptyRow()]);
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<PostOutcome | null>(null);
  const [saveError, setSaveError] = useState<unknown>();

  useEffect(() => {
    const d = loaded.data;
    if (!d) return;
    setSummary(d.batch);
    const { id: _id, status: _s, content_version: _v, posted_document_number: _n, last_rejection: _r, updated_at: _u, ...f } = d.batch;
    setFields(f);
    setRows(d.lines.map((l) => ({
      key: crypto.randomUUID(),
      accountText: label(l.account_id),
      account_id: l.account_id,
      ...splitSigned(l.amount_tc),
      text: l.line_text ?? "",
      partner_id: l.open_item?.partner_id ?? "",
      due_date: l.open_item?.due_date ?? "",
    })));
    // label depends on the accounts being loaded; re-run when they arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded.data, accounts.data]);

  const readOnly = summary?.status === "POSTED";
  const partnerList = partners.data ?? [];

  const patch = (p: Partial<BatchFields>) => setFields((f) => ({ ...f, ...p }));
  const setRow = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const used = rows.filter((r) => r.account_id || r.debit.trim() || r.credit.trim() || r.accountText.trim());
  const lines: JournalLine[] = used.map((r, i) => {
    const acc = accountById.get(r.account_id);
    const needsOpenItem = acc && acc.open_item_mode && acc.open_item_mode !== "NONE";
    return {
      line_ref: String(i + 1),
      position: i + 1,
      account_id: r.account_id,
      amount_tc: signedAmount(r.debit, r.credit) ?? "",
      line_text: r.text || null,
      open_item: needsOpenItem ? { partner_id: r.partner_id || fields.partner_id || null, due_date: r.due_date || null } : null,
    };
  });
  const asBatch: JournalBatch = { id: batchId ?? "new", ...fields, status: "OPEN", content_version: summary?.content_version ?? 0 };
  const issues = checkLocally(asBatch, lines);
  const uiIssues: string[] = [];
  used.forEach((r, i) => {
    if (r.accountText.trim() && !r.account_id) uiIssues.push(`Linje ${i + 1}: kontoen findes ikke i kontoplanen`);
    const a = signedAmount(r.debit, r.credit);
    if (a === null && (r.debit.trim() || r.credit.trim())) uiIssues.push(`Linje ${i + 1}: ugyldigt beløb eller både debet og kredit udfyldt`);
    if (a !== null && isZero(a)) uiIssues.push(`Linje ${i + 1}: beløb mangler`);
    if (a === null && !r.debit.trim() && !r.credit.trim()) uiIssues.push(`Linje ${i + 1}: beløb mangler`);
  });
  const valid = lines.map((l) => l.amount_tc).filter((a) => isDecimal(a));
  const diff = valid.length ? sumDecimals(valid) : "0";
  const canSave = !readOnly && !busy && uiIssues.length === 0;

  const save = async (): Promise<string | null> => {
    setSaveError(undefined);
    try {
      let id = batchId;
      if (id) await repo.save(id, fields, lines);
      else id = await repo.create(fields, lines);
      onChanged();
      return id;
    } catch (e) {
      setSaveError(e);
      return null;
    }
  };

  const onSave = async () => {
    setBusy(true);
    setOutcome(null);
    const id = await save();
    setBusy(false);
    if (id && !batchId) onSelect(id);
    else if (id) loaded.reload();
  };

  const onPost = async () => {
    setBusy(true);
    setOutcome(null);
    const id = await save();
    if (id) {
      const o = await postBatch({ store, call }, id);
      setOutcome(o);
      onChanged();
      if (!batchId && o.kind !== "not_found") onSelect(id);
      else loaded.reload();
    }
    setBusy(false);
  };

  const onDelete = async () => {
    if (!batchId || !window.confirm("Slet kladden?")) return;
    setBusy(true);
    try {
      await repo.remove(batchId);
      onChanged();
      onSelect(null);
    } catch (e) {
      setSaveError(e);
    }
    setBusy(false);
  };

  const rejection = summary?.last_rejection as { errors?: CoreErrorLike[] } | null | undefined;

  return (
    <div>
      <Loading on={loaded.loading} />
      <Problem error={loaded.error ?? saveError} />
      {readOnly && <div className="notice">Bogført som bilag <strong>{summary?.posted_document_number}</strong>. En bogført kladde kan ikke ændres. Rettelser sker som tilbageførsel i kernen af en bruger med ret til det.</div>}
      {rejection?.errors?.length && !readOnly && !outcome && (
        <div className="notice bad"><strong>Kernen afviste sidste forsøg</strong><ul>{rejection.errors.map((e, i) => <li key={i}>{formatCoreError(e)}</li>)}</ul></div>
      )}
      <OutcomeView outcome={outcome} />

      <div className="bar">
        <label>Type
          <select value={fields.document_type} disabled={readOnly} onChange={(e) => patch({ document_type: e.target.value as DocumentType })}>
            {DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label>Bilagsdato<input type="date" value={fields.document_date} disabled={readOnly} onChange={(e) => patch({ document_date: e.target.value })} /></label>
        <label>Bogføringsdato<input type="date" value={fields.posting_date} disabled={readOnly} onChange={(e) => patch({ posting_date: e.target.value })} /></label>
        <label>Valuta<input value={fields.transaction_currency} disabled={readOnly} maxLength={3} style={{ width: "4.5rem" }} onChange={(e) => patch({ transaction_currency: e.target.value.toUpperCase() })} /></label>
        {NEEDS_PARTNER.has(fields.document_type) && (
          <label>Partner
            <select value={fields.partner_id ?? ""} disabled={readOnly} onChange={(e) => patch({ partner_id: e.target.value || null })}>
              <option value="">Vælg partner</option>
              {partnerList.filter((p) => (fields.document_type.startsWith("AR") ? p.is_customer : p.is_supplier)).map((p) => <option key={p.partner_id} value={p.partner_id}>{p.partner_code}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="bar">
        <label style={{ flex: 1 }}>Bilagstekst<input value={fields.header_text ?? ""} disabled={readOnly} onChange={(e) => patch({ header_text: e.target.value || null })} /></label>
        <label>Ekstern reference<input value={fields.external_reference ?? ""} disabled={readOnly} onChange={(e) => patch({ external_reference: e.target.value || null })} /></label>
      </div>

      <table>
        <thead><tr><th style={{ width: "26%" }}>Konto</th><th>Tekst</th><th>Partner</th><th>Forfald</th><th className="num">Debet</th><th className="num">Kredit</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => {
            const acc = accountById.get(r.account_id);
            const open = Boolean(acc && acc.open_item_mode && acc.open_item_mode !== "NONE");
            return (
              <tr key={r.key}>
                <td><AccountPicker accounts={accounts.data ?? []} loading={accounts.loading} text={r.accountText} disabled={readOnly} onChange={(text, id) => setRow(r.key, { accountText: text, account_id: id ?? "" })} /></td>
                <td><input value={r.text} disabled={readOnly} onChange={(e) => setRow(r.key, { text: e.target.value })} aria-label="Linjetekst" /></td>
                <td>{open && (
                  <select value={r.partner_id || fields.partner_id || ""} disabled={readOnly} onChange={(e) => setRow(r.key, { partner_id: e.target.value })} aria-label="Partner">
                    <option value="">Vælg</option>
                    {partnerList.map((p) => <option key={p.partner_id} value={p.partner_id}>{p.partner_code}</option>)}
                  </select>
                )}</td>
                <td>{open && <input type="date" value={r.due_date} disabled={readOnly} onChange={(e) => setRow(r.key, { due_date: e.target.value })} aria-label="Forfaldsdato" />}</td>
                <td><input className="num" inputMode="decimal" value={r.debit} disabled={readOnly} onChange={(e) => setRow(r.key, { debit: e.target.value, credit: e.target.value ? "" : r.credit })} aria-label="Debet" /></td>
                <td><input className="num" inputMode="decimal" value={r.credit} disabled={readOnly} onChange={(e) => setRow(r.key, { credit: e.target.value, debit: e.target.value ? "" : r.debit })} aria-label="Kredit" /></td>
                <td>{!readOnly && rows.length > 2 && <button className="link" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>Fjern</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!readOnly && <p><button className="secondary" onClick={() => setRows((rs) => [...rs, emptyRow()])}>Tilføj linje</button></p>}

      <p className={isZero(diff) && valid.length ? "balance ok" : "balance off"}>
        {isZero(diff) ? (valid.length ? "Kladden balancerer." : "") : `Differens ${fmtAmount(diff)} ${fields.transaction_currency}`}
      </p>
      {!readOnly && (uiIssues.length > 0 || issues.length > 0) && (
        <div className="notice"><ul>{[...uiIssues, ...issues.filter((i) => i.code !== "UNBALANCED").map((i) => i.message)].map((m, i) => <li key={i}>{m}</li>)}</ul></div>
      )}

      {!readOnly && (
        <div className="bar">
          <button className="secondary" disabled={!canSave} onClick={onSave}>Gem kladde</button>
          <button className="primary" disabled={!canSave || issues.length > 0} onClick={onPost}>Bogfør</button>
          {batchId && <button className="link" disabled={busy} onClick={onDelete}>Slet kladde</button>}
        </div>
      )}
      <p className="small muted">Skatte- og dimensionsfelter er ikke med i denne version. Kernen afviser bilag, hvor en konto kræver dem.</p>
    </div>
  );
}

function OutcomeView({ outcome }: { outcome: PostOutcome | null }) {
  if (!outcome) return null;
  const errs = (errors: CoreErrorLike[]) => <ul>{errors.map((e, i) => <li key={i}>{formatCoreError(e)}</li>)}</ul>;
  switch (outcome.kind) {
    case "posted":
      return <div className="notice" role="status">Bogført som bilag <strong>{outcome.document.document_number}</strong>{outcome.replay ? " (kernen havde allerede modtaget det samme bilag)" : ""}.{outcome.warnings.length > 0 && errs(outcome.warnings)}</div>;
    case "posted_unrecorded":
      return <div className="notice bad" role="alert">Kernen har bogført bilag <strong>{outcome.document.document_number}</strong>, men kladden kunne ikke opdateres{outcome.reason === "batch_changed" ? " fordi den blev ændret imens" : ""}. Tryk Bogfør igen for at registrere det. Bilaget bogføres ikke to gange.</div>;
    case "invalid":
      return <div className="notice bad" role="alert"><strong>Kladden er ikke klar</strong><ul>{outcome.issues.map((i, k) => <li key={k}>{i.message}</li>)}</ul></div>;
    case "rejected":
      return <div className="notice bad" role="alert"><strong>Kernen afviste bilaget</strong>{errs(outcome.errors)}</div>;
    case "denied":
      return <div className="notice bad" role="alert"><strong>{outcome.status === 401 ? "Du er ikke logget korrekt ind i kernen" : "Du har ikke ret til at bogføre"}</strong>{errs(outcome.errors)}</div>;
    case "unknown":
      return <div className="notice bad" role="alert">Resultatet er uvist ({outcome.error}). Intet er registreret i kladden. Tryk Bogfør igen: kernen bogfører ikke det samme bilag to gange.</div>;
    case "already_posted":
      return <div className="notice">Kladden er allerede bogført.</div>;
    case "not_found":
      return <div className="notice bad">Kladden findes ikke.</div>;
  }
}
