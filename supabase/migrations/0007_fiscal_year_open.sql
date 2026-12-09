-- finance-ui: opening a fiscal year (fiscal-years:open) needs the fixed core permission period.admin. Widens the constraint of 0006.
-- Grant per user, then the user logs in again:
--   update public.app_user_access set permissions = permissions || array['period.admin'] where user_id = '<user id>';

alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope
  check (permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config', 'write.master', 'company.activate', 'period.admin']::text[]);
