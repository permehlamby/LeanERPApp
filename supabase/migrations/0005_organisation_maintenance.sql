-- finance-ui: organisation maintenance (company groups, company data, cost and profit centres). Widens the permission constraint of 0004 by write.master,
-- which the core needs for dimension-values:create/update/deactivate/reactivate (cost centres and profit centres are dimension values). write.config (0004)
-- covers company-groups and companies:update. Grant per user, then the user logs in again:
--   update public.app_user_access set permissions = permissions || array['write.master'] where user_id = '<user id>';
-- src/core/allowlist.ts lists exactly the commands the app may call.

alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope
  check (permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config', 'write.master']::text[]);
