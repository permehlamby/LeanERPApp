import { useMemo, useRef, useState } from "react";
import type { Account, TaxClass } from "../app/types";
import { Problem } from "../app/ui";
import type { AccountFields } from "../core/writes";
import { changedFields } from "../core/writes";

const TYPES: [string, string][] = [["ASSET", "Aktiv"], ["LIABILITY", "Passiv"], ["EQUITY", "Egenkapital"], ["REVENUE", "Indtægt"], ["EXPENSE", "Omkostning"]];
const MODES: [string, string][] = [["NONE", "Ingen"], ["CONTROL", "Kontrolkonto (debitor/kreditor)"], ["GL_OPEN_ITEM", "Åbne poster"]];
const RULES: [string, string][] = [["OPTIONAL", "Moms tilladt"], ["MANDATORY", "Moms påkrævet"], ["FORBIDDEN", "Ingen moms"]];

export type FormAccount = Account & Partial<Pick<AccountFields, "account_group" | "standard_account_code" | "revalue_flag" | "valid_from" | "valid_to">> & { row_version?: number };

export const blankFields = (): AccountFields => ({
  account_no: "", name: "", account_type: "REVENUE", account_group: null, standard_account_code: null, open_item_mode: "NONE", currency_code: null,
  revalue_flag: false, tax_code_rule: "OPTIONAL", default_tax_class_id: null, posting_blocked: false, valid_from: "1900-01-01", valid_to: null,
});

export const fieldsOf = (a: FormAccount): AccountFields => ({
  account_no: a.account_no, name: a.name, account_type: a.account_type, account_group: a.account_group ?? null, standard_account_code: a.standard_account_code ?? null,
  open_item_mode: a.open_item_mode ?? "NONE", currency_code: a.currency_code ?? null, revalue_flag: a.revalue_flag ?? false, tax_code_rule: a.tax_code_rule ?? "OPTIONAL",
  default_tax_class_id: a.default_tax_class_id ?? null, posting_blocked: a.posting_blocked ?? false, valid_from: a.valid_from ?? "1900-01-01", valid_to: a.valid_to ?? null,
});

interface Props {
  /** The account being maintained, or null for a new one. */
  account: FormAccount | null;
  taxClasses: TaxClass[];
  onSave: (fields: Partial<AccountFields>, key: string) => Promise<void>;
  onDeactivate?: (key: string) => Promise<void>;
  onReactivate?: (key: string) => Promise<void>;
  onCancel: () => void;
}

/** Create or maintain one account. The core decides what is allowed (number, type, open items and currency are fixed once the account has postings). */
export function AccountForm({ account, taxClasses, onSave, onDeactivate, onReactivate, onCancel }: Props) {
  const initial = useMemo(() => (account ? fieldsOf(account) : blankFields()), [account]);
  const [f, setF] = useState<AccountFields>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  // One key per submitted content: a retry after a lost answer cannot create the account twice.
  const key = useRef(crypto.randomUUID());
  const set = <K extends keyof AccountFields>(k: K, v: AccountFields[K]) => { setF((x) => ({ ...x, [k]: v })); key.current = crypto.randomUUID(); };
  const balanceSheet = ["ASSET", "LIABILITY", "EQUITY"].includes(f.account_type);
  const diff = account ? changedFields(initial, f) : f;
  const nothing = account && Object.keys(diff).length === 0;
  const inactive = account?.active === false;

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError(undefined);
    try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const text = (v: string | null) => v ?? "";
  const nul = (s: string) => (s.trim() ? s.trim() : null);

  return (
    <form className="notice" onSubmit={(e) => { e.preventDefault(); void act(() => onSave(diff, key.current)); }}>
      <h2>{account ? `Vedligehold konto ${account.account_no}` : "Ny konto"}{inactive ? " (inaktiv)" : ""}</h2>
      <div className="bar">
        <label>Kontonummer<input value={f.account_no} onChange={(e) => set("account_no", e.target.value)} required /></label>
        <label>Navn<input value={f.name} maxLength={100} onChange={(e) => set("name", e.target.value)} required style={{ width: "20rem" }} /></label>
        <label>Type
          <select value={f.account_type} onChange={(e) => set("account_type", e.target.value)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label>Åbne poster
          <select value={f.open_item_mode} onChange={(e) => set("open_item_mode", e.target.value)}>{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label>Valuta (kun denne)<input value={text(f.currency_code)} maxLength={3} placeholder="Alle" style={{ width: "5rem" }} onChange={(e) => set("currency_code", nul(e.target.value.toUpperCase()))} /></label>
      </div>
      <div className="bar">
        <label>Moms på kontoen
          <select value={f.tax_code_rule} onChange={(e) => set("tax_code_rule", e.target.value)}>{RULES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label>Standard momsklasse
          <select value={text(f.default_tax_class_id)} onChange={(e) => set("default_tax_class_id", nul(e.target.value))}>
            <option value="">Ingen</option>
            {taxClasses.map((t) => <option key={t.tax_class_id} value={t.tax_class_id}>{[t.code, t.description ?? t.name].filter(Boolean).join(" ")}</option>)}
          </select>
        </label>
        <label>Kontogruppe<input value={text(f.account_group)} onChange={(e) => set("account_group", nul(e.target.value))} /></label>
        <label>Standardkonto (SAF-T)<input value={text(f.standard_account_code)} onChange={(e) => set("standard_account_code", nul(e.target.value))} /></label>
      </div>
      <div className="bar">
        <label>Gyldig fra<input type="date" value={f.valid_from} onChange={(e) => set("valid_from", e.target.value)} required /></label>
        <label>Gyldig til<input type="date" value={text(f.valid_to)} onChange={(e) => set("valid_to", nul(e.target.value))} /></label>
        <label><span>Spærret for bogføring</span><input type="checkbox" checked={f.posting_blocked} onChange={(e) => set("posting_blocked", e.target.checked)} /></label>
        <label><span>Omvurderes (kun balancekonti)</span><input type="checkbox" checked={f.revalue_flag} disabled={!balanceSheet} onChange={(e) => set("revalue_flag", e.target.checked)} /></label>
      </div>
      <p className="small muted">Kontonummer, type, åbne poster og valuta kan ikke ændres, når kontoen har posteringer. Kernen afviser ændringen med en forklaring.</p>
      <Problem error={error} />
      <div className="bar">
        <button type="submit" disabled={busy || !!nothing}>{account ? "Gem ændringer" : "Opret konto"}</button>
        <button type="button" className="link" onClick={onCancel} disabled={busy}>Annullér</button>
        {account && !inactive && onDeactivate && <button type="button" className="link" disabled={busy} onClick={() => void act(() => onDeactivate(crypto.randomUUID()))}>Deaktivér konto</button>}
        {account && inactive && onReactivate && <button type="button" className="link" disabled={busy} onClick={() => void act(() => onReactivate(crypto.randomUUID()))}>Genaktivér konto</button>}
      </div>
    </form>
  );
}
