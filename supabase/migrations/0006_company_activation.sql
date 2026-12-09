-- finance-ui: activating a company (companies:activate) needs the fixed core permission company.activate (core spec 07, 11.1). Widens the constraint of 0005.
-- Grant per user, then the user logs in again:
--   update public.app_user_access set permissions = permissions || array['company.activate'] where user_id = '<user id>';
-- src/core/allowlist.ts lists exactly the commands the app may call.

alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope
  check (permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config', 'write.master', 'company.activate']::text[]);
