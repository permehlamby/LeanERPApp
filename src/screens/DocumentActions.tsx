import { useEffect, useRef, useState } from "react";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { Problem, todayIso } from "../app/ui";
import { fmtAmount } from "../journal/decimal-ui";
import { REVERSE_REASONS } from "../core/writes";
import type { components } from "../core/schema";

type Ctx = components["schemas"]["DocumentContextResult"];

/** The types journal-documents:reverse accepts (core spec 06, 5.2). The core decides; this only hides the button where it cannot work. */
const REVERSIBLE = new Set(["JOURNAL", "AP_INVOICE", "AP_CREDIT", "AR_INVOICE", "AR_CREDIT", "PAYMENT"]);

/** Reverse the document and undo its clearings. Shown under the lines of a document in Posteringer. */
export function DocumentActions({ ctx, onChanged }: { ctx: Ctx; onChanged: () => void }) {
  const { permissions } = useServices();
  const [perms, setPerms] = useState<string[]>([]);
  useEffect(() => { void permissions().then(setPerms); }, [permissions]);
  const d = ctx.document;
  const canReverse = perms.includes("journal.reverse");
  const canReset = perms.includes("clearing.reset");

  const reversed = !!d.reversed_by_document_id;
  const isMirror = !!d.reversal_of_document_id;
  const reversible = REVERSIBLE.has(d.document_type) && d.status === "posted" && !reversed && !isMirror;

  // clearings come one row per cleared line; group by clearing
  const groups = new Map<string, NonNullable<Ctx["clearings"]>>();
  for (const c of ctx.clearings ?? []) groups.set(c.clearing_id, [...(groups.get(c.clearing_id) ?? []), c]);
  const hasClearings = groups.size > 0;

  return (
    <div style={{ marginTop: "1rem" }}>
      {hasClearings && (
        <>
          <h3>Udligninger</h3>
          <table>
            <thead><tr><th>Dato</th><th>Type</th><th>Linje</th><th className="num">Udlignet ({d.transaction_currency})</th><th>Reference</th><th></th></tr></thead>
            <tbody>
              {[...groups.entries()].flatMap(([id, rows]) => rows.map((c, i) => (
                <tr key={`${id}-${i}`}>
                  <td>{c.clearing_date}</td><td>{c.clearing_type}</td><td>{c.line_no}</td><td className="num">{fmtAmount(c.cleared_tc)}</td><td>{c.matching_ref ?? ""}</td>
                  <td>{i === 0 && canReset && c.clearing_type !== "REVERSAL" && <ResetClearing clearingId={id} onDone={onChanged} />}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </>
      )}
      {reversed && <p className="small muted">Tilbageført af bilag {ctx.reversal?.reversed_by_number ?? ""}.</p>}
      {isMirror && <p className="small muted">Tilbageførsel af bilag {ctx.reversal?.reversal_of_number ?? ""}.</p>}
      {reversible && canReverse && (
        <>
          {hasClearings && <p className="small muted">Bilaget har udlignede linjer. Ophæv udligningerne først; ellers afviser kernen tilbageførslen.</p>}
          <ReverseForm documentId={d.document_id} postingDate={d.posting_date} onDone={onChanged} />
        </>
      )}
      {reversible && !canReverse && <p className="small muted">Du har ikke tilladelsen journal.reverse, så bilaget kan ikke tilbageføres (se SETUP.md).</p>}
    </div>
  );
}

function ReasonFields({ reason, setReason, text, setText }: { reason: string; setReason: (v: string) => void; text: string; setText: (v: string) => void }) {
  return (
    <>
      <label>Årsag
        <select value={reason} onChange={(e) => setReason(e.target.value)}>
          {REVERSE_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label>Tekst (højst 200 tegn)<input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} /></label>
    </>
  );
}

function ReverseForm({ documentId, postingDate, onDone }: { documentId: string; postingDate: string; onDone: () => void }) {
  const { reversalWrites } = useServices();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("CORRECTION");
  const [text, setText] = useState("");
  const [date, setDate] = useState(postingDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const key = useRef(crypto.randomUUID());
  const wrap = <T,>(set: (v: T) => void) => (v: T) => { set(v); key.current = crypto.randomUUID(); };
  if (!open) return <p><button className="secondary" onClick={() => setOpen(true)}>Tilbagefør bilag</button></p>;
  return (
    <form className="notice" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true); setError(undefined);
      try { await reversalWrites.reverseDocument(documentId, date || null, reason, text.trim() || null, key.current); setOpen(false); onDone(); }
      catch (err) { setError(err); } finally { setBusy(false); }
    }}>
      <h3>Tilbagefør bilag</h3>
      <p className="small muted">Kernen bogfører et nyt bilag, der spejler hvert led i det oprindelige. Det kan ikke fortrydes; en fejl rettes ved at bogføre igen.</p>
      <div className="bar">
        <ReasonFields reason={reason} setReason={wrap(setReason)} text={text} setText={wrap(setText)} />
        <label>Tilbageførselsdato<input type="date" value={date} onChange={(e) => wrap(setDate)(e.target.value)} /></label>
      </div>
      <Problem error={error} />
      <div className="bar">
        <button className="primary" disabled={busy}>Tilbagefør</button>
        <button type="button" className="secondary" onClick={() => setOpen(false)} disabled={busy}>Annullér</button>
      </div>
    </form>
  );
}

function ResetClearing({ clearingId, onDone }: { clearingId: string; onDone: () => void }) {
  const { reversalWrites } = useServices();
  const { company } = useCompany();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("CORRECTION");
  const [text, setText] = useState("");
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const key = useRef(crypto.randomUUID());
  const wrap = <T,>(set: (v: T) => void) => (v: T) => { set(v); key.current = crypto.randomUUID(); };
  if (!open) return <button className="link" onClick={() => setOpen(true)}>Ophæv udligning</button>;
  return (
    <form className="notice" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true); setError(undefined);
      try { await reversalWrites.resetClearing(company.company_id, clearingId, date, reason, text.trim() || null, key.current); setOpen(false); onDone(); }
      catch (err) { setError(err); } finally { setBusy(false); }
    }}>
      <h3>Ophæv udligning</h3>
      <p className="small muted">Alle poster i udligningen bliver åbne igen med de beløb, de havde før.</p>
      <div className="bar">
        <ReasonFields reason={reason} setReason={wrap(setReason)} text={text} setText={wrap(setText)} />
        <label>Dato<input type="date" value={date} onChange={(e) => wrap(setDate)(e.target.value)} /></label>
      </div>
      <Problem error={error} />
      <div className="bar">
        <button className="primary" disabled={busy}>Ophæv</button>
        <button type="button" className="secondary" onClick={() => setOpen(false)} disabled={busy}>Annullér</button>
      </div>
    </form>
  );
}
