-- Notifications on the web (including the iPhone Home Screen app), and finer preferences.

alter table public.profiles
  add column notify_upcoming boolean not null default true,
  add column notify_subjects text[]  not null default '{}';
-- "Vote coming up" alerts used to follow the "decided" switch: keep them off for anyone who had turned it off.
update public.profiles set notify_upcoming = notify_decided;
grant update (notify_upcoming, notify_subjects) on public.profiles to authenticated;

-- Web subscriptions share the device table: token = the browser's push endpoint, keys = its encryption keys.
-- Endpoints are limited to the browser makers' push services, because the ingest job sends requests to them.
alter table public.push_tokens
  add column keys jsonb,
  add constraint push_tokens_token_size check (length(token) between 1 and 2048),
  add constraint push_tokens_web_shape check (
    platform is distinct from 'web' or (
      token ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
      and coalesce(jsonb_typeof(keys -> 'p256dh') = 'string' and jsonb_typeof(keys -> 'auth') = 'string', false)
      and octet_length(keys::text) < 512
    )
  );
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

-- Save this device for the signed-in user. A device belongs to whoever used it last, which a plain upsert
-- can't do (row-level security hides the previous person's row). Keeps the 10 most recent devices.
create function public.register_push_device(p_token text, p_platform text, p_keys jsonb default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then raise exception 'not signed in' using errcode = '42501'; end if;
  insert into public.push_tokens as t (token, user_id, platform, keys, updated_at)
  values (p_token, v_user, p_platform, p_keys, now())
  on conflict (token) do update
    set user_id = excluded.user_id, platform = excluded.platform, keys = excluded.keys, updated_at = now();
  delete from public.push_tokens
  where user_id = v_user
    and token not in (select token from public.push_tokens where user_id = v_user order by updated_at desc, token limit 10);
end $$;
revoke all on function public.register_push_device(text, text, jsonb) from public, anon;
grant execute on function public.register_push_device(text, text, jsonb) to authenticated;

-- Public settings the app reads (e.g. the public half of the web push key, published by the ingest job).
create table public.app_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_config enable row level security;
create policy "public read" on public.app_config for select to anon, authenticated using (true);
revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;
grant all on public.app_config to service_role;
