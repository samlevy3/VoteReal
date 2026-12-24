-- 1. Vote counts for every bill, with the yes/no split once 10 people have voted.
--    Replaces community_results (25-vote threshold, no count below it), which stays until the cleanup migration.
create function public.vote_tallies(p_bill_ids uuid[])
returns table (bill_id uuid, total bigint, yes bigint, no bigint)
language sql stable security definer set search_path = '' as $$
  select uv.bill_id,
         count(*),
         case when count(*) >= 10 then count(*) filter (where uv.vote) end,
         case when count(*) >= 10 then count(*) filter (where not uv.vote) end
  from public.user_votes uv
  where uv.bill_id = any (p_bill_ids[1:200])
  group by uv.bill_id;
$$;

revoke execute on function public.vote_tallies(uuid[]) from public, anon;
grant execute on function public.vote_tallies(uuid[]) to authenticated;


-- 2. Reader reports on AI summaries. People can file reports but not read them; review them in the dashboard
--    (view summary_reports_open). Three "wrong"/"missing" reports from signed-in (non-anonymous) users on the
--    current summary hide it, and the app falls back to the official summary until it's regenerated.
--    Anonymous reports are kept for review but don't count, since anonymous accounts are free to make.
alter table public.bills add column ai_hidden boolean not null default false;

create table public.summary_reports (
  id            uuid primary key default gen_random_uuid(),
  bill_id       uuid not null references public.bills(id) on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason        text not null check (reason in ('inaccurate', 'missing', 'tags', 'unclear', 'other')),
  note          text check (char_length(note) <= 1000),
  ai_input_hash text,            -- which version of the summary was reported (set by trigger)
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  unique nulls not distinct (bill_id, user_id, ai_input_hash)
);

create index summary_reports_open_idx on public.summary_reports (created_at) where resolved_at is null;

alter table public.summary_reports enable row level security;
create policy "file own reports" on public.summary_reports
  for insert to authenticated with check (user_id = (select auth.uid()));
grant insert (bill_id, reason, note) on public.summary_reports to authenticated;
grant all on public.summary_reports to service_role;

create function public.summary_report_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.ai_input_hash := (select b.ai_input_hash from public.bills b where b.id = new.bill_id);
  return new;
end;
$$;

create function public.summary_report_hide()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.bills b
     set ai_hidden = true
   where b.id = new.bill_id
     and not b.ai_hidden
     and (select count(distinct r.user_id)
            from public.summary_reports r
            join auth.users u on u.id = r.user_id
           where r.bill_id = b.id
             and not coalesce(u.is_anonymous, false)
             and r.ai_input_hash is not distinct from b.ai_input_hash
             and r.reason in ('inaccurate', 'missing')
             and r.resolved_at is null) >= 3;
  return null;
end;
$$;

revoke execute on function public.summary_report_stamp() from public, anon, authenticated;
revoke execute on function public.summary_report_hide() from public, anon, authenticated;

create trigger summary_report_stamp before insert on public.summary_reports
  for each row execute function public.summary_report_stamp();
create trigger summary_report_hide after insert on public.summary_reports
  for each row execute function public.summary_report_hide();

create view public.summary_reports_open
with (security_invoker = true) as
  select r.created_at, b.jurisdiction_id, b.file_number, b.title, r.reason, r.note, b.ai_hidden,
         r.ai_input_hash = b.ai_input_hash as about_current_summary, r.id as report_id, b.id as bill_id
  from public.summary_reports r
  join public.bills b on b.id = r.bill_id
  where r.resolved_at is null
  order by r.created_at desc;

revoke all on public.summary_reports_open from public, anon, authenticated;
grant select on public.summary_reports_open to service_role;


-- 3. Weekly activity, for the ingest run summary. Service role only.
--    "Returning" = voted this week and also in an earlier week.
create function public.weekly_activity(p_weeks int default 8)
returns table (week date, active_voters bigint, new_voters bigint, returning_voters bigint, votes bigint)
language sql stable security invoker set search_path = '' as $$
  with v as (
    select uv.user_id, date_trunc('week', uv.created_at)::date as wk from public.user_votes uv
  ),
  firsts as (select user_id, min(wk) as first_wk from v group by user_id)
  select v.wk,
         count(distinct v.user_id),
         count(distinct v.user_id) filter (where f.first_wk = v.wk),
         count(distinct v.user_id) filter (where f.first_wk < v.wk),
         count(*)
  from v
  join firsts f using (user_id)
  where v.wk >= date_trunc('week', now())::date - 7 * (p_weeks - 1)
  group by v.wk
  order by v.wk desc;
$$;

revoke execute on function public.weekly_activity(int) from public, anon, authenticated;
grant execute on function public.weekly_activity(int) to service_role;
