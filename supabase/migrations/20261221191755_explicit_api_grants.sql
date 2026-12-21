-- Newer Supabase projects don't auto-grant API roles on new tables; grant exactly what's needed.
-- Row-level security still decides which rows each role sees.
grant usage on schema public to anon, authenticated, service_role;

-- Ingest job (secret key) reads and writes everything.
grant select, insert, update, delete on all tables in schema public to service_role;

-- Public civic data: read-only.
grant select on public.jurisdictions, public.members, public.bills, public.council_votes to anon, authenticated;

-- Signed-in users: their own data (RLS limits rows; column grants limit updates).
grant select on public.profiles to authenticated;
grant update (jurisdiction_id, notify_new, notify_decided) on public.profiles to authenticated;
grant select, insert, delete on public.user_votes to authenticated;
grant update (vote) on public.user_votes to authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;

grant execute on function public.my_alignment(text) to authenticated;
