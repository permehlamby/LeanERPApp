import { Fragment, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "../supabase";
import { ServicesProvider, useServices } from "./services";
import { CompanyProvider, useCompany } from "./company";
import { useAsync } from "./hooks";
import { asRows, type Company } from "./types";
import { Loading, Problem } from "./ui";
import { ChartOfAccounts } from "../screens/ChartOfAccounts";
import { Postings } from "../screens/Postings";
import { ArAp } from "../screens/ArAp";
import { TrialBalance } from "../screens/TrialBalance";
import { Journal } from "../screens/Journal";
import { Organisation } from "../screens/Organisation";
import { ThemeSwitch } from "./ThemeSwitch";
import { LangSwitch } from "./LangSwitch";
import { applyUserPrefs } from "./userPrefs";

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const prefsUser = session?.user.id;
  useEffect(() => { if (session) applyUserPrefs(session); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsUser]);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!supabaseConfigured) {
    return <div className="login"><h1>Finance</h1><div className="notice bad">Mangler VITE_APP_SUPABASE_URL og VITE_APP_SUPABASE_ANON_KEY (se .env.example).</div></div>;
  }
  if (session === undefined) return null;
  if (!session) return <Login />;
  return (
    <ServicesProvider userEmail={session.user.email ?? session.user.id}>
      <Shell />
    </ServicesProvider>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form className="login" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError(null);
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
      setBusy(false);
    }}>
      <h1>Finance<span style={{ color: "var(--blue-green)" }}>_</span></h1>
      <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></label>
      <label>Adgangskode<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
      {error && <div className="notice bad" role="alert">{error}</div>}
      <button className="primary" disabled={busy}>Log ind</button>
    </form>
  );
}

const TABS = [
  ["accounts", "Kontoplan"],
  ["postings", "Posteringer"],
  ["arap", "Debitorer og kreditorer"],
  ["tb", "Saldobalance"],
  ["journal", "Kassekladde"],
  ["org", "Organisation"],
] as const;
type Tab = (typeof TABS)[number][0];
// Gruppeoverskrifter vises kun i temaer med sidenavigation.
const GROUP_START: Partial<Record<Tab, string>> = { accounts: "Hovedbog", arap: "Debitor og kreditor", org: "Opsætning" };

function Shell() {
  const { reads, userEmail } = useServices();
  const companies = useAsync(() => reads.companies(), [reads]);
  const list = asRows<Company>(companies.data);
  const [companyId, setCompanyId] = useState<string>("");
  const [tab, setTab] = useState<Tab>("accounts");
  const [ledgerAccount, setLedgerAccount] = useState<string | null>(null);

  useEffect(() => {
    if (!companyId && list.length) setCompanyId(list[0].company_id);
  }, [list, companyId]);
  const company = list.find((c) => c.company_id === companyId);

  return (
    <>
      <header className="top">
        <span className="brand">Finance<i>_</i></span>
        <label className="small">
          Selskab{" "}
          <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} aria-label="Selskab">
            {list.map((c) => <option key={c.company_id} value={c.company_id}>{c.company_code} {c.legal_name}</option>)}
          </select>
        </label>
        <span className="spacer" />
        <LangSwitch />
        <ThemeSwitch />
        <span className="small muted">{userEmail}</span>
        <button className="secondary" onClick={() => supabase.auth.signOut()}>Log ud</button>
      </header>
      <div className="body">
      <nav className="nav" aria-label="Hovedmenu">
        {TABS.map(([k, label]) => (
          <Fragment key={k}>
            {GROUP_START[k] && <span className="nav-group">{GROUP_START[k]}</span>}
            <button aria-current={tab === k} onClick={() => setTab(k)}>{label}</button>
          </Fragment>
        ))}
      </nav>
      <main>
        <Loading on={companies.loading} />
        <Problem error={companies.error} />
        {!companies.loading && !companies.error && !company && <p className="muted">Ingen selskaber er synlige for din bruger.</p>}
        {company && (
          <CompanyProvider company={company}>
            <Screen tab={tab} ledgerAccount={ledgerAccount} openLedger={(id) => { setLedgerAccount(id); setTab("postings"); }} />
          </CompanyProvider>
        )}
      </main>
      </div>
    </>
  );
}

function Screen({ tab, ledgerAccount, openLedger }: { tab: Tab; ledgerAccount: string | null; openLedger: (accountId: string) => void }) {
  const { accounts } = useCompany();
  return (
    <>
      <Problem error={accounts.error} />
      {tab === "accounts" && <ChartOfAccounts onOpenLedger={openLedger} />}
      {tab === "postings" && <Postings initialAccountId={ledgerAccount} />}
      {tab === "arap" && <ArAp />}
      {tab === "tb" && <TrialBalance />}
      {tab === "journal" && <Journal />}
      {tab === "org" && <Organisation />}
    </>
  );
}
