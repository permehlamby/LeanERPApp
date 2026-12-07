import { useEffect, useMemo, useState } from "react";
import { useCompany } from "../app/company";
import { useAsync } from "../app/hooks";
import { useServices } from "../app/services";
import type { Account, TaxClass } from "../app/types";
import { Empty, Loading, Problem } from "../app/ui";
import { AccountForm, type FormAccount } from "./AccountForm";

const TYPE: Record<string, string> = { ASSET: "Aktiv", LIABILITY: "Passiv", EQUITY: "Egenkapital", REVENUE: "Indtægt", EXPENSE: "Omkostning" };
const MODE: Record<string, string> = { NONE: "", CONTROL: "Kontrolkonto (debitor/kreditor)", GL_OPEN_ITEM: "Åbne poster" };
const RULE: Record<string, string> = { MANDATORY: "Påkrævet", OPTIONAL: "Tilladt", FORBIDDEN: "Ingen moms" };

type VersionHolder = { row_version?: number | string; row?: { row_version?: number | string }; result?: { row_version?: number | string } };
/** The row version of a master row as the core returns it (directly, or inside a wrapper on a single read). */
const versionOf = (x: unknown): number | undefined => {
  const o = x as VersionHolder | null;
  const v = o?.row_version ?? o?.row?.row_version ?? o?.result?.row_version;
  return v === undefined ? undefined : Number(v);
};

export function ChartOfAccounts({ onOpenLedger }: { onOpenLedger: (accountId: string) => void }) {
  const { company, accounts: shared } = useCompany();
  const { reads, accountWrites, permissions } = useServices();
  const [q, setQ] = useState("");
  const [inactive, setInactive] = useState(false);
  const [canWrite, setCanWrite] = useState(false);
  const [editing, setEditing] = useState<{ account: FormAccount | null } | null>(null);
  const [loadError, setLoadError] = useState<unknown>();
  const [saved, setSaved] = useState("");

  useEffect(() => { void permissions().then((p) => setCanWrite(p.includes("write.config"))); }, [permissions]);
  // Inactive accounts are only read when asked for; the shared list (active accounts) feeds the other screens.
  const all = useAsync(() => reads.allGlAccounts(company.company_id, true), [reads, company.company_id], inactive);
  const classes = useAsync(() => reads.allTaxClasses(), [reads], canWrite);
  const source = inactive ? ((all.data ?? []) as Account[]) : (shared.data ?? []);
  const loading = inactive ? all.loading : shared.loading;

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const sorted = [...source].sort((a, b) => a.account_no.localeCompare(b.account_no, undefined, { numeric: true }));
    return needle ? sorted.filter((a) => a.account_no.toLowerCase().includes(needle) || a.name.toLowerCase().includes(needle)) : sorted;
  }, [source, q]);

  const refresh = () => { shared.reload(); all.reload(); };

  /** A fresh read of the row before editing: the version the core checks against must be the current one. */
  const open = async (a: Account) => {
    setLoadError(undefined); setSaved("");
    try {
      const fresh = (await reads.glAccount(a.account_id)) as Record<string, unknown>;
      const row = (fresh.row ?? fresh.result ?? fresh) as Record<string, unknown>;
      setEditing({ account: { ...a, ...row, row_version: versionOf(fresh) } as FormAccount });
    } catch (e) { setLoadError(e); }
  };

  const version = (a: FormAccount): number => {
    if (a.row_version === undefined || Number.isNaN(a.row_version)) throw new Error("Kontoens rækkeversion kunne ikke læses fra kernen");
    return a.row_version;
  };

  return (
    <section>
      <h1>Kontoplan</h1>
      <p className="muted">{company.company_code} {company.legal_name}. Kontoplanen læses fra kernen{canWrite ? "; du kan oprette og vedligeholde konti her" : " og kan ikke ændres her (du har ikke tilladelsen write.config)"}.</p>
      <div className="bar">
        <label>Søg konto<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nummer eller navn" /></label>
        <label><span>Vis også inaktive</span><input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} /></label>
        <span className="small muted">{rows.length} konti</span>
        {canWrite && !editing && <button onClick={() => { setSaved(""); setEditing({ account: null }); }}>Ny konto</button>}
      </div>
      {saved && <div className="notice">{saved}</div>}
      <Problem error={loadError} />
      {editing && (
        <AccountForm
          key={editing.account?.account_id ?? "new"}
          account={editing.account}
          taxClasses={(classes.data ?? []) as TaxClass[]}
          onCancel={() => setEditing(null)}
          onSave={async (fields, key) => {
            const a = editing.account;
            const r = a ? await accountWrites.update(a.account_id, version(a), fields, key) : await accountWrites.create(company.company_id, fields, key);
            setSaved(a ? `Konto ${a.account_no} er gemt (version ${r.row_version}).` : "Kontoen er oprettet.");
            setEditing(null); refresh();
          }}
          onDeactivate={editing.account ? async (key) => {
            const a = editing.account!;
            await accountWrites.deactivate(a.account_id, version(a), "MAINTENANCE", key);
            setSaved(`Konto ${a.account_no} er deaktiveret.`); setEditing(null); refresh();
          } : undefined}
          onReactivate={editing.account ? async (key) => {
            const a = editing.account!;
            await accountWrites.reactivate(a.account_id, version(a), "MAINTENANCE", key);
            setSaved(`Konto ${a.account_no} er genaktiveret.`); setEditing(null); refresh();
          } : undefined}
        />
      )}
      <Loading on={loading} />
      {!loading && !rows.length && <Empty>Ingen konti.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Konto</th><th>Navn</th><th>Type</th><th>Åbne poster</th><th>Moms</th><th>Valuta</th><th /></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.account_id} className={a.active === false ? "muted" : undefined}>
                <td>{a.account_no}</td>
                <td>{a.name}{a.active === false ? " (inaktiv)" : ""}{a.posting_blocked ? " (spærret)" : ""}</td>
                <td>{TYPE[a.account_type] ?? a.account_type}</td>
                <td>{MODE[a.open_item_mode ?? "NONE"] ?? a.open_item_mode}</td>
                <td>{a.tax_account ? "Momskonto" : RULE[a.tax_code_rule ?? ""] ?? ""}</td>
                <td>{a.currency_code ?? ""}</td>
                <td className="num">
                  {canWrite && <button className="link" onClick={() => void open(a)}>Vedligehold</button>}{" "}
                  <button className="link" onClick={() => onOpenLedger(a.account_id)}>Kontokort</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
