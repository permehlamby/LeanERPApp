import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useServices } from "./services";
import { useAsync, type Async } from "./hooks";
import type { Account, Company } from "./types";

interface CompanyCtx {
  company: Company;
  accounts: Async<Account[]>;
  accountById: Map<string, Account>;
  label: (accountId: string | null | undefined) => string;
}
const Ctx = createContext<CompanyCtx | null>(null);
export const useCompany = (): CompanyCtx => {
  const c = useContext(Ctx);
  if (!c) throw new Error("No company: render inside CompanyProvider");
  return c;
};

/** The selected company and its chart of accounts, loaded once and shared by every screen. */
export function CompanyProvider({ company, children }: { company: Company; children: ReactNode }) {
  const { reads } = useServices();
  const raw = useAsync(() => reads.allGlAccounts(company.company_id), [reads, company.company_id]);
  const accounts = useMemo<Async<Account[]>>(() => ({ ...raw, data: raw.data ? (raw.data as Account[]) : undefined }), [raw]);
  const accountById = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.account_id, a])), [accounts.data]);
  const value = useMemo<CompanyCtx>(
    () => ({
      company,
      accounts,
      accountById,
      label: (id) => {
        if (!id) return "";
        const a = accountById.get(id);
        return a ? `${a.account_no} ${a.name}` : id.slice(0, 8);
      },
    }),
    [company, accounts, accountById],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
