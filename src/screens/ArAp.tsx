import { useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { useAsync } from "../app/hooks";
import { usePages } from "../app/pages";
import { Empty, Loading, Problem, todayIso } from "../app/ui";
import { fmtAmount } from "../journal/decimal-ui";
import { Clearing } from "./Clearing";

type View = "items" | "clear" | "partners" | "aging";

export function ArAp() {
  const { reads } = useServices();
  const { company, accounts } = useCompany();
  const control = useMemo(
    () => (accounts.data ?? []).filter((a) => a.open_item_mode === "CONTROL" || a.open_item_mode === "GL_OPEN_ITEM").sort((a, b) => a.account_no.localeCompare(b.account_no, undefined, { numeric: true })),
    [accounts.data],
  );
  const [accountId, setAccountId] = useState("");
  const [asOf, setAsOf] = useState(todayIso());
  const [view, setView] = useState<View>("items");

  // Partner codes for display. Names are personal data (read.pii) and are not requested.
  const partners = useAsync(() => reads.allPartners(), [reads, company.company_id]);
  const partnerCode = useMemo(() => new Map((partners.data ?? []).map((p) => [p.partner_id, p.partner_code])), [partners.data]);
  const pc = (id: string | null | undefined) => (id ? partnerCode.get(id) ?? id.slice(0, 8) : "");

  return (
    <section>
      <h1>Debitorer og kreditorer</h1>
      <p className="muted">Vælg en kontrolkonto (debitor- eller kreditorkonto). Åbne poster, saldi og aldersfordeling læses fra kernen.</p>
      <div className="bar">
        <label>Konto
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Vælg konto</option>
            {control.map((a) => <option key={a.account_id} value={a.account_id}>{a.account_no} {a.name}</option>)}
          </select>
        </label>
        <label>Pr. dato<input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
        <div className="tabs" role="group" aria-label="Visning">
          <button aria-pressed={view === "items"} onClick={() => setView("items")}>Åbne poster</button>
          <button aria-pressed={view === "clear"} onClick={() => setView("clear")}>Udlign</button>
          <button aria-pressed={view === "partners"} onClick={() => setView("partners")}>Saldo pr. partner</button>
          <button aria-pressed={view === "aging"} onClick={() => setView("aging")}>Aldersfordeling</button>
        </div>
      </div>
      <Problem error={partners.error} />
      {!accountId && <Empty>Vælg en konto.</Empty>}
      {accountId && view === "items" && <OpenItems accountId={accountId} asOf={asOf} pc={pc} />}
      {accountId && view === "clear" && <Clearing accountId={accountId} asOf={asOf} pc={pc} />}
      {accountId && view === "partners" && <PartnerBalances accountId={accountId} asOf={asOf} pc={pc} />}
      {accountId && view === "aging" && <Aging accountId={accountId} asOf={asOf} pc={pc} />}
    </section>
  );
}

interface P { accountId: string; asOf: string; pc: (id: string | null | undefined) => string }

const STATUS_LABEL: Record<string, string> = { OPEN: "Åben", PARTIAL: "Delvist udlignet", CLEARED: "Udlignet" };

function OpenItems({ accountId, asOf, pc }: P) {
  const { reads } = useServices();
  const { company } = useCompany();
  const [all, setAll] = useState(false);
  const [partnerId, setPartnerId] = useState("");
  const pages = usePages(
    (cursor) => reads.openItems({ company_id: company.company_id, account_id: accountId, as_of_date: asOf, include_cleared: all, ...(partnerId ? { partner_id: partnerId } : {}), limit: 200, cursor }),
    [reads, company.company_id, accountId, asOf, all, partnerId],
  );
  // The partner filter lists the partners of this account (from the partner balances), not only those on the loaded page.
  const balances = useAsync(() => reads.partnerBalances({ company_id: company.company_id, account_id: accountId, as_of_date: asOf }), [reads, company.company_id, accountId, asOf]);
  const partnerOptions = useMemo(
    () => (balances.data?.rows ?? []).map((r) => ({ id: r.partner_id as string, label: pc(r.partner_id) })).filter((p) => p.id).sort((x, y) => x.label.localeCompare(y.label, undefined, { numeric: true })),
    [balances.data, pc],
  );
  return (
    <>
      <div className="bar">
        <label>Partner
          <select value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
            <option value="">Alle partnere</option>
            {partnerOptions.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Vis alle poster, også udlignede</label>
      </div>
      <Loading on={pages.loading} />
      <Problem error={pages.error} />
      {!pages.loading && !pages.error && !pages.items.length && <Empty>{all ? "Ingen poster." : "Ingen åbne poster."}</Empty>}
      {pages.items.length > 0 && (
        <table>
          <thead><tr><th>Partner</th><th>Bilag</th><th>Bogført</th><th>Forfald</th><th className="num">Dage over</th><th className="num">Oprindeligt</th><th className="num">Udlignet</th><th className="num">Åbent</th><th>Valuta</th><th>Status</th></tr></thead>
          <tbody>
            {pages.items.map((i) => (
              <tr key={`${i.document_id}-${i.line_no}`}>
                <td>{pc(i.partner_id)}</td>
                <td>{i.document_number}</td>
                <td>{i.posting_date}</td>
                <td>{i.due_date ?? ""}</td>
                <td className="num">{i.days_past_due > 0 && i.cached_status !== "CLEARED" ? i.days_past_due : ""}</td>
                <td className="num">{fmtAmount(i.original_tc)}</td>
                <td className="num">{fmtAmount(i.cleared_tc)}</td>
                <td className="num">{fmtAmount(i.remaining_tc)}</td>
                <td>{i.currency_tc}</td>
                <td>{STATUS_LABEL[i.cached_status] ?? i.cached_status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pages.hasMore && <p><button className="secondary" onClick={pages.more} disabled={pages.moreBusy}>Vis flere</button></p>}
    </>
  );
}

function PartnerBalances({ accountId, asOf, pc }: P) {
  const { reads } = useServices();
  const { company } = useCompany();
  const r = useAsync(() => reads.partnerBalances({ company_id: company.company_id, account_id: accountId, as_of_date: asOf }), [reads, company.company_id, accountId, asOf]);
  return (
    <>
      <Loading on={r.loading} />
      <Problem error={r.error} />
      {r.data && !r.data.rows.length && <Empty>Ingen saldi.</Empty>}
      {r.data && r.data.rows.length > 0 && (
        <table>
          <thead><tr><th>Partner</th><th className="num">Åbne poster</th><th className="num">Forfaldne</th><th>Ældste forfald</th><th className="num">Saldo ({r.data.currencies.lc})</th></tr></thead>
          <tbody>
            {r.data.rows.map((x) => (
              <tr key={`${x.partner_id}-${x.account_id}`}>
                <td>{pc(x.partner_id)}</td>
                <td className="num">{x.item_count}</td>
                <td className="num">{x.overdue_items || ""}</td>
                <td>{x.oldest_due_date ?? ""}</td>
                <td className="num">{fmtAmount(x.remaining.lc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Aging({ accountId, asOf, pc }: P) {
  const { reads } = useServices();
  const { company } = useCompany();
  const r = useAsync(() => reads.aging({ company_id: company.company_id, account_id: accountId, as_of_date: asOf, group_by: ["partner_id"] }), [reads, company.company_id, accountId, asOf]);
  const labels = r.data?.rows[0]?.buckets.map((b) => b.label) ?? r.data?.grand_total?.buckets.map((b) => b.label) ?? [];
  return (
    <>
      <Loading on={r.loading} />
      <Problem error={r.error} />
      {r.data && !r.data.rows.length && <Empty>Ingen poster.</Empty>}
      {r.data && r.data.rows.length > 0 && (
        <table>
          <thead><tr><th>Partner</th>{labels.map((l) => <th key={l} className="num">{l}</th>)}<th className="num">I alt ({r.data.currencies?.lc})</th></tr></thead>
          <tbody>
            {r.data.rows.map((row, i) => (
              <tr key={i}>
                <td>{pc(row.keys.partner_id as string | undefined)}</td>
                {row.buckets.map((b) => <td key={b.label} className="num">{fmtAmount(b.remaining.lc)}</td>)}
                <td className="num">{fmtAmount(row.total.lc)}</td>
              </tr>
            ))}
            {r.data.grand_total && (
              <tr>
                <td><strong>I alt</strong></td>
                {r.data.grand_total.buckets.map((b) => <td key={b.label} className="num"><strong>{fmtAmount(b.remaining.lc)}</strong></td>)}
                <td className="num"><strong>{fmtAmount(r.data.grand_total.total.lc)}</strong></td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </>
  );
}
