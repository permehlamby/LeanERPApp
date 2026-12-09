import type { DimensionType, DimensionValue, TaxClass, TaxCode } from "../app/types";
import type { Row } from "./journal-row";

interface Props {
  row: Row;
  disabled: boolean;
  taxCodes: TaxCode[];
  taxClasses: TaxClass[];
  dimensionTypes: DimensionType[];
  /** Values already limited to the company (company_id null or equal). */
  dimensionValues: DimensionValue[];
  accountRule: string | undefined; // MANDATORY, OPTIONAL, FORBIDDEN
  taxed: boolean;
  /** The tax date used when the line has none of its own: the posting date of the document. */
  defaultTaxDate: string;
  /** No partner on the document: the core then needs origin and destination country on a taxed line. */
  partnerless: boolean;
  /** The company's country: used for origin and destination of a taxed line without a partner when the fields are left empty. */
  defaultCountry?: string;
  /** The core finds the VAT code by its rules only on AR and AP documents; elsewhere the line must name it. */
  autoTaxCode?: boolean;
  onChange: (patch: Partial<Row>) => void;
}

const nameOf = (x: { code?: string; type_code?: string; value_code?: string; description?: string | null; name?: string | null }) =>
  [x.code ?? x.type_code ?? x.value_code, x.description ?? x.name].filter(Boolean).join(" ");

/** VAT and dimension fields of one journal line. Rules of the account are enforced by the core and shown from its answer. */
export function LineDetails({ row, disabled, taxCodes, taxClasses, dimensionTypes, dimensionValues, accountRule, taxed, defaultTaxDate, partnerless, defaultCountry, autoTaxCode = true, onChange }: Props) {
  const types = [...dimensionTypes].sort((a, b) => (a.kind === b.kind ? a.type_code.localeCompare(b.type_code) : a.kind === "STANDARD" ? -1 : 1));
  const forbidden = accountRule === "FORBIDDEN";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "2rem", padding: "0.5rem 0 1rem" }}>
      <div>
        <h3>Moms</h3>
        {forbidden && <p className="small muted">Kontoen tillader ikke moms.</p>}
        {accountRule === "MANDATORY" && <p className="small muted">Kontoen kræver moms.{autoTaxCode ? " Er momskoden tom, vælger kernen den efter reglerne." : " På finansbilag skal du vælge momskoden selv."}</p>}
        <div className="bar" style={{ margin: 0 }}>
          <label>Momskode
            <select value={row.tax_code_id} disabled={disabled || forbidden} onChange={(e) => onChange({ tax_code_id: e.target.value })}>
              <option value="">{accountRule === "MANDATORY" ? (autoTaxCode ? "Automatisk efter regler" : "Vælg momskode") : "Ingen moms"}</option>
              {taxCodes.map((t) => <option key={t.tax_code_id} value={t.tax_code_id}>{nameOf(t)}</option>)}
            </select>
          </label>
          <label>Momsklasse
            <select value={row.tax_class_id} disabled={disabled || forbidden} onChange={(e) => onChange({ tax_class_id: e.target.value })}>
              <option value="">Kontoens standard</option>
              {taxClasses.map((t) => <option key={t.tax_class_id} value={t.tax_class_id}>{nameOf(t)}</option>)}
            </select>
          </label>
          <label>Momsdato {row.tax_date ? "" : "(følger bogføringsdato)"}
            <input type="date" value={row.tax_date || defaultTaxDate} disabled={disabled || forbidden} onChange={(e) => onChange({ tax_date: e.target.value })} />
          </label>
        </div>
        <div className="bar" style={{ margin: "0.75rem 0 0" }}>
          <label>Oprindelsesland<input value={row.origin_country} maxLength={2} placeholder={defaultCountry || ""} style={{ width: "5rem" }} disabled={disabled || forbidden} onChange={(e) => onChange({ origin_country: e.target.value.toUpperCase() })} /></label>
          <label>Bestemmelsesland<input value={row.destination_country} maxLength={2} placeholder={defaultCountry || ""} style={{ width: "5rem" }} disabled={disabled || forbidden} onChange={(e) => onChange({ destination_country: e.target.value.toUpperCase() })} /></label>
          <label>Forventet moms
            <input className="num" inputMode="decimal" value={row.tax_amount} disabled={disabled || !taxed} onChange={(e) => onChange({ tax_amount: e.target.value })} style={{ width: "8rem" }} />
          </label>
          <label>Fradragsberettiget moms
            <input className="num" inputMode="decimal" value={row.deductible_tax} disabled={disabled || !taxed} onChange={(e) => onChange({ deductible_tax: e.target.value })} style={{ width: "8rem" }} />
          </label>
        </div>
        {taxed && partnerless && (!defaultCountry && (!row.origin_country.trim() || !row.destination_country.trim())) && (
          <p className="small muted">Bilaget har ingen partner, så kernen kræver oprindelses- og bestemmelsesland på en momset linje. Er felterne tomme, bruges selskabets land.</p>
        )}
        <p className="small muted">
          Kernen opretter selv momslinjerne for en momset linje. Forventet moms er valgfri: skriv beløbet uden fortegn, så giver appen det samme fortegn som linjen (debet plus, kredit minus). Kernen kontrollerer det mod sin beregning.
          Fradragsberettiget moms bruges kun til momskoder med fradrag efter angivet beløb.
        </p>
      </div>

      <div>
        <h3>Dimensioner</h3>
        {!types.length && <p className="small muted">Ingen dimensioner er oprettet.</p>}
        <div className="bar" style={{ margin: 0 }}>
          {types.map((t) => {
            const values = dimensionValues.filter((v) => v.dimension_type_id === t.dimension_type_id);
            return (
              <label key={t.dimension_type_id}>{t.name ?? t.type_code}{t.kind === "FREE" ? " (fri)" : ""}
                <select value={row.dims[t.dimension_type_id] ?? ""} disabled={disabled || !values.length} onChange={(e) => onChange({ dims: { ...row.dims, [t.dimension_type_id]: e.target.value } })}>
                  <option value="">{values.length ? "Ingen" : "Ingen værdier oprettet"}</option>
                  {values.map((v) => <option key={v.dimension_value_id} value={v.dimension_value_id}>{nameOf(v)}</option>)}
                </select>
              </label>
            );
          })}
        </div>
        <p className="small muted">Kontoens regler for obligatoriske og forbudte dimensioner kontrolleres af kernen ved bogføring.</p>
      </div>
    </div>
  );
}
