-- Saved feed filters, per account, so they survive reloads and follow a signed-in user across devices.
-- Shape: {"vote": Filters, "history": Filters}, written by the app; capped in size.
alter table public.profiles
  add column filters jsonb not null default '{}'::jsonb
  constraint profiles_filters_size check (octet_length(filters::text) < 8192);

grant update (filters) on public.profiles to authenticated;
