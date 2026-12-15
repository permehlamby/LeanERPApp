import { useEffect, useMemo, useState } from "react";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { useAsync } from "../app/hooks";
import { usePages } from "../app/pages";
import { Empty, Loading, Problem, todayIso, yearStartIso } from "../app/ui";
import { fmtAmount } from "../journal/decimal-ui";
import type { DimensionValue, TaxCode } from "../app/types";
import { DocumentActions } from "./DocumentActions";
import { EMPTY_FILTER, NONE, SORT_KEYS, SORT_LABEL, distinct, isFiltered, matches, sortRows, type LedgerFilter, type LedgerRow, type SortKey } from "./ledger-view";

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
  const detail = useAsync(() => reads.documentContext({ document_id: open!, include: ["lines", "clearings", "reversal"] }), [reads, open], open !== null);
  const changed = () => { detail.reload(); pages.reload(); };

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
          {detail.data && <DocumentActions ctx={detail.data} onChanged={changed} />}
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
  const [filter, setFilter] = useState<LedgerFilter>(EMPTY_FILTER);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [descending, setDescending] = useState(false);
  useEffect(() => { if (initialAccountId) setAccountId(initialAccountId); }, [initialAccountId]);

  const taxCodesQ = useAsync(() => reads.allTaxCodes(company.company_id), [reads, company.company_id]);
  const valuesQ = useAsync(() => reads.allDimensionValues(true), [reads]);
  const taxName = useMemo(() => new Map(((taxCodesQ.data ?? []) as TaxCode[]).map((t) => [t.tax_code_id, t.code])), [taxCodesQ.data]);
  const valueName = useMemo(() => new Map(((valuesQ.data ?? []) as DimensionValue[]).map((v) => [v.dimension_value_id, v.value_code])), [valuesQ.data]);

  const pages = usePages(
    (cursor) => reads.accountLedger({ company_id: company.company_id, account_id: accountId, from_date: from, to_date: to, limit: 200, cursor }).then((r) => ({ items: r.lines, page: r.page, r })),
    [reads, company.company_id, accountId, from, to],
    accountId !== "",
  );
  const head = (pages.first as unknown as { r?: { opening_balance: { lc: string }; closing_balance: { lc: string } } } | undefined)?.r;

  const rows: LedgerRow[] = useMemo(() => pages.items.map((line) => ({
    line,
    taxCode: line.tax_code_id ? taxName.get(line.tax_code_id) ?? line.tax_code_id.slice(0, 8) : "",
    costCentre: line.cost_center_id ? valueName.get(line.cost_center_id) ?? line.cost_center_id.slice(0, 8) : "",
    profitCentre: line.profit_center_id ? valueName.get(line.profit_center_id) ?? line.profit_center_id.slice(0, 8) : "",
  })), [pages.items, taxName, valueName]);
  const shown = useMemo(() => sortRows(rows.filter((r) => matches(r, filter)), sortKey, descending), [rows, filter, sortKey, descending]);
  const set = <K extends keyof LedgerFilter>(k: K, v: LedgerFilter[K]) => setFilter((f) => ({ ...f, [k]: v }));
  const opts = (pick: (r: LedgerRow) => string, none: boolean) => (
    <>
      <option value="">Alle</option>
      {none && <option value={NONE}>Ingen</option>}
      {distinct(rows.map(pick)).map((v) => <option key={v} value={v}>{v}</option>)}
    </>
  );
  const sums = useMemo(() => shown.reduce((s, r) => s + Number(r.line.amounts.lc), 0), [shown]);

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
          <div className="bar">
            <label style={{ flex: "1 1 14rem" }}>Søg
              <input type="search" value={filter.search} placeholder="Tekst, bilag, momskode, kostcenter, profitcenter, beløb" onChange={(e) => set("search", e.target.value)} />
            </label>
            <label>Bilagstype<select value={filter.documentType} onChange={(e) => set("documentType", e.target.value)}>{opts((r) => r.line.document_type, false)}</select></label>
            <label>Linjetype<select value={filter.lineType} onChange={(e) => set("lineType", e.target.value)}>{opts((r) => r.line.line_type, false)}</select></label>
            <label>Momskode<select value={filter.taxCode} onChange={(e) => set("taxCode", e.target.value)}>{opts((r) => r.taxCode, true)}</select></label>
            <label>Kostcenter<select value={filter.costCentre} onChange={(e) => set("costCentre", e.target.value)}>{opts((r) => r.costCentre, true)}</select></label>
            <label>Profitcenter<select value={filter.profitCentre} onChange={(e) => set("profitCentre", e.target.value)}>{opts((r) => r.profitCentre, true)}</select></label>
            <label>Retning
              <select value={filter.direction} onChange={(e) => set("direction", e.target.value as LedgerFilter["direction"])}>
                <option value="">Debet og kredit</option><option value="DEBIT">Kun debet</option><option value="CREDIT">Kun kredit</option>
              </select>
            </label>
            <label>Sortér efter
              <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)}>
                {SORT_KEYS.map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
              </select>
            </label>
            <label>Rækkefølge
              <select value={descending ? "desc" : "asc"} onChange={(e) => setDescending(e.target.value === "desc")}>
                <option value="asc">Stigende</option><option value="desc">Faldende</option>
              </select>
            </label>
            {isFiltered(filter) && <button className="link" onClick={() => setFilter(EMPTY_FILTER)}>Nulstil filtre</button>}
          </div>
          <p className="small muted">
            {shown.length} af {rows.length} indlæste linjer{isFiltered(filter) ? `, sum ${fmtAmount(sums.toFixed(2))} (lokal)` : ""}.
            {pages.hasMore && " Søgning og filtre gælder de indlæste linjer: tryk Vis flere for resten."}
            {sortKey !== "date" && " Saldoen er kontoens løbende saldo og læses kun rigtigt i datorækkefølge."}
          </p>
          <table>
            <thead><tr><th>Dato</th><th>Bilag</th><th>Type</th><th>Tekst</th><th>Momskode</th><th>Kostcenter</th><th>Profitcenter</th><th className="num">Beløb (valuta)</th><th className="num">Beløb (lokal)</th><th className="num">Saldo (lokal)</th></tr></thead>
            <tbody>
              {shown.map(({ line: l, taxCode, costCentre, profitCentre }) => (
                <tr key={`${l.document_id}-${l.line_no}`}>
                  <td>{l.posting_date}</td>
                  <td>{l.document_number}</td>
                  <td>{l.document_type}{l.line_type !== "BASE" ? ` ${l.line_type}` : ""}</td>
                  <td>{l.line_text ?? ""}</td>
                  <td>{taxCode}</td>
                  <td>{costCentre}</td>
                  <td>{profitCentre}</td>
                  <td className="num">{fmtAmount(l.amount_tc)} {l.currency_tc}</td>
                  <td className="num">{fmtAmount(l.amounts.lc)}</td>
                  <td className="num">{fmtAmount(l.running_balance.lc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <Empty>Ingen posteringer i perioden.</Empty>}
          {rows.length > 0 && !shown.length && <Empty>Ingen linjer matcher søgning og filtre.</Empty>}
          {pages.hasMore && <p><button className="secondary" onClick={pages.more} disabled={pages.moreBusy}>Vis flere</button></p>}
        </>
      )}
    </>
  );
}
