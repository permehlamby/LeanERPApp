import { useEffect, useMemo, useRef, useState } from "react";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { usePages } from "../app/pages";
import { Empty, Loading, Problem, todayIso } from "../app/ui";
import { fmtAmount } from "../journal/decimal-ui";
import type { ClearedResult } from "../core/writes";
import { autoAllocate, checkClearing, toClearingItems, type ClearCandidate } from "./clearing-rules";

interface Props { accountId: string; asOf: string; pc: (id: string | null | undefined) => string }

/** Allocates an incoming payment (a credit item) against one or more open items of one partner, in full or in part. */
export function Clearing({ accountId, asOf, pc }: Props) {
  const { reads, clearingWrites, permissions } = useServices();
  const { company } = useCompany();
  const [canClear, setCanClear] = useState<boolean | undefined>();
  useEffect(() => { void permissions().then((p) => setCanClear(p.includes("clearing.post"))); }, [permissions]);

  const pages = usePages(
    (cursor) => reads.openItems({ company_id: company.company_id, account_id: accountId, as_of_date: asOf, include_cleared: false, limit: 500, cursor }),
    [reads, company.company_id, accountId, asOf],
  );
  const [partnerId, setPartnerId] = useState("");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [date, setDate] = useState(todayIso());
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [done, setDone] = useState<ClearedResult | null>(null);
  const key = useRef(crypto.randomUUID());
  const touch = () => { key.current = crypto.randomUUID(); };

  const partners = useMemo(() => {
    const ids = [...new Set(pages.items.map((i) => i.partner_id).filter((x): x is string => !!x))];
    return ids.map((id) => ({ id, label: pc(id) })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [pages.items, pc]);

  const items = useMemo<ClearCandidate[]>(
    () => pages.items
      .filter((i) => i.partner_id === partnerId)
      .map((i) => ({ key: `${i.document_id}:${i.line_no}`, document_id: i.document_id, line_no: i.line_no, remaining: i.remaining_tc, currency: i.currency_tc, order: `${i.due_date ?? i.posting_date}|${i.posting_date}|${i.document_number}` })),
    [pages.items, partnerId],
  );
  const rows = useMemo(() => pages.items.filter((i) => i.partner_id === partnerId), [pages.items, partnerId]);
  const chosen = items.filter((i) => picked[i.key]);
  const check = checkClearing(chosen, amounts);

  const reset = () => { setPicked({}); setAmounts({}); setRef(""); setError(undefined); touch(); };
  const pickPartner = (id: string) => { setPartnerId(id); setDone(null); reset(); };
  const toggle = (k: string, on: boolean) => {
    setPicked((p) => ({ ...p, [k]: on }));
    if (!on) setAmounts((a) => { const n = { ...a }; delete n[k]; return n; });
    touch();
  };
  const allocate = () => {
    const sel = items.filter((i) => picked[i.key]);
    setAmounts(autoAllocate(sel));
    touch();
  };
  const submit = async () => {
    setBusy(true); setError(undefined);
    try {
      const r = await clearingWrites.post(
        { company_id: company.company_id, account_id: accountId, partner_id: partnerId, clearing_date: date, matching_ref: ref.trim() || null, items: toClearingItems(chosen, amounts) },
        key.current,
      );
      setDone(r);
      reset();
      pages.reload();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  if (canClear === false) return <p className="small muted">Du har ikke tilladelsen clearing.post, så udligning er ikke mulig (se SETUP.md).</p>;
  return (
    <>
      <Loading on={pages.loading} />
      <Problem error={pages.error} />
      {done && (
        <div className="notice" role="status">
          <strong>Udlignet.</strong> {done.items.length} poster{done.document_number ? `, differencebilag ${done.document_number}` : ""}.
          <ul>{done.items.map((i) => <li key={i.item_no}>{fmtAmount(i.amount_tc)} {i.status_after === "CLEARED" ? "udlignet helt" : "delvist udlignet"}</li>)}</ul>
        </div>
      )}
      {!pages.loading && !pages.error && !partners.length && <Empty>Ingen åbne poster at udligne.</Empty>}
      {partners.length > 0 && (
        <div className="bar">
          <label>Partner
            <select value={partnerId} onChange={(e) => pickPartner(e.target.value)}>
              <option value="">Vælg partner</option>
              {partners.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label>Udligningsdato<input type="date" value={date} onChange={(e) => { setDate(e.target.value); touch(); }} /></label>
          <label>Reference<input value={ref} onChange={(e) => { setRef(e.target.value); touch(); }} placeholder="fx bankens reference" /></label>
        </div>
      )}
      {partnerId && (
        <>
          <p className="small muted">Markér betalingen (kreditpost, negativt beløb) og de poster den skal udligne. «Fordel automatisk» udligner ældste forfald først; ret derefter beløbene til en delvis udligning.</p>
          <table>
            <thead><tr><th></th><th>Bilag</th><th>Bogført</th><th>Forfald</th><th className="num">Åbent</th><th>Valuta</th><th className="num">Udlign</th><th></th></tr></thead>
            <tbody>
              {rows.map((i) => {
                const k = `${i.document_id}:${i.line_no}`;
                const on = !!picked[k];
                return (
                  <tr key={k}>
                    <td><input type="checkbox" checked={on} onChange={(e) => toggle(k, e.target.checked)} aria-label={`Vælg ${i.document_number}`} /></td>
                    <td>{i.document_number}</td>
                    <td>{i.posting_date}</td>
                    <td>{i.due_date ?? ""}</td>
                    <td className="num">{fmtAmount(i.remaining_tc)}</td>
                    <td>{i.currency_tc}</td>
                    <td className="num">
                      {on && <input className="num" value={amounts[k] ?? ""} onChange={(e) => { setAmounts((a) => ({ ...a, [k]: e.target.value })); touch(); }} aria-label={`Beløb for ${i.document_number}`} />}
                    </td>
                    <td className="small bad">{check.problems[k] ?? ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="bar">
            <button className="secondary" type="button" onClick={allocate} disabled={busy || chosen.length < 2}>Fordel automatisk</button>
            <button className="primary" type="button" onClick={() => void submit()} disabled={busy || !check.ok}>Udlign</button>
            <span className="small muted">Sum: {fmtAmount(check.sum)}{check.ok ? " (går i nul)" : check.message ? ` – ${check.message}` : ""}</span>
          </div>
          <Problem error={error} />
        </>
      )}
      {pages.hasMore && <p><button className="secondary" onClick={pages.more} disabled={pages.moreBusy}>Vis flere poster</button></p>}
    </>
  );
}
