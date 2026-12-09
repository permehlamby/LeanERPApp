import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CoreError } from "../core/client";
import { useAsync } from "../app/hooks";
import { useServices } from "../app/services";
import type { Company, CompanyGroup, DimensionType, DimensionValue, GroupMembership } from "../app/types";
import { Empty, Loading, Problem } from "../app/ui";
import { requireVersion, rowOf, versionOf } from "../app/version";
import { diffOf, type CopySetupResult, type Readiness, type CompanyCreateFields, type CompanyFields, type GroupFields, type ValueFields } from "../core/writes";

const PARTS = [
  ["groups", "Firmakodegrupper"],
  ["companies", "Firmakoder"],
  ["profit", "Profitcentre"],
  ["cost", "Kostcentre"],
] as const;
type Part = (typeof PARTS)[number][0];

export function Organisation() {
  const { permissions } = useServices();
  const [part, setPart] = useState<Part>("groups");
  const [perms, setPerms] = useState<string[]>([]);
  useEffect(() => { void permissions().then(setPerms); }, [permissions]);
  const canConfig = perms.includes("write.config");
  const canMaster = perms.includes("write.master");
  const canActivate = perms.includes("company.activate");
  const canPeriods = perms.includes("period.admin");
  const canCopy = perms.includes("company.copy_setup");
  return (
    <section>
      <h1>Organisation</h1>
      <p className="muted">Firmakodegrupper, firmakoder, profitcentre og kostcentre læses fra kernen. Hvad du kan ændre, afhænger af tilladelserne i din token.</p>
      <p className="small muted">Tilladelser i din token: {perms.length ? perms.join(", ") : "ingen (log ud og ind igen)"}</p>
      <nav className="nav" aria-label="Organisation">
        {PARTS.map(([k, label]) => <button key={k} aria-current={part === k} onClick={() => setPart(k)}>{label}</button>)}
      </nav>
      {part === "groups" && <Groups canWrite={canConfig} />}
      {part === "companies" && <Companies canWrite={canConfig} canActivate={canActivate} canPeriods={canPeriods} canCopy={canCopy} />}
      {part === "profit" && <Centres role="PROFIT_CENTER" title="Profitcenter" plural="profitcentre" canWrite={canMaster} />}
      {part === "cost" && <Centres role="COST_CENTER" title="Kostcenter" plural="kostcentre" canWrite={canMaster} />}
    </section>
  );
}

/** One form's state: the fields, a busy flag, the last error, and one idempotency key per content (a retry after a lost answer cannot create twice). */
function useForm<T extends object>(initial: T) {
  const [f, setF] = useState<T>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const key = useRef(crypto.randomUUID());
  const set = <K extends keyof T>(k: K, v: T[K]) => { setF((x) => ({ ...x, [k]: v })); key.current = crypto.randomUUID(); };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError(undefined);
    try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return { f, set, busy, error, act, key };
}

const nul = (s: string) => (s.trim() ? s.trim() : null);
const text = (v: string | null | undefined) => v ?? "";

function FormShell({ title, error, children, actions, onSubmit }: { title: string; error: unknown; children: ReactNode; actions: ReactNode; onSubmit: () => void }) {
  return (
    <form className="notice" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <h2>{title}</h2>
      {children}
      <Problem error={error} />
      <div className="bar">{actions}</div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Company groups
// ---------------------------------------------------------------------------------------------------------------------------------
type EditGroup = { group: CompanyGroup | null };

function Groups({ canWrite }: { canWrite: boolean }) {
  const { reads, organisationWrites: w } = useServices();
  const groups = useAsync(() => reads.allCompanyGroups(true), [reads]);
  const members = useAsync(() => reads.allGroupMemberships(), [reads]);
  const companies = useAsync(() => reads.allCompanies(), [reads]);
  const [editing, setEditing] = useState<EditGroup | null>(null);
  const [loadError, setLoadError] = useState<unknown>();
  const [saved, setSaved] = useState("");
  const rows = useMemo(() => [...((groups.data ?? []) as CompanyGroup[])].sort((a, b) => a.group_code.localeCompare(b.group_code)), [groups.data]);
  const names = useMemo(() => new Map(((companies.data ?? []) as Company[]).map((c) => [c.company_id, c.company_code])), [companies.data]);
  const today = new Date().toISOString().slice(0, 10);
  const current = (g: CompanyGroup) => ((members.data ?? []) as GroupMembership[])
    .filter((m) => m.group_id === g.group_id && m.valid_from <= today && (!m.valid_to || m.valid_to > today))
    .map((m) => names.get(m.company_id) ?? m.company_id).sort();
  const refresh = () => { groups.reload(); members.reload(); };

  const open = async (g: CompanyGroup) => {
    setLoadError(undefined); setSaved("");
    try {
      const fresh = await reads.companyGroup(g.group_id);
      setEditing({ group: { ...g, ...rowOf<CompanyGroup>(fresh), row_version: versionOf(fresh) } });
    } catch (e) { setLoadError(e); }
  };

  return (
    <>
      <div className="bar">
        <span className="small muted">{rows.length} grupper</span>
        {canWrite && !editing && <button onClick={() => { setSaved(""); setEditing({ group: null }); }}>Ny firmakodegruppe</button>}
      </div>
      {!canWrite && <p className="small muted">Du har ikke tilladelsen write.config og kan kun se grupperne.</p>}
      {saved && <div className="notice">{saved}</div>}
      <Problem error={loadError ?? groups.error} />
      {editing && (
        <GroupForm
          key={editing.group?.group_id ?? "new"}
          group={editing.group}
          onCancel={() => setEditing(null)}
          onSave={async (fields, key) => {
            const g = editing.group;
            const r = g ? await w.updateGroup(g.group_id, requireVersion(g.row_version, "Gruppen"), fields, key) : await w.createGroup(fields, key);
            setSaved(g ? `Gruppe ${g.group_code} er gemt (version ${r.row_version}).` : "Gruppen er oprettet.");
            setEditing(null); refresh();
          }}
          onStatus={editing.group ? async (deactivate, key) => {
            const g = editing.group!;
            const v = requireVersion(g.row_version, "Gruppen");
            if (deactivate) await w.deactivateGroup(g.group_id, v, "MAINTENANCE", key); else await w.reactivateGroup(g.group_id, v, "MAINTENANCE", key);
            setSaved(`Gruppe ${g.group_code} er ${deactivate ? "deaktiveret" : "genaktiveret"}.`); setEditing(null); refresh();
          } : undefined}
        />
      )}
      <Loading on={groups.loading} />
      {!groups.loading && !rows.length && <Empty>Ingen firmakodegrupper.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Kode</th><th>Navn</th><th>Gruppevaluta</th><th>Lageromkostning</th><th>Firmakoder i dag</th><th /></tr></thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.group_id} className={g.active === false ? "muted" : undefined}>
                <td>{g.group_code}</td>
                <td>{g.name}{g.active === false ? " (inaktiv)" : ""}</td>
                <td>{g.group_currency}</td>
                <td>{g.inventory_cost_scope === "WAREHOUSE" ? "Pr. lager" : "Pr. selskab"}</td>
                <td>{current(g).join(", ")}</td>
                <td className="num">{canWrite && <button className="link" onClick={() => void open(g)}>Vedligehold</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function GroupForm({ group, onSave, onStatus, onCancel }: {
  group: CompanyGroup | null;
  onSave: (fields: Partial<GroupFields>, key: string) => Promise<void>;
  onStatus?: (deactivate: boolean, key: string) => Promise<void>;
  onCancel: () => void;
}) {
  const initial: GroupFields = useMemo(() => ({
    group_code: group?.group_code ?? "", name: group?.name ?? "", group_currency: group?.group_currency ?? "DKK", inventory_cost_scope: group?.inventory_cost_scope ?? "COMPANY",
  }), [group]);
  const { f, set, busy, error, act, key } = useForm<GroupFields>(initial);
  const diff = group ? diffOf(initial, f) : f;
  const nothing = !!group && Object.keys(diff).length === 0;
  const inactive = group?.active === false;
  return (
    <FormShell
      title={group ? `Vedligehold gruppe ${group.group_code}${inactive ? " (inaktiv)" : ""}` : "Ny firmakodegruppe"}
      error={error}
      onSubmit={() => void act(() => onSave(diff, key.current))}
      actions={<>
        <button type="submit" disabled={busy || nothing}>{group ? "Gem ændringer" : "Opret gruppe"}</button>
        <button type="button" className="link" onClick={onCancel} disabled={busy}>Annullér</button>
        {group && onStatus && <button type="button" className="link" disabled={busy} onClick={() => void act(() => onStatus(!inactive, crypto.randomUUID()))}>{inactive ? "Genaktivér gruppe" : "Deaktivér gruppe"}</button>}
      </>}
    >
      <div className="bar">
        <label>Gruppekode<input value={f.group_code} maxLength={50} onChange={(e) => set("group_code", e.target.value)} required /></label>
        <label>Navn<input value={f.name} maxLength={100} onChange={(e) => set("name", e.target.value)} required style={{ width: "20rem" }} /></label>
        <label>Gruppevaluta<input value={f.group_currency} maxLength={3} style={{ width: "5rem" }} onChange={(e) => set("group_currency", e.target.value.toUpperCase())} required /></label>
        <label>Lageromkostning
          <select value={f.inventory_cost_scope} onChange={(e) => set("inventory_cost_scope", e.target.value)}>
            <option value="COMPANY">Pr. selskab</option><option value="WAREHOUSE">Pr. lager</option>
          </select>
        </label>
      </div>
      <p className="small muted">Gruppevalutaen kan ikke ændres, når gruppen har medlemmer, og lageromkostningen ikke, når et medlem har lagerbevægelser. En gruppe med aktuelle medlemmer kan ikke deaktiveres.</p>
    </FormShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Companies (company codes)
// ---------------------------------------------------------------------------------------------------------------------------------
function Companies({ canWrite, canActivate, canPeriods, canCopy }: { canWrite: boolean; canActivate: boolean; canPeriods: boolean; canCopy: boolean }) {
  const { reads, organisationWrites: w } = useServices();
  const companies = useAsync(() => reads.allCompanies(), [reads]);
  const groups = useAsync(() => reads.allCompanyGroups(true), [reads]);
  const members = useAsync(() => reads.allGroupMemberships(), [reads]);
  const [editing, setEditing] = useState<Company | null>(null);
  const [creating, setCreating] = useState(false);
  const [loadError, setLoadError] = useState<unknown>();
  const [saved, setSaved] = useState("");
  const rows = useMemo(() => [...((companies.data ?? []) as Company[])].sort((a, b) => a.company_code.localeCompare(b.company_code)), [companies.data]);
  const groupName = useMemo(() => new Map(((groups.data ?? []) as CompanyGroup[]).map((g) => [g.group_id, g.group_code])), [groups.data]);
  const today = new Date().toISOString().slice(0, 10);
  const membershipOf = (c: Company) =>
    ((members.data ?? []) as GroupMembership[]).find((x) => x.company_id === c.company_id && x.valid_from <= today && (!x.valid_to || x.valid_to > today));
  const groupOf = (c: Company) => {
    const m = membershipOf(c);
    return m ? groupName.get(m.group_id) ?? m.group_id : "";
  };
  const activeGroups = ((groups.data ?? []) as CompanyGroup[]).filter((g) => g.active !== false);
  const refresh = () => { companies.reload(); members.reload(); };

  const open = async (c: Company) => {
    setLoadError(undefined); setSaved("");
    try {
      const fresh = await reads.company(c.company_id);
      setEditing({ ...c, ...rowOf<Company>(fresh), row_version: versionOf(fresh) });
    } catch (e) { setLoadError(e); }
  };

  return (
    <>
      <div className="bar">
        <span className="small muted">{rows.length} firmakoder</span>
        {canWrite && !editing && !creating && <button onClick={() => { setSaved(""); setCreating(true); }}>Ny firmakode</button>}
      </div>
      <p className="small muted">En ny firmakode oprettes som kladde med hovedbog, regnskabskalender og evt. gruppe. Den aktiveres under Vedligehold, når kernens klarhedskontrol er bestået (landepakken indlæses i platformens kommandolinje). Land, valuta og kalender kan ikke ændres bagefter.</p>
      {!canWrite && <p className="small muted">Du har ikke tilladelsen write.config og kan kun se selskaberne.</p>}
      {saved && <div className="notice">{saved}</div>}
      <Problem error={loadError ?? companies.error} />
      {creating && (
        <NewCompanyForm
          groups={activeGroups}
          onCancel={() => setCreating(false)}
          onSave={async (fields, firstMonth, groupId, validFrom, key) => {
            await w.createCompany(fields, firstMonth, groupId, validFrom, key);
            setSaved(`Firmakode ${fields.company_code} er oprettet som kladde.`);
            setCreating(false); refresh();
          }}
        />
      )}
      {editing && (
        <AssignGroup
          key={"g" + editing.company_id}
          company={editing}
          groups={activeGroups}
          currentGroupId={membershipOf(editing)?.group_id ?? null}
          onAssign={async (groupId, validFrom, key) => {
            await w.assignGroup(editing.company_id, groupId, validFrom, key);
            setSaved(`Firmakode ${editing.company_code} er flyttet til gruppen fra ${validFrom}.`);
            setEditing(null); refresh();
          }}
        />
      )}
      {editing && editing.status === "DRAFT" && (
        <CopySetup key={"c" + editing.company_id} target={editing} sources={rows.filter((c) => c.company_id !== editing.company_id)} canCopy={canCopy} onDone={refresh} />
      )}
      {editing && <FiscalYears key={"y" + editing.company_id} company={editing} canOpen={canPeriods} />}
      {editing && editing.status === "DRAFT" && (
        <ActivateCompany
          key={"a" + editing.company_id}
          company={editing}
          canActivate={canActivate}
          onActivated={() => { setSaved(`Firmakode ${editing.company_code} er aktiveret.`); setEditing(null); companies.reload(); }}
        />
      )}
      {editing && (
        <CompanyForm
          key={editing.company_id}
          company={editing}
          onCancel={() => setEditing(null)}
          onSave={async (fields, key) => {
            const r = await w.updateCompany(editing.company_id, requireVersion(editing.row_version, "Selskabet"), fields, key);
            setSaved(`Firmakode ${editing.company_code} er gemt (version ${r.row_version}).`);
            setEditing(null); companies.reload();
          }}
        />
      )}
      <Loading on={companies.loading} />
      {!companies.loading && !rows.length && <Empty>Ingen firmakoder.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Firmakode</th><th>Juridisk navn</th><th>Land</th><th>Valuta</th><th>Status</th><th>Gruppe</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.company_id} className={c.status === "INACTIVE" ? "muted" : undefined}>
                <td>{c.company_code}</td><td>{c.legal_name}</td><td>{c.country_code ?? ""}</td><td>{c.local_currency}</td>
                <td>{({ ACTIVE: "Aktiv", DRAFT: "Kladde", INACTIVE: "Inaktiv" } as Record<string, string>)[c.status ?? ""] ?? c.status ?? ""}</td>
                <td>{groupOf(c)}</td>
                <td className="num">{canWrite && <button className="link" onClick={() => void open(c)}>Vedligehold</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

const ACTION_TEXT: Record<string, string> = { CREATED: "Oprettet", WOULD_CREATE: "Ville blive oprettet", SKIPPED_EXISTS: "Findes allerede", NOT_COPIED: "Kopieres ikke" };

/**
 * Copies the basic set-up (chart, number series, company setting, retention, order setting, account determination, roles, VAT registration, keys, tax codes,
 * determination rules) from another company to this DRAFT company. A dry run lists what would be created; the copy itself is enabled only for the inputs that
 * were previewed. It never changes what the target already has.
 */
function CopySetup({ target, sources, canCopy, onDone }: { target: Company; sources: Company[]; canCopy: boolean; onDone: () => void }) {
  const { organisationWrites: w } = useServices();
  const { f, set, busy, error, act } = useForm({ source: "", start: `${new Date().getFullYear()}-01-01`, vat_id: "", filing: "", ec: "", correction: "" });
  const [result, setResult] = useState<CopySetupResult | null>(null);
  const [previewOf, setPreviewOf] = useState("");
  const dryKey = useRef(crypto.randomUUID());
  const runKey = useRef(crypto.randomUUID());
  const sig = JSON.stringify(f);
  const same = sources.filter((c) => !c.country_code || !target.country_code || c.country_code === target.country_code);
  const body = (dry: boolean) => ({
    source_company_id: f.source, target_company_id: target.company_id, first_fiscal_year_start: f.start, dry_run: dry,
    ...(f.vat_id.trim() ? { vat_id: f.vat_id.trim() } : {}), ...(f.filing ? { filing_frequency: f.filing } : {}),
    ...(f.ec ? { ec_list_frequency: f.ec } : {}), ...(f.correction ? { correction_method: f.correction } : {}),
  });
  const update = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { set(k, v); dryKey.current = crypto.randomUUID(); runKey.current = crypto.randomUUID(); setPreviewOf(""); };
  const preview = () => act(async () => { setResult(await w.copySetup(body(true), dryKey.current)); setPreviewOf(sig); });
  const copy = () => act(async () => { const r = await w.copySetup(body(false), runKey.current); setResult(r); setPreviewOf(""); onDone(); });
  const groups = useMemo(() => {
    const m = new Map<string, Record<string, number>>();
    for (const i of result?.items ?? []) { const g = m.get(i.entity_type) ?? {}; g[i.action] = (g[i.action] ?? 0) + 1; m.set(i.entity_type, g); }
    return [...m.entries()];
  }, [result]);
  return (
    <FormShell
      title={`Kopiér opsætning til firmakode ${target.company_code}`}
      error={error}
      onSubmit={() => void copy()}
      actions={<>
        <button type="button" onClick={() => void preview()} disabled={busy || !f.source || !canCopy}>Forhåndsvis</button>
        <button type="submit" disabled={busy || !canCopy || !f.source || previewOf !== sig || result?.dry_run !== true}>Kopiér opsætning</button>
      </>}
    >
      <p className="small muted">Kopierer kontoplan, nummerserier, firmaindstilling, opbevaring, ordreindstilling, kontobestemmelse, kontoroller og moms (registrering, fradragsnøgler, momskoder, regler) fra en anden firmakode i samme land. Findes noget allerede, bliver det ikke ændret. Satser for delvis fradrag, dimensioner, bankkonti og partnere kopieres ikke.</p>
      {!canCopy && <p className="small muted">Du har ikke tilladelsen company.copy_setup.</p>}
      <div className="bar">
        <label>Kopiér fra
          <select value={f.source} onChange={(e) => update("source", e.target.value)}>
            <option value="">Vælg firmakode</option>
            {same.map((c) => <option key={c.company_id} value={c.company_id}>{c.company_code} {c.legal_name}</option>)}
          </select>
        </label>
        <label>Gælder fra (første regnskabsår)<input type="date" value={f.start} onChange={(e) => update("start", e.target.value)} required /></label>
        <label>Momsnummer (CVR) for {target.company_code}<input value={f.vat_id} maxLength={30} placeholder="Kræves, hvis kilden har moms" onChange={(e) => update("vat_id", e.target.value)} /></label>
        <label>Momsperiode
          <select value={f.filing} onChange={(e) => update("filing", e.target.value)}>
            <option value="">Som kilden</option><option value="MONTHLY">Måned</option><option value="QUARTERLY">Kvartal</option><option value="HALF_YEARLY">Halvår</option>
          </select>
        </label>
      </div>
      {result && (
        <div className="notice">
          <strong>{result.dry_run ? "Forhåndsvisning" : "Kopieret"}: {result.created} {result.dry_run ? "ville blive oprettet" : "oprettet"}, {result.skipped} fandtes allerede.</strong>
          <table>
            <thead><tr><th>Type</th><th>Handling</th></tr></thead>
            <tbody>
              {groups.map(([type, g]) => (
                <tr key={type}><td>{type}</td><td>{Object.entries(g).map(([a, n]) => `${n} ${ACTION_TEXT[a] ?? a}`).join(", ")}</td></tr>
              ))}
            </tbody>
          </table>
          {result.items.filter((i) => i.action === "NOT_COPIED").length > 0 && (
            <ul className="small">{result.items.filter((i) => i.action === "NOT_COPIED").map((i, k) => <li key={k}>{i.entity_type} {i.key !== "all" ? i.key : ""}: {i.detail}</li>)}</ul>
          )}
          {!result.dry_run && <p className="small">Åbn derefter et regnskabsår og aktivér firmakoden.</p>}
        </div>
      )}
    </FormShell>
  );
}

/** The fiscal years of a company and the form that opens the next one (fiscal-years:open, period.admin). A company cannot be activated before one is open. */
function FiscalYears({ company, canOpen }: { company: Company; canOpen: boolean }) {
  const { reads, organisationWrites: w } = useServices();
  const years = useAsync(() => reads.fiscalYears(company.company_id), [reads, company.company_id]);
  const rows = ((years.data?.items ?? []) as { fiscal_year: number; status: string }[]);
  const nextYear = rows.length ? Math.max(...rows.map((r) => r.fiscal_year)) + 1 : new Date().getFullYear();
  const { f, set, busy, error, act, key } = useForm({ year: nextYear, start: "" });
  const [done, setDone] = useState("");
  return (
    <FormShell
      title={`Regnskabsår for firmakode ${company.company_code}`}
      error={error}
      onSubmit={() => void act(async () => {
        const r = await w.openFiscalYear(company.company_id, f.year, f.start || null, key.current);
        setDone(`Regnskabsår ${r.fiscal_year} er åbnet (${r.start_date} til ${r.end_date}, ${r.periods.length} perioder).`);
        years.reload();
        set("year", r.fiscal_year + 1);
      })}
      actions={<button type="submit" disabled={busy || !canOpen}>Åbn regnskabsår</button>}
    >
      <Problem error={years.error} />
      <p className="small">{rows.length ? `Åbnet: ${rows.map((r) => `${r.fiscal_year} (${r.status})`).join(", ")}` : "Ingen regnskabsår er åbnet endnu."}</p>
      {!canOpen && <p className="small muted">Du har ikke tilladelsen period.admin og kan kun se regnskabsårene.</p>}
      {done && <p className="small">{done}</p>}
      <div className="bar">
        <label>Regnskabsår<input type="number" value={f.year} min={1900} max={2200} onChange={(e) => set("year", Number(e.target.value))} required style={{ width: "6rem" }} /></label>
        <label>Startdato (kun hvis kalenderen ikke bestemmer den)<input type="date" value={f.start} onChange={(e) => set("start", e.target.value)} /></label>
      </div>
    </FormShell>
  );
}

const CHECK_HELP: Record<string, string> = {
  LEDGER: "LEDGER: virksomheden har ingen standardhovedbog",
  FISCAL_YEAR_OPEN: "FISCAL_YEAR_OPEN: intet åbent regnskabsår (åbn et under Regnskabsår ovenfor)",
  COMPANY_SETTING_VERSION: "COMPANY_SETTING_VERSION: ingen gældende firmaindstilling (landepakken er ikke indlæst)",
  RETENTION_RULES: "RETENTION_RULES: opbevaringsregel for hovedbog og juridisk snapshot mangler (kopiér opsætning eller indlæs landepakken)",
  ROLES: "ROLES: kontoroller er ikke tildelt (kopiér opsætning eller indlæs landepakken)",
  ROLE_ACCOUNT_RULES: "ROLE_ACCOUNT_RULES: en kontorolle peger på en konto, der ikke opfylder rollens regler",
  SERIES_ASSIGNED_JOURNAL: "SERIES_ASSIGNED_JOURNAL: ingen nummerserie til kassekladden (landepakken er ikke indlæst)",
};

/** Checks the readiness list of the core (companies:check-readiness) and activates a DRAFT company. Activation also creates the ledger chain heads and cannot be undone here. */
function ActivateCompany({ company, canActivate, onActivated }: { company: Company; canActivate: boolean; onActivated: () => void }) {
  const { organisationWrites: w } = useServices();
  const { busy, error, act, key } = useForm({});
  const [report, setReport] = useState<Readiness | null>(null);
  const [missing, setMissing] = useState<string[] | null>(null);
  // Not ready is an answer, not a failure: the core rejects it with one CONFIG.COMPANY_NOT_READY error per failed check.
  const check = () => act(async () => {
    setReport(null); setMissing(null);
    try { setReport(await w.checkReadiness(company.company_id)); }
    catch (e) {
      const errs = e instanceof CoreError ? ((e.problem as { errors?: { code: string; params?: { check?: string } | null }[] } | null)?.errors ?? []) : [];
      const failed = errs.filter((x) => x.code === "CONFIG.COMPANY_NOT_READY").map((x) => {
        const detail = (x.params as { detail?: string | null } | null | undefined)?.detail;
        const check = String(x.params?.check ?? "");
        return detail ? `${check}: ${detail}` : check;
      });
      if (!failed.length) throw e;
      setMissing(failed);
    }
  });
  const activate = () => act(async () => { await w.activateCompany(company.company_id, key.current); onActivated(); });
  return (
    <FormShell
      title={`Aktivér firmakode ${company.company_code}`}
      error={error}
      onSubmit={() => void activate()}
      actions={<>
        <button type="button" onClick={() => void check()} disabled={busy}>Kontrollér klarhed</button>
        <button type="submit" disabled={busy || !canActivate || !report?.ready}>Aktivér firmakode</button>
      </>}
    >
      <p className="small muted">Kladden accepterer konfiguration men ingen bogføring. Aktivering opretter hovedbogens kæde og kan ikke fortrydes her.</p>
      {!canActivate && <p className="small muted">Du har ikke tilladelsen company.activate og kan kun kontrollere klarheden.</p>}
      {report && (
        <ul className="small">
          {report.checks.map((c) => (
            <li key={c.check}>{c.passed ? "✓" : c.is_warning ? "!" : "✗"} {c.check}{c.detail ? ` – ${c.detail}` : ""}</li>
          ))}
        </ul>
      )}
      {missing && (
        <div className="notice">
          <strong>Ikke klar til aktivering. Mangler:</strong>
          <ul className="small">{missing.map((m) => <li key={m}>{CHECK_HELP[m.split(":")[0]] ? CHECK_HELP[m.split(":")[0]] + (m.includes(":") ? " (" + m.split(": ").slice(1).join(": ") + ")" : "") : m}</li>)}</ul>
        </div>
      )}
      {report && <p className="small">{report.ready ? "Klar til aktivering." : "Ikke klar: ret de punkter, der er markeret med ✗."}</p>}
    </FormShell>
  );
}

function NewCompanyForm({ groups, onSave, onCancel }: {
  groups: CompanyGroup[];
  onSave: (fields: Partial<CompanyCreateFields>, firstMonth: number, groupId: string | null, validFrom: string, key: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { f, set, busy, error, act, key } = useForm({
    company_code: "", legal_name: "", country_code: "DK", local_currency: "DKK", reporting_currency: "", legal_registration_id: "", electronic_address: "",
    first_month: 1, group_id: "", valid_from: new Date().toISOString().slice(0, 10),
  });
  const fields = (): Partial<CompanyCreateFields> => ({
    company_code: f.company_code.trim(), legal_name: f.legal_name.trim(), country_code: f.country_code, local_currency: f.local_currency,
    ...(f.reporting_currency ? { reporting_currency: f.reporting_currency } : {}),
    ...(f.legal_registration_id.trim() ? { legal_registration_id: f.legal_registration_id.trim() } : {}),
    ...(f.electronic_address.trim() ? { electronic_address: f.electronic_address.trim() } : {}),
  });
  return (
    <FormShell
      title="Ny firmakode"
      error={error}
      onSubmit={() => void act(() => onSave(fields(), f.first_month, f.group_id || null, f.valid_from, key.current))}
      actions={<>
        <button type="submit" disabled={busy}>Opret firmakode</button>
        <button type="button" className="link" onClick={onCancel} disabled={busy}>Annullér</button>
      </>}
    >
      <div className="bar">
        <label>Firmakode<input value={f.company_code} maxLength={50} onChange={(e) => set("company_code", e.target.value)} required /></label>
        <label>Juridisk navn<input value={f.legal_name} maxLength={200} onChange={(e) => set("legal_name", e.target.value)} required style={{ width: "24rem" }} /></label>
        <label>Land<input value={f.country_code} maxLength={2} style={{ width: "4rem" }} onChange={(e) => set("country_code", e.target.value.toUpperCase())} required /></label>
        <label>Lokal valuta<input value={f.local_currency} maxLength={3} style={{ width: "5rem" }} onChange={(e) => set("local_currency", e.target.value.toUpperCase())} required /></label>
        <label>Rapporteringsvaluta<input value={f.reporting_currency} maxLength={3} placeholder="Ingen" style={{ width: "6rem" }} onChange={(e) => set("reporting_currency", e.target.value.toUpperCase())} /></label>
      </div>
      <div className="bar">
        <label>Regnskabsårets første måned
          <select value={f.first_month} onChange={(e) => set("first_month", Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{new Date(2000, i, 1).toLocaleString("da-DK", { month: "long" })}</option>)}
          </select>
        </label>
        <label>Gruppe
          <select value={f.group_id} onChange={(e) => set("group_id", e.target.value)}>
            <option value="">Ingen</option>
            {groups.map((g) => <option key={g.group_id} value={g.group_id}>{g.group_code} {g.name}</option>)}
          </select>
        </label>
        <label>Medlem fra<input type="date" value={f.valid_from} onChange={(e) => set("valid_from", e.target.value)} required /></label>
        <label>Registreringsnr. (CVR)<input value={f.legal_registration_id} maxLength={50} onChange={(e) => set("legal_registration_id", e.target.value)} /></label>
        <label>Elektronisk adresse<input value={f.electronic_address} maxLength={100} onChange={(e) => set("electronic_address", e.target.value)} /></label>
      </div>
      <p className="small muted">Valutaerne skal være slået til for tenanten. Kernen afviser en ukendt kode, et land der ikke findes, eller en firmakode der allerede bruges.</p>
    </FormShell>
  );
}

/** Moves a company to a group from a date: the membership in force ends that day and the new one starts (a company is in one group at a time). */
function AssignGroup({ company, groups, currentGroupId, onAssign }: {
  company: Company;
  groups: CompanyGroup[];
  currentGroupId: string | null;
  onAssign: (groupId: string, validFrom: string, key: string) => Promise<void>;
}) {
  const { f, set, busy, error, act, key } = useForm({ group_id: "", valid_from: new Date().toISOString().slice(0, 10) });
  const current = groups.find((g) => g.group_id === currentGroupId);
  return (
    <FormShell
      title={`Gruppe for firmakode ${company.company_code}`}
      error={error}
      onSubmit={() => void act(() => onAssign(f.group_id, f.valid_from, key.current))}
      actions={<button type="submit" disabled={busy || !f.group_id || f.group_id === currentGroupId}>Flyt til gruppe</button>}
    >
      <div className="bar">
        <span className="small">Nuværende gruppe: {current ? `${current.group_code} ${current.name}` : currentGroupId ? "en inaktiv gruppe" : "ingen"}</span>
        <label>Ny gruppe
          <select value={f.group_id} onChange={(e) => set("group_id", e.target.value)}>
            <option value="">Vælg gruppe</option>
            {groups.map((g) => <option key={g.group_id} value={g.group_id}>{g.group_code} {g.name}</option>)}
          </select>
        </label>
        <label>Fra dato<input type="date" value={f.valid_from} onChange={(e) => set("valid_from", e.target.value)} required /></label>
      </div>
    </FormShell>
  );
}

function CompanyForm({ company, onSave, onCancel }: { company: Company; onSave: (fields: Partial<CompanyFields>, key: string) => Promise<void>; onCancel: () => void }) {
  const initial: CompanyFields = useMemo(() => ({
    legal_name: company.legal_name, legal_registration_id: company.legal_registration_id ?? null, legal_registration_scheme: company.legal_registration_scheme ?? null,
    electronic_address: company.electronic_address ?? null, electronic_address_scheme: company.electronic_address_scheme ?? null,
  }), [company]);
  const { f, set, busy, error, act, key } = useForm<CompanyFields>(initial);
  const diff = diffOf(initial, f);
  return (
    <FormShell
      title={`Vedligehold firmakode ${company.company_code}`}
      error={error}
      onSubmit={() => void act(() => onSave(diff, key.current))}
      actions={<>
        <button type="submit" disabled={busy || Object.keys(diff).length === 0}>Gem ændringer</button>
        <button type="button" className="link" onClick={onCancel} disabled={busy}>Annullér</button>
      </>}
    >
      <div className="bar">
        <label>Juridisk navn<input value={f.legal_name} maxLength={200} onChange={(e) => set("legal_name", e.target.value)} required style={{ width: "24rem" }} /></label>
        <label>Registreringsnr. (CVR)<input value={text(f.legal_registration_id)} maxLength={50} onChange={(e) => set("legal_registration_id", nul(e.target.value))} /></label>
        <label>Registreringsskema<input value={text(f.legal_registration_scheme)} maxLength={50} onChange={(e) => set("legal_registration_scheme", nul(e.target.value))} /></label>
      </div>
      <div className="bar">
        <label>Elektronisk adresse (EAN/Peppol)<input value={text(f.electronic_address)} maxLength={100} onChange={(e) => set("electronic_address", nul(e.target.value))} /></label>
        <label>Adresseskema<input value={text(f.electronic_address_scheme)} maxLength={50} onChange={(e) => set("electronic_address_scheme", nul(e.target.value))} /></label>
      </div>
    </FormShell>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Profit centres and cost centres: values of the standard dimension type with that role
// ---------------------------------------------------------------------------------------------------------------------------------
function Centres({ role, title, plural, canWrite }: { role: "PROFIT_CENTER" | "COST_CENTER"; title: string; plural: string; canWrite: boolean }) {
  const { reads, organisationWrites: w } = useServices();
  const types = useAsync(() => reads.allDimensionTypes(), [reads]);
  const values = useAsync(() => reads.allDimensionValues(true), [reads]);
  const companies = useAsync(() => reads.allCompanies(), [reads]);
  const [editing, setEditing] = useState<{ value: DimensionValue | null } | null>(null);
  const [loadError, setLoadError] = useState<unknown>();
  const [saved, setSaved] = useState("");
  const type = ((types.data ?? []) as DimensionType[]).find((t) => t.standard_role === role);
  const list = ((companies.data ?? []) as Company[]);
  const code = useMemo(() => new Map(list.map((c) => [c.company_id, c.company_code])), [list]);
  const rows = useMemo(
    () => ((values.data ?? []) as DimensionValue[]).filter((v) => type && v.dimension_type_id === type.dimension_type_id).sort((a, b) => a.value_code.localeCompare(b.value_code, undefined, { numeric: true })),
    [values.data, type],
  );

  const open = async (v: DimensionValue) => {
    setLoadError(undefined); setSaved("");
    try {
      const fresh = await reads.dimensionValue(v.dimension_value_id);
      setEditing({ value: { ...v, ...rowOf<DimensionValue>(fresh), row_version: versionOf(fresh) } });
    } catch (e) { setLoadError(e); }
  };

  return (
    <>
      <div className="bar">
        <span className="small muted">{rows.length} {plural}</span>
        {type && !editing && (
          <button disabled={!canWrite} title={canWrite ? undefined : "Kræver tilladelsen write.master"} onClick={() => { setSaved(""); setEditing({ value: null }); }}>Nyt {title.toLowerCase()}</button>
        )}
      </div>
      {!canWrite && <p className="small muted">Du har ikke tilladelsen write.master og kan kun se {plural}.</p>}
      {!types.loading && !type && <div className="notice bad">Kernen har ingen dimensionstype med rollen {role}.</div>}
      {saved && <div className="notice">{saved}</div>}
      <Problem error={loadError ?? types.error ?? values.error} />
      {editing && type && (
        <CentreForm
          key={editing.value?.dimension_value_id ?? "new"}
          title={title}
          value={editing.value}
          companies={list}
          siblings={rows}
          onCancel={() => setEditing(null)}
          onSave={async (fields, key) => {
            const v = editing.value;
            const r = v
              ? await w.updateValue(v.dimension_value_id, requireVersion(v.row_version, title), fields, key)
              : await w.createValue({ ...fields, dimension_type_id: type.dimension_type_id }, key);
            setSaved(v ? `${title} ${v.value_code} er gemt (version ${r.row_version}).` : `${title}et er oprettet.`);
            setEditing(null); values.reload();
          }}
          onStatus={editing.value ? async (deactivate, key) => {
            const v = editing.value!;
            const ver = requireVersion(v.row_version, title);
            if (deactivate) await w.deactivateValue(v.dimension_value_id, ver, "MAINTENANCE", key); else await w.reactivateValue(v.dimension_value_id, ver, "MAINTENANCE", key);
            setSaved(`${title} ${v.value_code} er ${deactivate ? "deaktiveret" : "genaktiveret"}.`); setEditing(null); values.reload();
          } : undefined}
        />
      )}
      <Loading on={values.loading || types.loading} />
      {!values.loading && type && !rows.length && <Empty>Ingen {plural}.</Empty>}
      {rows.length > 0 && (
        <table>
          <thead><tr><th>Kode</th><th>Navn</th><th>Selskab</th><th>Overordnet</th><th>Gyldig</th><th /></tr></thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.dimension_value_id} className={v.active === false ? "muted" : undefined}>
                <td>{v.value_code}</td>
                <td>{v.name ?? ""}{v.active === false ? " (inaktiv)" : ""}</td>
                <td>{v.company_id ? code.get(v.company_id) ?? v.company_id : "Alle selskaber"}</td>
                <td>{rows.find((p) => p.dimension_value_id === v.parent_value_id)?.value_code ?? ""}</td>
                <td>{v.valid_from ?? ""}{v.valid_to ? ` til ${v.valid_to}` : ""}</td>
                <td className="num">{canWrite && <button className="link" onClick={() => void open(v)}>Vedligehold</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

type CentreFields = Omit<ValueFields, "dimension_type_id">;

function CentreForm({ title, value, companies, siblings, onSave, onStatus, onCancel }: {
  title: string;
  value: DimensionValue | null;
  companies: Company[];
  siblings: DimensionValue[];
  onSave: (fields: Partial<CentreFields>, key: string) => Promise<void>;
  onStatus?: (deactivate: boolean, key: string) => Promise<void>;
  onCancel: () => void;
}) {
  const initial: CentreFields = useMemo(() => ({
    company_id: value?.company_id ?? null, value_code: value?.value_code ?? "", name: value?.name ?? "", parent_value_id: value?.parent_value_id ?? null,
    valid_from: value?.valid_from ?? "1900-01-01", valid_to: value?.valid_to ?? null,
  }), [value]);
  const { f, set, busy, error, act, key } = useForm<CentreFields>(initial);
  const diff = value ? diffOf(initial, f) : f;
  const nothing = !!value && Object.keys(diff).length === 0;
  const inactive = value?.active === false;
  return (
    <FormShell
      title={value ? `Vedligehold ${title.toLowerCase()} ${value.value_code}${inactive ? " (inaktiv)" : ""}` : `Nyt ${title.toLowerCase()}`}
      error={error}
      onSubmit={() => void act(() => onSave(diff, key.current))}
      actions={<>
        <button type="submit" disabled={busy || nothing}>{value ? "Gem ændringer" : "Opret"}</button>
        <button type="button" className="link" onClick={onCancel} disabled={busy}>Annullér</button>
        {value && onStatus && <button type="button" className="link" disabled={busy} onClick={() => void act(() => onStatus(!inactive, crypto.randomUUID()))}>{inactive ? "Genaktivér" : "Deaktivér"}</button>}
      </>}
    >
      <div className="bar">
        <label>Kode<input value={f.value_code} maxLength={50} onChange={(e) => set("value_code", e.target.value)} required /></label>
        <label>Navn<input value={f.name} maxLength={100} onChange={(e) => set("name", e.target.value)} required style={{ width: "20rem" }} /></label>
        <label>Selskab
          <select value={text(f.company_id)} onChange={(e) => set("company_id", nul(e.target.value))}>
            <option value="">Alle selskaber</option>
            {companies.map((c) => <option key={c.company_id} value={c.company_id}>{c.company_code} {c.legal_name}</option>)}
          </select>
        </label>
        <label>Overordnet
          <select value={text(f.parent_value_id)} onChange={(e) => set("parent_value_id", nul(e.target.value))}>
            <option value="">Ingen</option>
            {siblings.filter((s) => s.dimension_value_id !== value?.dimension_value_id).map((s) => <option key={s.dimension_value_id} value={s.dimension_value_id}>{s.value_code} {s.name ?? ""}</option>)}
          </select>
        </label>
      </div>
      <div className="bar">
        <label>Gyldig fra<input type="date" value={f.valid_from} onChange={(e) => set("valid_from", e.target.value)} required /></label>
        <label>Gyldig til<input type="date" value={text(f.valid_to)} onChange={(e) => set("valid_to", nul(e.target.value))} /></label>
      </div>
      <p className="small muted">Kernen afviser ændringer, der strider mod bogførte linjer, med en forklaring. Et {title.toLowerCase()} uden selskab kan bruges i alle selskaber.</p>
    </FormShell>
  );
}
