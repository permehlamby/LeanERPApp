# finance-ui

Finance app on top of the LeanCoreERP core: chart of accounts, postings, AP/AR, and a journal (kassekladde) that posts to the core.

## The core is a black box (hard rules)
- Talk to the core ONLY over HTTP, as described in `contract/openapi.json` (POST /v1/{resource}:{verb}).
- NEVER read or write the core database. No SQL against it, no migrations for it, no core DB URL, service key or anon key anywhere (code, .env, tests).
- NEVER import code from, or reference paths in, the core repo (C:\Dev\finance-core). Do not open that folder.
- Only commands in `src/core/allowlist.ts` may be called. Adding one is a deliberate, reviewed change: it must exist in the contract and its `x-permission` must be `read.*` (or `journal.post` for the single post command). `tests/boundary.test.ts` enforces this.
- Never add: journal.change, post.soft_closed, apps.manage, or any other journal.reverse/clearing.* command EXCEPT: clearings:post and clearings:reset (CLEARING_COMMANDS, clearing.post and clearing.reset; third exception, 2026-12-15, same owner: allocate an incoming payment against open items and undo it) and journal-documents:reverse (REVERSAL_COMMANDS, journal.reverse; fourth exception, same day, reason CORRECTION or ERROR), or any :create/:update/:deactivate command EXCEPT the four gl-accounts commands in ACCOUNT_WRITE_COMMANDS (chart-of-accounts maintenance, write.config). That single exception was requested by the owner of the core on 2026-12-07; do not widen it to other resources. A second exception (2026-12-09, same owner) is ORGANISATION_WRITE_COMMANDS: company-groups create/update/deactivate/reactivate, companies:create/update and group-memberships:assign (write.config), and dimension-values create/update/deactivate/reactivate (write.master) for cost and profit centres, plus companies:copy-setup (company.copy_setup, copies the basic set-up of one company to a DRAFT company, with a dry run), fiscal-years:open (period.admin) and companies:activate (company.activate; companies:check-readiness is a read) added the same day at the owner's request. A new company is created in DRAFT; the country package stays a platform CLI job.
- If the core lacks something the app needs, STOP and write it down as a request for the core. Do not work around it.

## The app's own data
- Own Supabase project (not the core's): Auth, `journal_batch`, `journal_line`. The core is the source of truth for accounts, partners, documents and balances. Cache nothing that can be re-read.
- The core has no drafts (ADR-013). A journal batch lives here until it is posted as ONE complete, balanced `journal-documents:post`; then store the returned document number and lock the batch.
- Posting runs as the signed-in user: their Supabase Auth JWT is the bearer token to the core, so the core audits the person. The app is responsible that the identity in the token is correct.
- Every post uses a stable Idempotency-Key stored on the batch (max 100 chars) so double clicks and retries never double-post.
- Amounts are decimal strings, never JS floats.

## Journal model (built)
- `supabase/migrations/0001_journal.sql`: `journal_batch` and `journal_line` with owner-only RLS. Posted batches are read-only (trigger). Every edit bumps `content_version`.
- `src/journal/journal.ts`: `checkLocally` (structure and balance only), `toPostRequest`, `idempotencyKey` (= `finance-ui:<batch id>:<content_version>`). `src/journal/decimal.ts`: exact decimal sums.
- Read `numeric` columns as text (cast `amount_tc::text`) so precision survives the round trip.
- Post flow: check locally, then `journal-documents:post` with the user's token and `idempotencyKey(batch)`. On OK: set status POSTED with `posted_document_id`, `posted_document_number`, `posted_at`. On rejection: store the problem in `last_rejection`, leave the batch OPEN.
- Flow built: `src/journal/post.ts` (`postBatch`, outcomes: posted, posted_unrecorded, invalid, rejected, denied, unknown, not_found, already_posted), `src/journal/supabase-store.ts` (store on the app's own Supabase, untested against a real database), `src/core/reads.ts` (typed reads). Unknown outcomes (5xx, 429, network) leave the batch OPEN; retrying with the same key is safe. Never mark POSTED without a core OK.
- UI built (Vite + React, Danish, Implement look): `src/app` (login, shell, company context, hooks), `src/screens` (ChartOfAccounts, Postings, ArAp, TrialBalance, Journal). Run with `npx vite` and a `.env` from `.env.example`; `npm run build` for dist. Screens use only `reads` and `postBatch`; they never call the client with other commands.
- The allowlist also holds `companies:list` and `fiscal-years:list` (read.config) for company and year pickers. Their request filters (`filter: {company_id}`) and the master row fields in `src/app/types.ts` are read from the core spec, not verified against a running core.
- Journal lines: account, text, debit/credit, partner and due date, VAT (code, class, tax date, origin/destination, expected and deductible tax) and dimensions (typed columns plus free list), via a details panel per line. Rules taken from the core's code, not guessed: CONTROL accounts need partner (the document's partner wins) and due date; GL_OPEN_ITEM accounts take due date and NO partner; other accounts take no open item. A line is taxed if it has a tax code or its account has tax_code_rule MANDATORY; the core then generates the TAX lines, so the local zero-balance check is switched off (`taxIsGenerated`) and the core checks the balance. Accounts with a fixed currency (LIMIT.ACCOUNT_CURRENCY) and VAT accounts (tax_account) cannot be posted to directly. Dimension rules per account are not readable through the contract (no list command), so the core's answer is the check.
- Setup: see `SETUP.md`. Token claims (`tenant_id`, `permissions`, `app_code`) come from `supabase/migrations/0002_core_claims.sql` (custom access token hook, table `app_user_access`, constrained to `read.config`, `read.ledger`, `journal.post`). Browser calls go to `/core` and are forwarded by the Vite dev proxy because the core sends no CORS headers. Do not "fix" that by changing the core.
- Account maintenance (Kontoplan screen, `AccountForm.tsx`, `src/core/writes.ts`): create, update, deactivate, reactivate via gl-accounts commands, only for users whose token holds `write.config` (migration 0004 widens the constraint; grant per user). The core refuses what is fixed after posting. One idempotency key per submitted form; update reads the row fresh for `row_version`.
- Organisation maintenance (Organisation tab, `src/screens/Organisation.tsx`, `createOrganisationWrites` in `src/core/writes.ts`): groups and company data need `write.config`, cost and profit centres `write.master` (migration 0005 widens the constraint; grant per user). Cost and profit centres are values of the standard dimension types with role COST_CENTER / PROFIT_CENTER. Same pattern as accounts: fresh read for `row_version`, one idempotency key per submitted form, only changed fields sent.
- Batches are private to their owner. Sharing between users is not built.

## Updating the contract
Copy `api/openapi.json` from the core deliberately, note the core commit in `contract/CORE_COMMIT.txt`, run `npm run gen:types` and `npm test`. Never edit the contract by hand.

## Known gap
The HTTP contract does not expose VALIDATE mode (core spec 06, section 6), so the app cannot dry-run a post. It does local checks only (balance, required fields) and shows the core's rejection on post. Raise it as a core request if dry-run is needed.
