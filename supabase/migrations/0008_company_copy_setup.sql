-- finance-ui: copying the basic set-up from one company to another (companies:copy-setup) needs the core permission company.copy_setup. Widens the constraint of 0007.
-- Grant per user, then the user logs in again:
--   update public.app_user_access set permissions = permissions || array['company.copy_setup'] where user_id = '<user id>';

alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope
  check (permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config', 'write.master', 'company.activate', 'period.admin', 'company.copy_setup']::text[]);
