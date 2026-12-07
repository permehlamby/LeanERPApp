import { useMemo, useState } from "react";
import type { Account } from "./types";

interface Props {
  accounts: Account[];
  loading: boolean;
  text: string;
  disabled?: boolean;
  /** Called while typing (accountId null: no account chosen yet) and when a suggestion is chosen. */
  onChange: (text: string, accountId: string | null) => void;
}

const MAX = 40;
const labelOf = (a: Account) => `${a.account_no} ${a.name ?? ""}`.trim();

/** A search box over the chart of accounts. Type part of the number or the name, then pick a suggestion. */
export function AccountPicker({ accounts, loading, text, disabled, onChange }: Props) {
  const [open, setOpen] = useState(false);
  // Blocked accounts and VAT accounts (tax lines only) cannot be posted to directly.
  const usable = useMemo(() => accounts.filter((a) => !a.posting_blocked && !a.tax_account), [accounts]);
  const matches = useMemo(() => {
    const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
    const list = terms.length ? usable.filter((a) => terms.every((t) => labelOf(a).toLowerCase().includes(t))) : usable;
    return list.slice(0, MAX);
  }, [usable, text]);

  const pick = (a: Account) => {
    onChange(labelOf(a), a.account_id);
    setOpen(false);
  };

  return (
    <div className="picker">
      <input
        value={text}
        disabled={disabled}
        placeholder={loading ? "Henter kontoplan..." : "Nummer eller navn"}
        onChange={(e) => { onChange(e.target.value, null); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && matches.length) { e.preventDefault(); pick(matches[0]); }
          if (e.key === "Escape") setOpen(false);
        }}
        aria-label="Konto"
        autoComplete="off"
      />
      {open && !disabled && (
        <ul role="listbox">
          {loading && <li className="muted">Henter kontoplan...</li>}
          {!loading && !accounts.length && <li className="muted">Kontoplanen er tom for dette selskab</li>}
          {!loading && accounts.length > 0 && !matches.length && <li className="muted">Ingen konti passer</li>}
          {matches.map((a) => (
            <li key={a.account_id} role="option" onMouseDown={(e) => { e.preventDefault(); pick(a); }}>{labelOf(a)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
