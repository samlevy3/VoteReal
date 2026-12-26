-- Settings that differ by city: which new-bill alerts to send, and the person's district there.
-- Shape: {"dc": {"alerts": "all" | "follow" | "none", "district": "ward-1"}, "nyc": {...}}. A missing city means none.
-- jurisdiction_id is now only the city being viewed; it no longer decides where alerts come from.
alter table public.profiles
  add column city_settings jsonb not null default '{}',
  add constraint profiles_city_settings_shape check (jsonb_typeof(city_settings) = 'object' and octet_length(city_settings::text) < 8192);
grant update (city_settings) on public.profiles to authenticated;

-- Keep what everyone has today, in the city they have it for. People who haven't
-- finished setup never chose a city, so setup fills theirs in.
update public.profiles set city_settings = jsonb_build_object(
  jurisdiction_id,
  jsonb_strip_nulls(jsonb_build_object(
    'alerts', case when notify_new then 'all' when notify_follows then 'follow' else 'none' end,
    'district', district_id
  ))
) where onboarded_at is not null;
