-- finance-ui: what the core needs to find in the user's token.
-- The core reads tenant_id, permissions and app_code from the JWT (Caller.cs) and trusts the issuer.
-- This hook adds them at sign-in, from a table that only an administrator can write.
-- Run AFTER 0001. Enable the hook (see supabase/config.toml and SETUP.md).

create table public.app_user_access (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  tenant_id    uuid not null,                      -- the core tenant this user belongs to
  permissions  text[] not null default '{}',
  note         text,
  created_at   timestamptz not null default now(),
  -- Defence in depth: this app can never be handed more than reading and posting journal documents,
  -- even by a typo in the dashboard. Reversal, clearing, changes and administration are not grantable here.
  constraint permissions_within_app_scope
    check (permissions <@ array['read.config', 'read.ledger', 'journal.post']::text[])
);

alter table public.app_user_access enable row level security;
-- No policies for anon or authenticated: users cannot read or change their own access.
-- Only the auth service (for the hook) can read. Rows are written by an administrator, using the service role or the dashboard.
create policy auth_admin_reads_access on public.app_user_access
  as permissive for select to supabase_auth_admin using (true);

create function public.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable as $$
declare
  claims jsonb := event -> 'claims';
  access record;
begin
  select tenant_id, permissions into access
    from public.app_user_access where user_id = (event ->> 'user_id')::uuid;

  -- A user without a row gets a valid login but no tenant and no permissions: the core then refuses every command.
  if found then
    claims := jsonb_set(claims, '{tenant_id}',   to_jsonb(access.tenant_id::text));
    claims := jsonb_set(claims, '{permissions}', to_jsonb(access.permissions));
    claims := jsonb_set(claims, '{app_code}',    to_jsonb('finance-ui'::text));
  end if;
  return jsonb_set(event, '{claims}', claims);
end $$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook(jsonb) from authenticated, anon, public;
grant select on table public.app_user_access to supabase_auth_admin;
revoke all on table public.app_user_access from anon, authenticated;
