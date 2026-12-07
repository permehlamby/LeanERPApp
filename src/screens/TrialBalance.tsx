import { useEffect, useState } from "react";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { useAsync } from "../app/hooks";
import { asRows, type FiscalYear } from "../app/types";
import { Empty, Loading, Problem } from "../app/ui";
import { fmtAmount } from "../journal/decimal-ui";

export function TrialBalance() {
  const { reads } = useServices();
  const { company } = useCompany();
  const years = useAsync(() => reads.fiscalYears(company.company_id), [reads, company.company_id]);
  const list = asRows<FiscalYear>(years.data).sort((a, b) => b.fiscal_year - a.fiscal_year);
  const [year, setYear] = useState<number | null>(null);
  const [fromP, setFromP] = useState(1);
  const [toP, setToP] = useState(12);
  useEffect(() => { if (year === null && list.length) setYear(list[0].fiscal_year); }, [list, year]);

  const tb = useAsync(
    () => reads.trialBalance({ company_id: company.company_id, fiscal_year: year!, from_period: fromP, to_period: toP, include_special_periods: false }),
    [reads, company.company_id, year, fromP, toP],
    year !== null,
  );

  return (
    <section>
      <h1>Saldobalance</h1>
      <div className="bar">
        <label>Regnskabsår
          <select value={year ?? ""} onChange={(e) => setYear(Number(e.target.value))}>
            {list.map((y) => <option key={y.fiscal_year} value={y.fiscal_year}>{y.fiscal_year}{y.status === "CLOSED" ? " (afsluttet)" : ""}</option>)}
          </select>
        </label>
        <label>Fra periode<input type="number" min={1} max={16} value={fromP} onChange={(e) => setFromP(Number(e.target.value))} style={{ width: "5rem" }} /></label>
        <label>Til periode<input type="number" min={1} max={16} value={toP} onChange={(e) => setToP(Number(e.target.value))} style={{ width: "5rem" }} /></label>
      </div>
      <Problem error={years.error} />
      {!years.loading && !list.length && !years.error && <Empty>Ingen regnskabsår er oprettet.</Empty>}
      <Loading on={tb.loading} />
      <Problem error={tb.error} />
      {tb.data && (
        <>
          <p className={tb.data.foots ? "balance ok" : "balance off"}>{tb.data.foots ? "Saldobalancen stemmer." : "Saldobalancen stemmer ikke. Kontakt økonomi."} Beløb i {tb.data.currencies.lc}.</p>
          <table>
            <thead><tr><th>Konto</th><th>Navn</th><th className="num">Primo</th><th className="num">Debet</th><th className="num">Kredit</th><th className="num">Ultimo</th></tr></thead>
            <tbody>
              {tb.data.rows.map((r) => (
                <tr key={r.account_id}>
                  <td>{r.account_no}</td><td>{r.name}</td>
                  <td className="num">{fmtAmount(r.opening.lc)}</td>
                  <td className="num">{fmtAmount(r.debit.lc)}</td>
                  <td className="num">{fmtAmount(r.credit.lc)}</td>
                  <td className="num">{fmtAmount(r.closing.lc)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={3}><strong>I alt</strong></td>
                <td className="num"><strong>{fmtAmount(tb.data.total_debit.lc)}</strong></td>
                <td className="num"><strong>{fmtAmount(tb.data.total_credit.lc)}</strong></td>
                <td />
              </tr>
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
