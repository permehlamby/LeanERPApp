-- finance-ui: clearing open items (clearings:post) needs the core permission clearing.post.
-- The constraint is shared by all four apps and checked per app_code. This replaces it with the lists as they stand after orders_0003,
-- finance-ui extended with clearing.post. Run AFTER orders_0003 (and stock_0004). Existing rows stay valid.
-- Grant per user (finance-ui row only), then the user logs in again:
--   update public.app_user_access set permissions = permissions || array['clearing.post'] where user_id = '<user id>' and app_code = 'finance-ui';

alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope check (
  (app_code = 'finance-ui' and permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config', 'write.master', 'company.activate', 'period.admin', 'company.copy_setup', 'clearing.post']::text[])
  or
  (app_code = 'mdm-ui' and permissions <@ array['read.config', 'read.pii', 'write.config', 'write.master']::text[])
  or
  (app_code = 'stock-ui' and permissions <@ array['read.config', 'read.inventory', 'read.orders', 'stock.post', 'stock.reverse', 'purchase.receive', 'sales.deliver']::text[])
  or
  (app_code = 'orders-ui' and permissions <@ array['read.config', 'read.inventory', 'read.orders', 'sales.order', 'purchase.order', 'sales.invoice', 'purchase.invoice']::text[])
);
