-- First-time setup, and following topics separately from getting alerts about them.
alter table public.profiles
  -- When the person finished (or skipped) setup. Null: show it the next time they open the vote screen.
  add column onboarded_at timestamptz,
  -- With notify_new off: alert about new bills on followed topics and groups. Off: no new-bill alerts at all.
  -- What someone follows also decides which bills they see first, so it's kept when alerts are off.
  add column notify_follows boolean not null default true;
grant update (onboarded_at, notify_follows) on public.profiles to authenticated;
