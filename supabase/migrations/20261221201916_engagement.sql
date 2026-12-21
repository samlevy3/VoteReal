-- Contested votes, routine items, feed ranking, districts and representatives,
-- upcoming votes, community results, and topic-level alignment.
-- Everything here is generic: a new city only needs ingest config, not schema changes.

-- ---------------------------------------------------------------------------
-- Bills: vote margins, routine flag, upcoming vote
-- ---------------------------------------------------------------------------
alter table public.bills
  add column yes_count             int     not null default 0,
  add column no_count              int     not null default 0,
  add column routine_rule          boolean not null default false,
  add column ai_routine            boolean,
  add column next_vote_on          date,
  add column next_vote_label       text,
  add column next_vote_source      text check (next_vote_source in ('stage', 'agenda')),
  add column notified_scheduled_key text;

alter table public.bills
  add column contested boolean generated always as (yes_count > 0 and no_count > 0) stored,
  add column routine   boolean generated always as (coalesce(ai_routine, routine_rule)) stored;

update public.bills b set
  yes_count = (select count(*) from public.council_votes v where v.bill_id = b.id and v.vote = 'yes'),
  no_count  = (select count(*) from public.council_votes v where v.bill_id = b.id and v.vote = 'no');

-- ---------------------------------------------------------------------------
-- Districts and representatives
-- ---------------------------------------------------------------------------
create table public.districts (
  jurisdiction_id text not null references public.jurisdictions(id),
  id              text not null,             -- 'ward-1', 'district-5'
  name            text not null,             -- 'Ward 1'
  geometry        jsonb not null,            -- simplified GeoJSON (Multi)Polygon, WGS84
  rep_name        text,
  rep_email       text,
  rep_phone       text,
  rep_url         text,
  updated_at      timestamptz not null default now(),
  primary key (jurisdiction_id, id)
);

alter table public.members
  add column district_id text,
  add column seat        text check (seat in ('district', 'at_large')),
  add column phone       text;

alter table public.jurisdictions
  add column contact_url text;

alter table public.profiles
  add column district_id text;

alter table public.districts enable row level security;
create policy "public read" on public.districts for select to anon, authenticated using (true);
grant select on public.districts to anon, authenticated;
grant select, insert, update, delete on public.districts to service_role;
grant update (district_id) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Ranked voting feed for the signed-in user (excludes bills they already voted on).
-- ---------------------------------------------------------------------------
create function public.bill_feed(
  p_jurisdiction    text,
  p_subject         text    default null,
  p_contested_only  boolean default false,
  p_include_routine boolean default false,
  p_limit           int     default 150
)
returns setof public.bills
language sql stable security invoker set search_path = '' as $$
  select b.*
  from public.bills b
  where b.jurisdiction_id = p_jurisdiction
    and not b.withdrawn
    and (p_subject is null or b.subjects @> array[p_subject])
    and (not p_contested_only or b.contested)
    and (p_include_routine or not b.routine)
    and (b.outcome is null or b.decided_on >= current_date - 120)
    and not exists (select 1 from public.user_votes uv where uv.bill_id = b.id and uv.user_id = (select auth.uid()))
  order by
    b.routine,                                                                          -- routine items last
    ( case when b.outcome is null then 30 else 0 end
    + case when b.next_vote_on between current_date and current_date + 14 then 25
           when b.next_vote_label is not null then 15 else 0 end
    + case when b.contested then 25 + greatest(0, 10 - abs(b.yes_count - b.no_count) * 2) else 0 end
    + case when b.ai_summary is not null or b.official_summary is not null then 5 else 0 end
    - least(30, (current_date - coalesce(b.decided_on, b.introduced_on, current_date)) / 6)
    ) desc,
    coalesce(b.decided_on, b.introduced_on) desc nulls last
  limit p_limit;
$$;

grant execute on function public.bill_feed(text, text, boolean, boolean, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Alignment: overall and on contested votes, plus per subject.
-- ---------------------------------------------------------------------------
drop function public.my_alignment(text);

create function public.my_alignment(p_jurisdiction text)
returns table (
  member_id          uuid,
  name               text,
  title              text,
  active             boolean,
  district_id        text,
  seat               text,
  agreed             bigint,
  compared           bigint,
  contested_agreed   bigint,
  contested_compared bigint
)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.name, m.title, m.active, m.district_id, m.seat,
         coalesce(s.agreed, 0), coalesce(s.compared, 0),
         coalesce(s.c_agreed, 0), coalesce(s.c_compared, 0)
  from public.members m
  left join (
    select cv.member_id,
           count(*) filter (where (cv.vote = 'yes') = uv.vote)                  as agreed,
           count(*)                                                              as compared,
           count(*) filter (where b.contested and (cv.vote = 'yes') = uv.vote)  as c_agreed,
           count(*) filter (where b.contested)                                  as c_compared
    from public.council_votes cv
    join public.bills b       on b.id = cv.bill_id
    join public.user_votes uv on uv.bill_id = cv.bill_id and uv.user_id = (select auth.uid())
    where cv.vote in ('yes', 'no')
    group by cv.member_id
  ) s on s.member_id = m.id
  where m.jurisdiction_id = p_jurisdiction
    and (m.active or coalesce(s.compared, 0) > 0)
  order by m.active desc, m.name;
$$;

create function public.my_alignment_by_subject(p_member uuid)
returns table (
  subject            text,
  agreed             bigint,
  compared           bigint,
  contested_agreed   bigint,
  contested_compared bigint
)
language sql stable security invoker set search_path = '' as $$
  select s.subject,
         count(*) filter (where (cv.vote = 'yes') = uv.vote),
         count(*),
         count(*) filter (where b.contested and (cv.vote = 'yes') = uv.vote),
         count(*) filter (where b.contested)
  from public.council_votes cv
  join public.bills b       on b.id = cv.bill_id
  join public.user_votes uv on uv.bill_id = cv.bill_id and uv.user_id = (select auth.uid())
  cross join lateral unnest(b.subjects) as s(subject)
  where cv.member_id = p_member and cv.vote in ('yes', 'no')
  group by s.subject
  order by count(*) desc, s.subject;
$$;

grant execute on function public.my_alignment(text) to authenticated;
grant execute on function public.my_alignment_by_subject(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Community results: aggregate VoteReal votes, only once a bill has enough voters
-- that no individual's vote can be inferred.
-- ---------------------------------------------------------------------------
create function public.community_results(p_bill_ids uuid[])
returns table (bill_id uuid, yes bigint, no bigint, total bigint)
language sql stable security definer set search_path = '' as $$
  select uv.bill_id,
         count(*) filter (where uv.vote),
         count(*) filter (where not uv.vote),
         count(*)
  from public.user_votes uv
  where uv.bill_id = any (p_bill_ids[1:200])
  group by uv.bill_id
  having count(*) >= 25;
$$;

revoke execute on function public.community_results(uuid[]) from public, anon;
grant execute on function public.community_results(uuid[]) to authenticated;
