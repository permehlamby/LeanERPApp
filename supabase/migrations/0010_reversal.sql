-- finance-ui: reversing a document (journal-documents:reverse, journal.reverse) and undoing a clearing (clearings:reset, clearing.reset).
-- Same constraint as 0009 with the two permissions added to finance-ui. Run AFTER 0009. Existing rows stay valid.
-- Grant per user (finance-ui row only), then the user logs in again:
--   update public.app_user_access set permissions = permissions || array['journal.reverse', 'clearing.reset'] where user_id = '<user id>' and app_code = 'finance-ui';

alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope check (
  (app_code = 'finance-ui' and permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config', 'write.master', 'company.activate', 'period.admin', 'company.copy_setup', 'clearing.post', 'journal.reverse', 'clearing.reset']::text[])
  or
  (app_code = 'mdm-ui' and permissions <@ array['read.config', 'read.pii', 'write.config', 'write.master']::text[])
  or
  (app_code = 'stock-ui' and permissions <@ array['read.config', 'read.inventory', 'read.orders', 'stock.post', 'stock.reverse', 'purchase.receive', 'sales.deliver']::text[])
  or
  (app_code = 'orders-ui' and permissions <@ array['read.config', 'read.inventory', 'read.orders', 'sales.order', 'purchase.order', 'sales.invoice', 'purchase.invoice']::text[])
);
