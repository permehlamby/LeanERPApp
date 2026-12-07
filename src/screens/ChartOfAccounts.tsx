import { useMemo, useState } from "react";
import { useCompany } from "../app/company";
import { Empty, Loading } from "../app/ui";

const TYPE: Record<string, string> = { ASSET: "Aktiv", LIABILITY: "Passiv", EQUITY: "Egenkapital", REVENUE: "Indtægt", EXPENSE: "Omkostning" };
const MODE: Record<string, string> = { NONE: "", CONTROL: "Kontrolkonto (debitor/kreditor)", GL_OPEN_ITEM: "Åbne poster" };

export function ChartOfAccounts({ onOpenLedger }: { onOpenLedger: (accountId: string) => void }) {
  const { company, accounts } = useCompany();
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const all = [...(accounts.data ?? [])].sort((a, b) => a.account_no.localeCompare(b.account_no, undefined, { numeric: true }));
    return needle ? all.filter((a) => a.account_no.toLowerCase().includes(needle) || a.name.toLowerCase().includes(needle)) : all;
  }, [accounts.data, q]);

  return (
    <section>
      <h1>Kontoplan</h1>
      <p className="muted">{company.company_code} {company.legal_name}. Kontoplanen læses fra kernen og kan ikke ændres her.</p>
      <div className="bar">
        <label>Søg konto<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nummer eller navn" /></label>
        <span className="small muted">{rows.length} konti</span>
      </div>
      <Loading on={accounts.loading} />
      {!accounts.loading && !rows.length && <Empty>Ingen konti.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Konto</th><th>Navn</th><th>Type</th><th>Åbne poster</th><th>Valuta</th><th /></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.account_id}>
                <td>{a.account_no}</td>
                <td>{a.name}</td>
                <td>{TYPE[a.account_type] ?? a.account_type}</td>
                <td>{MODE[a.open_item_mode ?? "NONE"] ?? a.open_item_mode}</td>
                <td>{a.currency_code ?? ""}</td>
                <td className="num"><button className="link" onClick={() => onOpenLedger(a.account_id)}>Kontokort</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
