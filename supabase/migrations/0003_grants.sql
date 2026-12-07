-- Table privileges for signed-in users. The tables of 0001 were created without the default grants of Supabase,
-- so the role "authenticated" got "permission denied" (42501). Row level security (0001) still limits every
-- user to their own batches: a grant opens the door to the table, the policies decide which rows are visible.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.journal_batch to authenticated;
grant select, insert, update, delete on public.journal_line  to authenticated;
-- anon (not signed in) stays without access, and app_user_access stays closed to users (0002).
