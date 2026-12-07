-- finance-ui: chart-of-accounts maintenance. Widens the permission constraint of 0002 by exactly one permission, write.config,
-- which the core needs for gl-accounts:create/update/deactivate/reactivate. Nothing else of write.config is used by the app
-- (src/core/allowlist.ts lists the four commands). Grant it only to the users who maintain the chart of accounts:
--   update public.app_user_access set permissions = permissions || array['write.config'] where user_id = '<user id>';
-- Users without it still read the chart; the Kontoplan screen then hides the maintenance buttons and the core refuses the commands anyway.

alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope
  check (permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config']::text[]);
