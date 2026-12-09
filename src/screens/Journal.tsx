import { Fragment, useEffect, useMemo, useState } from "react";
import { AccountPicker } from "../app/AccountPicker";
import { useServices } from "../app/services";
import { useCompany } from "../app/company";
import { formatCoreError, useAsync, type CoreErrorLike } from "../app/hooks";
import type { DimensionType, DimensionValue, TaxClass, TaxCode } from "../app/types";
import { Empty, Loading, Problem } from "../app/ui";
import { isDecimal, isZero, sumDecimals } from "../journal/decimal";
import { fmtAmount, signedAmount, splitSigned } from "../journal/decimal-ui";
import { fromLineDimensions, toLineDimensions } from "../journal/dimensions";
import { previewTax, type TaxCodeVersion } from "../journal/tax-preview";
import { checkLocally, DOCUMENT_TYPES, isTaxedLine, type DocumentType, type JournalBatch, type JournalLine } from "../journal/journal";
import { detailCount, emptyRow, normAmount, withSignOf, type Row } from "./journal-row";
import { LineDetails } from "./LineDetails";
import { COLUMNS, DEFAULT_COLUMNS, loadColumns, saveColumns, toggleColumn, visibleColumns } from "./line-columns";
import { newBatchFields, type BatchFields, type BatchSummary } from "../journal/journal-repo";
import { postBatch, type PostOutcome } from "../journal/post";

const TYPE_LABEL: Record<DocumentType, string> = {
  JOURNAL: "Finansbilag",
  AP_INVOICE: "Leverandørfaktura",
  AP_CREDIT: "Leverandørkreditnota",
  AR_INVOICE: "Kundefaktura",
  AR_CREDIT: "Kundekreditnota",
  PAYMENT: "Betaling",
};
const AUTO_TAX = new Set<string>(["AR_INVOICE", "AR_CREDIT", "AP_INVOICE", "AP_CREDIT"]);
const NEEDS_PARTNER = new Set<DocumentType>(["AP_INVOICE", "AP_CREDIT", "AR_INVOICE", "AR_CREDIT"]);

export function Journal() {
  const { repo } = useServices();
  const { company } = useCompany();
  const list = useAsync(() => repo.list(company.company_id), [repo, company.company_id]);
  const [selected, setSelected] = useState<string | "new" | null>(null);
  useEffect(() => setSelected(null), [company.company_id]);

  return (
    <section className="journal">
      <h1>Kassekladde</h1>
      <p className="muted">Kladder gemmes i appen og bogføres som ét samlet bilag i kernen, i dit eget navn.</p>
      <div className="split" style={{ marginTop: "1.5rem" }}>
        <div className="list">
          <button className="primary" onClick={() => setSelected("new")} style={{ marginBottom: "1rem" }}>Ny kladde</button>
          <Loading on={list.loading} />
          <Problem error={list.error} />
          {list.data && !list.data.length && <Empty>Ingen kladder endnu.</Empty>}
          {list.data?.map((b) => (
            <button key={b.id} className="item" aria-current={selected === b.id} onClick={() => setSelected(b.id)}>
              <strong>{b.posted_document_number ?? (b.header_text || "Uden tekst")}</strong>
              <div className="small muted">{TYPE_LABEL[b.document_type]} · {b.posting_date} · {b.status === "POSTED" ? "Bogført" : "Åben"}</div>
            </button>
          ))}
        </div>
        <div>
          {selected === null && <Empty>Vælg en kladde eller opret en ny.</Empty>}
          {selected !== null && (
            <Editor key={selected} batchId={selected === "new" ? null : selected} onChanged={() => list.reload()} onSelect={setSelected} />
          )}
        </div>
      </div>
    </section>
  );
}

function Editor({ batchId, onChanged, onSelect }: { batchId: string | null; onChanged: () => void; onSelect: (id: string | "new" | null) => void }) {
  const { repo, call, store, reads } = useServices();
  const { company, accounts, accountById, label } = useCompany();

  const loaded = useAsync(() => (batchId ? repo.get(batchId) : Promise.resolve(null)), [repo, batchId]);
  const partners = useAsync(() => reads.allPartners(), [reads, company.company_id]);
  const taxCodesQ = useAsync(() => reads.allTaxCodes(company.company_id), [reads, company.company_id]);
  const versionsQ = useAsync(() => reads.allTaxCodeVersions(company.company_id), [reads, company.company_id]);
  const taxClassesQ = useAsync(() => reads.allTaxClasses(), [reads]);
  const dimTypesQ = useAsync(() => reads.allDimensionTypes(), [reads]);
  const dimValuesQ = useAsync(() => reads.allDimensionValues(), [reads]);
  const taxCodes = (taxCodesQ.data ?? []) as TaxCode[];
  const taxClasses = (taxClassesQ.data ?? []) as TaxClass[];
  const dimTypes = (dimTypesQ.data ?? []) as DimensionType[];
  // a value is usable when it belongs to no company or to this one (core spec 07)
  const dimValues = useMemo(
    () => ((dimValuesQ.data ?? []) as DimensionValue[]).filter((v) => !v.company_id || v.company_id === company.company_id),
    [dimValuesQ.data, company.company_id],
  );

  const [fields, setFields] = useState<BatchFields>(() => newBatchFields(company.company_id, company.local_currency));
  const [rows, setRows] = useState<Row[]>(() => [emptyRow(), emptyRow()]);
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<PostOutcome | null>(null);
  const [saveError, setSaveError] = useState<unknown>();
  const [chosen, setChosen] = useState<string[]>(loadColumns);
  const pick = (id: string) => setChosen((c) => { const next = toggleColumn(c, id); saveColumns(next); return next; });

  useEffect(() => {
    const d = loaded.data;
    if (!d) return;
    setSummary(d.batch);
    const { id: _id, status: _s, content_version: _v, posted_document_number: _n, last_rejection: _r, updated_at: _u, ...f } = d.batch;
    setFields(f);
    setRows(d.lines.map((l) => ({
      ...emptyRow(),
      accountText: label(l.account_id),
      account_id: l.account_id,
      ...splitSigned(l.amount_tc),
      text: l.line_text ?? "",
      partner_id: l.open_item?.partner_id ?? "",
      due_date: l.open_item?.due_date ?? "",
      tax_code_id: l.tax_code_id ?? "",
      tax_class_id: l.tax_class_id ?? "",
      tax_date: l.tax_date ?? "",
      origin_country: l.origin_country ?? "",
      destination_country: l.destination_country ?? "",
      tax_amount: l.tax_amount_tc ?? "",
      deductible_tax: l.deductible_tax_amount_tc ?? "",
      dims: fromLineDimensions(l.dimensions, dimTypes),
    })));
    // labels and dimension types depend on lists that load separately; map again when they arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded.data, accounts.data, dimTypesQ.data]);

  const readOnly = summary?.status === "POSTED";
  const partnerList = partners.data ?? [];

  const patch = (p: Partial<BatchFields>) => setFields((f) => ({ ...f, ...p }));
  const setRow = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const used = rows.filter((r) => r.account_id || r.debit.trim() || r.credit.trim() || r.accountText.trim());
  const lines: JournalLine[] = used.map((r, i) => {
    const acc = accountById.get(r.account_id);
    const mode = acc?.open_item_mode ?? "NONE";
    // Core rules (JournalDocumentPoster): a control account needs partner and due date, and the partner of the
    // document; an open-item account takes a due date but no partner; other accounts take no open item at all.
    const open_item =
      mode === "CONTROL" ? { partner_id: fields.partner_id || r.partner_id || null, due_date: r.due_date || null }
      : mode === "GL_OPEN_ITEM" ? { partner_id: null, due_date: r.due_date || null }
      : null;
    return {
      line_ref: String(i + 1),
      position: i + 1,
      account_id: r.account_id,
      amount_tc: signedAmount(r.debit, r.credit) ?? "",
      line_text: r.text || null,
      open_item,
      dimensions: toLineDimensions(r.dims, dimTypes),
      tax_code_id: r.tax_code_id || null,
      tax_class_id: r.tax_class_id || null,
      // the tax point follows the posting date unless the line has its own (the core would otherwise take the document date)
      tax_date: r.tax_date || (isTaxedLine({ tax_code_id: r.tax_code_id || null }, acc?.tax_code_rule) ? fields.posting_date : null),
      // a taxed line without a partner needs both countries (TAX.ORIGIN_DESTINATION_REQUIRED): the company's own country unless the line says otherwise
      origin_country: r.origin_country.trim() || (!fields.partner_id && !r.partner_id && isTaxedLine({ tax_code_id: r.tax_code_id || null }, acc?.tax_code_rule) ? company.country_code ?? null : null),
      destination_country: r.destination_country.trim() || (!fields.partner_id && !r.partner_id && isTaxedLine({ tax_code_id: r.tax_code_id || null }, acc?.tax_code_rule) ? company.country_code ?? null : null),
      tax_amount_tc: withSignOf(normAmount(r.tax_amount), signedAmount(r.debit, r.credit) ?? ""),
      deductible_tax_amount_tc: withSignOf(normAmount(r.deductible_tax), signedAmount(r.debit, r.credit) ?? ""),
    };
  });
  const taxedAt = (i: number) => isTaxedLine(lines[i], accountById.get(lines[i].account_id)?.tax_code_rule);
  const taxIsGenerated = lines.some((_, i) => taxedAt(i));
  const asBatch: JournalBatch = { id: batchId ?? "new", ...fields, status: "OPEN", content_version: summary?.content_version ?? 0 };
  const issues = checkLocally(asBatch, lines, { taxIsGenerated });
  const uiIssues: string[] = [];
  used.forEach((r, i) => {
    const n = i + 1;
    const acc = accountById.get(r.account_id);
    if (r.accountText.trim() && !r.account_id) uiIssues.push(`Linje ${n}: kontoen findes ikke i kontoplanen`);
    const a = signedAmount(r.debit, r.credit);
    if (a === null && (r.debit.trim() || r.credit.trim())) uiIssues.push(`Linje ${n}: ugyldigt beløb eller både debet og kredit udfyldt`);
    if (a !== null && isZero(a)) uiIssues.push(`Linje ${n}: beløb mangler`);
    if (a === null && !r.debit.trim() && !r.credit.trim()) uiIssues.push(`Linje ${n}: beløb mangler`);
    if (acc?.currency_code) uiIssues.push(`Linje ${n}: konto ${acc.account_no} har fast valuta, og kernen kan endnu ikke bogføre på den (LIMIT.ACCOUNT_CURRENCY)`);
    if (acc?.open_item_mode === "CONTROL") {
      if (!(fields.partner_id || r.partner_id)) uiIssues.push(`Linje ${n}: partner mangler (kontrolkonto)`);
      if (!r.due_date) uiIssues.push(`Linje ${n}: forfaldsdato mangler (kontrolkonto)`);
    }
    if (acc?.tax_code_rule === "FORBIDDEN" && r.tax_code_id) uiIssues.push(`Linje ${n}: kontoen tillader ikke momskode`);
    // only AR and AP documents let the core choose the VAT code by its rules (transaction type SALES or PURCHASE); on a journal document the line must name the code
    if (acc?.tax_code_rule === "MANDATORY" && !r.tax_code_id && !AUTO_TAX.has(fields.document_type)) uiIssues.push(`Linje ${n}: vælg momskode (kernen kan kun finde momskoden selv på debitor- og kreditorbilag)`);
    if (!taxedAt(i) && (r.tax_amount.trim() || r.deductible_tax.trim())) uiIssues.push(`Linje ${n}: forventet og fradragsberettiget moms kræver en momset linje`);
    for (const [f, v] of [["Forventet moms", r.tax_amount], ["Fradragsberettiget moms", r.deductible_tax]] as const)
      if (v.trim() && !isDecimal(normAmount(v) ?? "")) uiIssues.push(`Linje ${n}: ${f} er ikke et gyldigt tal`);
  });
  const valid = lines.map((l) => l.amount_tc).filter((a) => isDecimal(a));
  const diff = valid.length ? sumDecimals(valid) : "0";
  // the VAT lines the core will add, estimated from the VAT code of each line, so that the difference of the document is readable
  const preview = previewTax(lines.map((l, i) => ({ amount_tc: l.amount_tc, tax_code_id: l.tax_code_id, taxedWithoutCode: taxedAt(i) && !l.tax_code_id })), (versionsQ.data ?? []) as TaxCodeVersion[], fields.posting_date);
  const diffWithTax = valid.length ? sumDecimals([...valid, ...preview.lines.map((p) => p.amount)]) : "0";
  const shown = visibleColumns(chosen, rows.some((r) => (accountById.get(r.account_id)?.open_item_mode ?? "NONE") !== "NONE"));
  const typeOf = (role: string) => dimTypes.find((t) => t.kind === "STANDARD" && t.standard_role === role);
  const nameOf = (x: { code?: string; value_code?: string; description?: string | null; name?: string | null }) => [x.code ?? x.value_code, x.description ?? x.name].filter(Boolean).join(" ");

  /** One cell of an optional column. The same fields are in the details panel; both edit the same row. */
  const cell = (id: string, r: Row, rule: string | undefined, mode: string, taxed: boolean) => {
    const forbidden = rule === "FORBIDDEN";
    const off = readOnly;
    switch (id) {
      case "text": return <input value={r.text} disabled={off} onChange={(e) => setRow(r.key, { text: e.target.value })} aria-label="Linjetekst" />;
      case "partner": return mode === "CONTROL" ? (
        // a control account's open item belongs to the partner of the document, so the header partner decides when it is set
        <select value={fields.partner_id || r.partner_id} disabled={off || Boolean(fields.partner_id)} onChange={(e) => setRow(r.key, { partner_id: e.target.value })} aria-label="Partner">
          <option value="">Vælg</option>
          {partnerList.map((p) => <option key={p.partner_id} value={p.partner_id}>{p.partner_code}</option>)}
        </select>
      ) : null;
      case "due": return mode !== "NONE" ? <input type="date" value={r.due_date} disabled={off} onChange={(e) => setRow(r.key, { due_date: e.target.value })} aria-label="Forfaldsdato" /> : null;
      case "tax_code": return (
        <select value={r.tax_code_id} disabled={off || forbidden} onChange={(e) => setRow(r.key, { tax_code_id: e.target.value })} aria-label="Momskode">
          <option value="">{rule === "MANDATORY" ? (AUTO_TAX.has(fields.document_type) ? "Automatisk" : "Vælg momskode") : "Ingen moms"}</option>
          {taxCodes.map((t) => <option key={t.tax_code_id} value={t.tax_code_id}>{nameOf(t)}</option>)}
        </select>
      );
      case "tax_class": return (
        <select value={r.tax_class_id} disabled={off || forbidden} onChange={(e) => setRow(r.key, { tax_class_id: e.target.value })} aria-label="Momsklasse">
          <option value="">Kontoens standard</option>
          {taxClasses.map((t) => <option key={t.tax_class_id} value={t.tax_class_id}>{nameOf(t)}</option>)}
        </select>
      );
      case "tax_date": return <input type="date" value={r.tax_date || fields.posting_date} disabled={off || forbidden} onChange={(e) => setRow(r.key, { tax_date: e.target.value })} aria-label="Momsdato" />;
      case "origin": return <input value={r.origin_country} maxLength={2} placeholder={company.country_code ?? ""} style={{ width: "3.5rem" }} disabled={off || forbidden} onChange={(e) => setRow(r.key, { origin_country: e.target.value.toUpperCase() })} aria-label="Oprindelsesland" />;
      case "destination": return <input value={r.destination_country} maxLength={2} placeholder={company.country_code ?? ""} style={{ width: "3.5rem" }} disabled={off || forbidden} onChange={(e) => setRow(r.key, { destination_country: e.target.value.toUpperCase() })} aria-label="Bestemmelsesland" />;
      case "tax_amount": return <input className="num" inputMode="decimal" value={r.tax_amount} disabled={off || !taxed} style={{ width: "6rem" }} onChange={(e) => setRow(r.key, { tax_amount: e.target.value })} aria-label="Forventet moms" />;
      case "deductible": return <input className="num" inputMode="decimal" value={r.deductible_tax} disabled={off || !taxed} style={{ width: "6rem" }} onChange={(e) => setRow(r.key, { deductible_tax: e.target.value })} aria-label="Fradragsberettiget moms" />;
      default: {
        const t = typeOf(id.slice(4));
        if (!t) return <span className="small muted">Ingen dimension</span>;
        const values = dimValues.filter((v) => v.dimension_type_id === t.dimension_type_id);
        return (
          <select value={r.dims[t.dimension_type_id] ?? ""} disabled={off || !values.length} aria-label={t.name ?? t.type_code}
            onChange={(e) => setRow(r.key, { dims: { ...r.dims, [t.dimension_type_id]: e.target.value } })}>
            <option value="">{values.length ? "Ingen" : "Ingen værdier"}</option>
            {values.map((v) => <option key={v.dimension_value_id} value={v.dimension_value_id}>{nameOf(v)}</option>)}
          </select>
        );
      }
    }
  };
  const canSave = !readOnly && !busy && uiIssues.length === 0;

  const save = async (): Promise<string | null> => {
    setSaveError(undefined);
    try {
      let id = batchId;
      if (id) await repo.save(id, fields, lines);
      else id = await repo.create(fields, lines);
      onChanged();
      return id;
    } catch (e) {
      setSaveError(e);
      return null;
    }
  };

  const onSave = async () => {
    setBusy(true);
    setOutcome(null);
    const id = await save();
    setBusy(false);
    if (id && !batchId) onSelect(id);
    else if (id) loaded.reload();
  };

  const onPost = async () => {
    setBusy(true);
    setOutcome(null);
    const id = await save();
    if (id) {
      const o = await postBatch({ store, call }, id, { taxIsGenerated });
      setOutcome(o);
      onChanged();
      if (!batchId && o.kind !== "not_found") onSelect(id);
      else loaded.reload();
    }
    setBusy(false);
  };

  const onDelete = async () => {
    if (!batchId || !window.confirm("Slet kladden?")) return;
    setBusy(true);
    try {
      await repo.remove(batchId);
      onChanged();
      onSelect(null);
    } catch (e) {
      setSaveError(e);
    }
    setBusy(false);
  };

  const rejection = summary?.last_rejection as { errors?: CoreErrorLike[] } | null | undefined;

  return (
    <div>
      <Loading on={loaded.loading} />
      <Problem error={loaded.error ?? saveError} />
      {readOnly && <div className="notice">Bogført som bilag <strong>{summary?.posted_document_number}</strong>. En bogført kladde kan ikke ændres. Rettelser sker som tilbageførsel i kernen af en bruger med ret til det.</div>}
      {rejection?.errors?.length && !readOnly && !outcome && (
        <div className="notice bad"><strong>Kernen afviste sidste forsøg</strong><ul>{rejection.errors.map((e, i) => <li key={i}>{formatCoreError(e)}</li>)}</ul></div>
      )}
      <OutcomeView outcome={outcome} />

      <div className="bar">
        <label>Type
          <select value={fields.document_type} disabled={readOnly} onChange={(e) => { const t = e.target.value as DocumentType; patch({ document_type: t, ...(NEEDS_PARTNER.has(t) ? {} : { partner_id: null }) }); }}>
            {DOCUMENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label>Bilagsdato<input type="date" value={fields.document_date} disabled={readOnly} onChange={(e) => patch({ document_date: e.target.value })} /></label>
        <label>Bogføringsdato<input type="date" value={fields.posting_date} disabled={readOnly} onChange={(e) => patch({ posting_date: e.target.value })} /></label>
        <label>Valuta<input value={fields.transaction_currency} disabled={readOnly} maxLength={3} style={{ width: "4.5rem" }} onChange={(e) => patch({ transaction_currency: e.target.value.toUpperCase() })} /></label>
        {NEEDS_PARTNER.has(fields.document_type) && (
          <label>Partner
            <select value={fields.partner_id ?? ""} disabled={readOnly} onChange={(e) => patch({ partner_id: e.target.value || null })}>
              <option value="">Vælg partner</option>
              {partnerList.filter((p) => (fields.document_type.startsWith("AR") ? p.is_customer : p.is_supplier)).map((p) => <option key={p.partner_id} value={p.partner_id}>{p.partner_code}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="bar">
        <label style={{ flex: 1 }}>Bilagstekst<input value={fields.header_text ?? ""} disabled={readOnly} onChange={(e) => patch({ header_text: e.target.value || null })} /></label>
        <label>Ekstern reference<input value={fields.external_reference ?? ""} disabled={readOnly} onChange={(e) => patch({ external_reference: e.target.value || null })} /></label>
      </div>

      <details style={{ margin: "0.5rem 0" }}>
        <summary className="small">Vælg felter på linjerne</summary>
        <div className="bar" style={{ margin: "0.5rem 0" }}>
          {COLUMNS.map((c) => (
            <label key={c.id} style={{ flexDirection: "row", alignItems: "center", gap: "0.4rem" }}>
              <input type="checkbox" checked={chosen.includes(c.id)} onChange={() => pick(c.id)} />
              <span>{c.label}</span>
            </label>
          ))}
          <button className="link" onClick={() => { const d = [...DEFAULT_COLUMNS]; setChosen(d); saveColumns(d); }}>Standard</button>
        </div>
      </details>
      <div className="lines-wrap"><table className="lines">
        <thead><tr><th style={{ width: "22%" }}>Konto</th>{shown.map((c) => <th key={c.id}>{c.label}</th>)}<th className="num">Debet</th><th className="num">Kredit</th><th /></tr></thead>
        <tbody>
          {rows.map((r) => {
            const acc = accountById.get(r.account_id);
            const mode = acc?.open_item_mode ?? "NONE";
            const idx = used.findIndex((u) => u.key === r.key);
            const taxed = idx >= 0 && taxedAt(idx);
            const n = detailCount(r);
            return (
              <Fragment key={r.key}>
                <tr>
                  <td><AccountPicker accounts={accounts.data ?? []} loading={accounts.loading} text={r.accountText} disabled={readOnly} onChange={(text, id) => setRow(r.key, { accountText: text, account_id: id ?? "" })} /></td>
                  {shown.map((c) => <td key={c.id}>{cell(c.id, r, acc?.tax_code_rule, mode, taxed)}</td>)}
                  <td><input className="num" inputMode="decimal" value={r.debit} disabled={readOnly} onChange={(e) => setRow(r.key, { debit: e.target.value, credit: e.target.value ? "" : r.credit })} aria-label="Debet" /></td>
                  <td><input className="num" inputMode="decimal" value={r.credit} disabled={readOnly} onChange={(e) => setRow(r.key, { credit: e.target.value, debit: e.target.value ? "" : r.debit })} aria-label="Kredit" /></td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="link" aria-expanded={r.open} onClick={() => setRow(r.key, { open: !r.open })}>Moms og dimensioner{n ? ` (${n})` : ""}</button>
                    {!readOnly && rows.length > 2 && <> <button className="link" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>Fjern</button></>}
                  </td>
                </tr>
                {preview.lines.filter((p) => p.baseIndex === idx).map((p, k) => (
                  <tr key={`tax-${k}`} className="muted">
                    <td style={{ paddingLeft: "1.5rem" }}>{label(p.account_id)}</td>
                    <td>Moms {p.rate}%{p.reverseCharge ? ", omvendt betalingspligt" : ""} (beregnet)</td>
                    {shown.map((c) => <td key={c.id} />)}
                    <td className="num">{p.amount.startsWith("-") ? "" : fmtAmount(p.amount)}</td>
                    <td className="num">{p.amount.startsWith("-") ? fmtAmount(p.amount.slice(1)) : ""}</td>
                    <td />
                  </tr>
                ))}
                {r.open && (
                  <tr>
                    <td colSpan={shown.length + 4}>
                      <LineDetails
                        row={r}
                        disabled={readOnly}
                        taxCodes={taxCodes}
                        taxClasses={taxClasses}
                        dimensionTypes={dimTypes}
                        dimensionValues={dimValues}
                        accountRule={acc?.tax_code_rule}
                        taxed={taxed}
                        defaultTaxDate={fields.posting_date}
                        partnerless={!fields.partner_id}
                        defaultCountry={company.country_code}
                        autoTaxCode={AUTO_TAX.has(fields.document_type)}
                        onChange={(p) => setRow(r.key, p)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table></div>
      {!readOnly && <p><button className="secondary" onClick={() => setRows((rs) => [...rs, emptyRow()])}>Tilføj linje</button></p>}

      {taxIsGenerated ? (
        <p className={isZero(diffWithTax) && valid.length && !preview.incomplete ? "balance ok" : "balance off"}>
          {preview.lines.length > 0 || preview.incomplete
            ? `Differens inkl. beregnet moms: ${fmtAmount(diffWithTax)} ${fields.transaction_currency}.`
            : `Differens før moms: ${fmtAmount(diff)} ${fields.transaction_currency}.`}
          {" "}De grå momslinjer er beregnet her; kernen tilføjer de rigtige og kontrollerer, at hele bilaget balancerer
          {preview.incomplete ? "; momsen er kun delvist beregnet her (momskode vælges af kernen, eller delvist fradrag), så differensen er vejledende" : "; momsen er beregnet ud fra satsen og kan afvige en øre fra kernens afrunding"}.
        </p>
      ) : (
        <p className={isZero(diff) && valid.length ? "balance ok" : "balance off"}>
          {isZero(diff) ? (valid.length ? "Kladden balancerer." : "") : `Differens ${fmtAmount(diff)} ${fields.transaction_currency}`}
        </p>
      )}
      {!readOnly && (uiIssues.length > 0 || issues.length > 0) && (
        <div className="notice"><ul>{[...uiIssues, ...issues.filter((i) => i.code !== "UNBALANCED").map((i) => i.message)].map((m, i) => <li key={i}>{m}</li>)}</ul></div>
      )}

      {!readOnly && (
        <div className="bar">
          <button className="secondary" disabled={!canSave} onClick={onSave}>Gem kladde</button>
          <button className="primary" disabled={!canSave || issues.length > 0} onClick={onPost}>Bogfør</button>
          {batchId && <button className="link" disabled={busy} onClick={onDelete}>Slet kladde</button>}
        </div>
      )}
      <p className="small muted">
        Partner og forfald vises for konti med åbne poster: en kontrolkonto (debitor eller kreditor) kræver begge, en åben-post-konto kun forfald.
        Moms og dimensioner åbnes pr. linje.
      </p>
    </div>
  );
}

function OutcomeView({ outcome }: { outcome: PostOutcome | null }) {
  if (!outcome) return null;
  const errs = (errors: CoreErrorLike[]) => <ul>{errors.map((e, i) => <li key={i}>{formatCoreError(e)}</li>)}</ul>;
  switch (outcome.kind) {
    case "posted":
      return <div className="notice" role="status">Bogført som bilag <strong>{outcome.document.document_number}</strong>{outcome.replay ? " (kernen havde allerede modtaget det samme bilag)" : ""}.{outcome.warnings.length > 0 && errs(outcome.warnings)}</div>;
    case "posted_unrecorded":
      return <div className="notice bad" role="alert">Kernen har bogført bilag <strong>{outcome.document.document_number}</strong>, men kladden kunne ikke opdateres{outcome.reason === "batch_changed" ? " fordi den blev ændret imens" : ""}. Tryk Bogfør igen for at registrere det. Bilaget bogføres ikke to gange.</div>;
    case "invalid":
      return <div className="notice bad" role="alert"><strong>Kladden er ikke klar</strong><ul>{outcome.issues.map((i, k) => <li key={k}>{i.message}</li>)}</ul></div>;
    case "rejected":
      return <div className="notice bad" role="alert"><strong>Kernen afviste bilaget</strong>{errs(outcome.errors)}</div>;
    case "denied":
      return <div className="notice bad" role="alert"><strong>{outcome.status === 401 ? "Du er ikke logget korrekt ind i kernen" : "Du har ikke ret til at bogføre"}</strong>{errs(outcome.errors)}</div>;
    case "unknown":
      return <div className="notice bad" role="alert">Resultatet er uvist ({outcome.error}). Intet er registreret i kladden. Tryk Bogfør igen: kernen bogfører ikke det samme bilag to gange.</div>;
    case "already_posted":
      return <div className="notice">Kladden er allerede bogført.</div>;
    case "not_found":
      return <div className="notice bad">Kladden findes ikke.</div>;
  }
}
