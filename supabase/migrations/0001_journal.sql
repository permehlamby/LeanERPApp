-- finance-ui: the app's OWN database (a Supabase project separate from the core's).
-- Holds only journal batches (kassekladde) until they are posted to the core. Nothing about the ledger itself.
-- The core has no drafts (ADR-013): a batch lives here, then becomes ONE complete journal-documents:post.

create table public.journal_batch (
  id                      uuid primary key default gen_random_uuid(),
  owner_id                uuid not null default auth.uid() references auth.users (id),
  -- core references (ids come from the core's read commands; no foreign keys, the core is not in this database)
  company_id              uuid not null,
  ledger_id               uuid,
  partner_id              uuid,
  document_type           text not null default 'JOURNAL'
                          check (document_type in ('JOURNAL','AP_INVOICE','AP_CREDIT','AR_INVOICE','AR_CREDIT','PAYMENT')),
  document_date           date not null,
  posting_date            date not null,
  transaction_currency    char(3) not null,
  header_text             text,
  external_reference      text,
  status                  text not null default 'OPEN' check (status in ('OPEN','POSTED')),
  -- bumped on every change of the batch or its lines; the idempotency key is derived from id + content_version,
  -- so a retry of an unchanged batch is a core replay and an edited batch can never hit KEY_REUSED_DIFFERENT_REQUEST
  content_version         integer not null default 1,
  last_rejection          jsonb,          -- the core's last problem+json for this batch, for display only
  posted_document_id      uuid,
  posted_document_number  text,
  posted_at               timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint posted_has_document check (status = 'OPEN' or (posted_document_id is not null and posted_at is not null))
);

create table public.journal_line (
  id                          uuid primary key default gen_random_uuid(),
  batch_id                    uuid not null references public.journal_batch (id) on delete cascade,
  line_ref                    text not null,                 -- unique in the request, echoed back by the core
  position                    integer not null,              -- display order
  account_id                  uuid not null,                 -- core gl-accounts id
  amount_tc                   numeric not null,              -- signed: debit positive, credit negative (core spec 02, A1). numeric, never float
  line_text                   text,
  open_item                   jsonb,                         -- core OpenItemRequest (AR/AP/open-item accounts)
  dimensions                  jsonb,                         -- core LineDimensions
  tax_class_id                uuid,
  tax_code_id                 uuid,
  tax_amount_tc               numeric,
  deductible_tax_amount_tc    numeric,
  tax_date                    date,
  origin_country              char(2),
  destination_country         char(2),
  unique (batch_id, line_ref),
  unique (batch_id, position)
);

create index journal_batch_owner_idx on public.journal_batch (owner_id, status, posting_date desc);

-- A posted batch is read-only; any change to an open batch bumps content_version.
create function public.journal_guard() returns trigger language plpgsql as $$
declare b_id uuid; b_status text;
begin
  if tg_table_name = 'journal_batch' then
    if tg_op = 'DELETE' then
      if old.status = 'POSTED' then raise exception 'A posted batch cannot be deleted'; end if;
      return old;
    end if;
    if old.status = 'POSTED' then raise exception 'A posted batch cannot be changed'; end if;
    new.updated_at := now();
    -- content changes bump the version; marking as posted or storing a rejection does not
    if (new.company_id, new.ledger_id, new.partner_id, new.document_type, new.document_date, new.posting_date,
        new.transaction_currency, new.header_text, new.external_reference)
       is distinct from
       (old.company_id, old.ledger_id, old.partner_id, old.document_type, old.document_date, old.posting_date,
        old.transaction_currency, old.header_text, old.external_reference) then
      new.content_version := old.content_version + 1;
    end if;
    return new;
  end if;

  -- journal_line
  b_id := coalesce(new.batch_id, old.batch_id);
  select status into b_status from public.journal_batch where id = b_id;
  if b_status = 'POSTED' then raise exception 'A posted batch cannot be changed'; end if;
  update public.journal_batch set content_version = content_version + 1, updated_at = now() where id = b_id;
  return coalesce(new, old);
end $$;

create trigger journal_batch_guard before update or delete on public.journal_batch
  for each row execute function public.journal_guard();
create trigger journal_line_guard before insert or update or delete on public.journal_line
  for each row execute function public.journal_guard();

-- Row level security: a user sees and edits only their own batches.
alter table public.journal_batch enable row level security;
alter table public.journal_line  enable row level security;

create policy batch_owner on public.journal_batch
  for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy line_owner on public.journal_line
  for all to authenticated
  using      (exists (select 1 from public.journal_batch b where b.id = batch_id and b.owner_id = auth.uid()))
  with check (exists (select 1 from public.journal_batch b where b.id = batch_id and b.owner_id = auth.uid()));

revoke all on public.journal_batch, public.journal_line from anon;
