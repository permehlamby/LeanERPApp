import { useEffect, useState } from "react";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { useAsync } from "../app/hooks";
import { usePages } from "../app/pages";
import { Empty, Loading, Problem, todayIso, yearStartIso } from "../app/ui";
import { fmtAmount } from "../journal/decimal-ui";

type View = "documents" | "ledger";

export function Postings({ initialAccountId }: { initialAccountId: string | null }) {
  const [view, setView] = useState<View>(initialAccountId ? "ledger" : "documents");
  useEffect(() => { if (initialAccountId) setView("ledger"); }, [initialAccountId]);
  return (
    <section>
      <h1>Posteringer</h1>
      <div className="bar">
        <div className="tabs" role="group" aria-label="Visning">
          <button aria-pressed={view === "documents"} onClick={() => setView("documents")}>Bilag</button>
          <button aria-pressed={view === "ledger"} onClick={() => setView("ledger")}>Kontokort</button>
        </div>
      </div>
      {view === "documents" ? <Documents /> : <Ledger initialAccountId={initialAccountId} />}
    </section>
  );
}

function Documents() {
  const { reads } = useServices();
  const { company, label } = useCompany();
  const [from, setFrom] = useState(yearStartIso());
  const [to, setTo] = useState(todayIso());
  const [open, setOpen] = useState<string | null>(null);

  const pages = usePages(
    (cursor) => reads.journalDocuments({ company_id: company.company_id, posting_date_from: from, posting_date_to: to, include_lines: false, limit: 100, cursor }),
    [reads, company.company_id, from, to],
  );
  const detail = useAsync(() => reads.journalDocument({ document_id: open!, include_lines: true }), [reads, open], open !== null);

  return (
    <>
      <div className="bar">
        <label>Fra bogføringsdato<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Til<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <Loading on={pages.loading} />
      <Problem error={pages.error} />
      {!pages.loading && !pages.error && !pages.items.length && <Empty>Ingen bilag i perioden.</Empty>}
      {pages.items.length > 0 && (
        <table>
          <thead><tr><th>Bilag</th><th>Type</th><th>Bogføringsdato</th><th>Valuta</th><th>Tekst</th><th>Status</th><th>Bogført af</th></tr></thead>
          <tbody>
            {pages.items.map((d) => (
              <tr key={d.document_id} className="click" onClick={() => setOpen(open === d.document_id ? null : d.document_id)}>
                <td>{d.document_number}</td>
                <td>{d.document_type}</td>
                <td>{d.posting_date}</td>
                <td>{d.transaction_currency}</td>
                <td>{d.header_text ?? ""}</td>
                <td>{d.status}{d.reversed_by_document_id ? " (tilbageført)" : ""}</td>
                <td className="small">{d.posted_by}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {pages.hasMore && <p><button className="secondary" onClick={pages.more} disabled={pages.moreBusy}>Vis flere</button></p>}

      {open && (
        <div style={{ marginTop: "2rem" }}>
          <h2>Bilag {detail.data?.document.document_number ?? ""}</h2>
          <Loading on={detail.loading} />
          <Problem error={detail.error} />
          {detail.data && (
            <table>
              <thead><tr><th>Linje</th><th>Konto</th><th>Tekst</th><th className="num">Beløb ({detail.data.document.transaction_currency})</th><th className="num">Beløb (lokal)</th></tr></thead>
              <tbody>
                {(detail.data.document.lines ?? []).map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.line_no}{l.line_type !== "BASE" ? ` ${l.line_type}` : ""}</td>
                    <td>{label(l.account_id)}</td>
                    <td>{l.line_text ?? ""}</td>
                    <td className="num">{fmtAmount(l.amount_tc)}</td>
                    <td className="num">{fmtAmount(l.amounts.lc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}

function Ledger({ initialAccountId }: { initialAccountId: string | null }) {
  const { reads } = useServices();
  const { company, accounts, label } = useCompany();
  const [accountId, setAccountId] = useState(initialAccountId ?? "");
  const [from, setFrom] = useState(yearStartIso());
  const [to, setTo] = useState(todayIso());
  useEffect(() => { if (initialAccountId) setAccountId(initialAccountId); }, [initialAccountId]);

  const pages = usePages(
    (cursor) => reads.accountLedger({ company_id: company.company_id, account_id: accountId, from_date: from, to_date: to, limit: 200, cursor }).then((r) => ({ items: r.lines, page: r.page, r })),
    [reads, company.company_id, accountId, from, to],
    accountId !== "",
  );
  const head = (pages.first as unknown as { r?: { opening_balance: { lc: string }; closing_balance: { lc: string } } } | undefined)?.r;

  return (
    <>
      <div className="bar">
        <label>Konto
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Vælg konto</option>
            {(accounts.data ?? []).map((a) => <option key={a.account_id} value={a.account_id}>{a.account_no} {a.name}</option>)}
          </select>
        </label>
        <label>Fra<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Til<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {!accountId && <Empty>Vælg en konto.</Empty>}
      <Loading on={pages.loading} />
      <Problem error={pages.error} />
      {accountId && !pages.loading && !pages.error && (
        <>
          <p><strong>{label(accountId)}</strong>. Primo {fmtAmount(head?.opening_balance.lc)}, ultimo {fmtAmount(head?.closing_balance.lc)} (lokal valuta).</p>
          <table>
            <thead><tr><th>Dato</th><th>Bilag</th><th>Type</th><th>Tekst</th><th className="num">Beløb (valuta)</th><th className="num">Beløb (lokal)</th><th className="num">Saldo (lokal)</th></tr></thead>
            <tbody>
              {pages.items.map((l) => (
                <tr key={`${l.document_id}-${l.line_no}`}>
                  <td>{l.posting_date}</td>
                  <td>{l.document_number}</td>
                  <td>{l.document_type}</td>
                  <td>{l.line_text ?? ""}</td>
                  <td className="num">{fmtAmount(l.amount_tc)} {l.currency_tc}</td>
                  <td className="num">{fmtAmount(l.amounts.lc)}</td>
                  <td className="num">{fmtAmount(l.running_balance.lc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!pages.items.length && <Empty>Ingen posteringer i perioden.</Empty>}
          {pages.hasMore && <p><button className="secondary" onClick={pages.more} disabled={pages.moreBusy}>Vis flere</button></p>}
        </>
      )}
    </>
  );
}
