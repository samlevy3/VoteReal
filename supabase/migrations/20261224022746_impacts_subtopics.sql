-- Who a bill affects (impact areas) and finer subtopics under each subject. Both come from the AI step.
-- Seed rows are generated from ingest/src/taxonomy.ts (the schema test checks they match).

create table public.impact_areas (
  id         text primary key,
  label      text not null,
  sort_order int  not null
);

create table public.subtopics (
  id         text primary key,
  subject_id text not null references public.subjects(id),
  label      text not null,
  sort_order int  not null
);

alter table public.impact_areas enable row level security;
alter table public.subtopics    enable row level security;
create policy "public read" on public.impact_areas for select to anon, authenticated using (true);
create policy "public read" on public.subtopics    for select to anon, authenticated using (true);
grant select on public.impact_areas, public.subtopics to anon, authenticated;
grant all on public.impact_areas, public.subtopics to service_role;

alter table public.bills
  add column impacts            text[] not null default '{}',
  add column subtopics          text[] not null default '{}',
  add column notified_impact_at timestamptz;

-- Existing bills are not news: don't send impact alerts for them when they're re-tagged.
update public.bills set notified_impact_at = now();

create index bills_impacts_idx   on public.bills using gin (impacts);
create index bills_subtopics_idx on public.bills using gin (subtopics);

-- People who turn off "all new bills" can follow just the groups they care about.
alter table public.profiles add column notify_impacts text[] not null default '{}';
grant update (notify_impacts) on public.profiles to authenticated;

drop function public.bill_feed(text, text, boolean, boolean, int);

create function public.bill_feed(
  p_jurisdiction    text,
  p_subject         text    default null,
  p_contested_only  boolean default false,
  p_include_routine boolean default false,
  p_limit           int     default 150,
  p_impact          text    default null,
  p_subtopic        text    default null
)
returns setof public.bills
language sql stable security invoker set search_path = '' as $$
  with candidates as (
    select b
    from public.bills b
    where b.jurisdiction_id = p_jurisdiction
      and not b.withdrawn
      and (p_subject is null or b.subjects @> array[p_subject])
      and (p_subtopic is null or b.subtopics @> array[p_subtopic])
      and (p_impact is null or b.impacts @> array[p_impact])
      and (not p_contested_only or b.contested)
      and (p_include_routine or not b.routine)
      and (b.outcome is null or b.decided_on >= current_date - 120)
      -- Hide the bill, and its other versions, once the caller has voted on any of them.
      and not exists (
        select 1
        from public.user_votes uv
        join public.bills vb on vb.id = uv.bill_id
        where uv.user_id = (select auth.uid())
          and (vb.id = b.id
               or (b.family_key is not null and vb.jurisdiction_id = b.jurisdiction_id and vb.family_key = b.family_key))
      )
  ),
  one_per_family as (
    select distinct on (coalesce((c.b).family_key, (c.b).id::text)) (c.b).*
    from candidates c
    order by coalesce((c.b).family_key, (c.b).id::text), (c.b).version_rank, (c.b).introduced_on desc nulls last
  )
  select f.*
  from one_per_family f
  order by
    f.routine,                                                                          -- routine items last
    ( case when f.outcome is null then 30 else 0 end
    + case when f.next_vote_on between current_date and current_date + 14 then 25
           when f.next_vote_label is not null then 15 else 0 end
    + case when f.contested then 25 + greatest(0, 10 - abs(f.yes_count - f.no_count) * 2) else 0 end
    + case when f.ai_summary is not null or f.official_summary is not null then 5 else 0 end
    - least(30, (current_date - coalesce(f.decided_on, f.introduced_on, current_date)) / 6)
    ) desc,
    coalesce(f.decided_on, f.introduced_on) desc nulls last
  limit p_limit;
$$;

revoke execute on function public.bill_feed(text, text, boolean, boolean, int, text, text) from public, anon;
grant execute on function public.bill_feed(text, text, boolean, boolean, int, text, text) to authenticated;

insert into public.impact_areas (id, label, sort_order) values
  ('renters', 'Renters', 1),
  ('homeowners', 'Homeowners & landlords', 2),
  ('families', 'Families with kids', 3),
  ('students', 'Students', 4),
  ('seniors', 'Seniors', 5),
  ('disabilities', 'People with disabilities', 6),
  ('workers', 'Workers', 7),
  ('small_business', 'Small businesses', 8),
  ('drivers', 'Drivers', 9),
  ('transit_riders', 'Transit riders', 10),
  ('walk_bike', 'People walking & biking', 11),
  ('low_income', 'Low-income residents', 12),
  ('unhoused', 'People experiencing homelessness', 13),
  ('immigrants', 'Immigrants', 14)
on conflict (id) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into public.subtopics (id, subject_id, label, sort_order) values
  ('rent_tenants', 'housing', 'Rent & tenant rights', 1),
  ('affordable_housing', 'housing', 'Affordable housing', 2),
  ('homeownership', 'housing', 'Homeownership & condos', 3),
  ('transit', 'transportation', 'Public transit', 4),
  ('traffic_safety', 'transportation', 'Traffic safety', 5),
  ('parking', 'transportation', 'Parking & curbs', 6),
  ('bike_walk', 'transportation', 'Biking & walking', 7),
  ('policing', 'public_safety', 'Policing', 8),
  ('courts_corrections', 'public_safety', 'Courts & corrections', 9),
  ('violence_prevention', 'public_safety', 'Violence prevention', 10),
  ('fire_ems', 'public_safety', 'Fire & emergency services', 11),
  ('taxes', 'budget_taxes', 'Taxes & tax breaks', 12),
  ('fees_fines', 'budget_taxes', 'Fees & fines', 13),
  ('spending', 'budget_taxes', 'Budget & spending', 14),
  ('bonds_financing', 'budget_taxes', 'Bonds & financing', 15),
  ('zoning', 'land_use', 'Zoning', 16),
  ('development', 'land_use', 'Development projects', 17),
  ('public_land', 'land_use', 'Public land & property sales', 18),
  ('historic_preservation', 'land_use', 'Historic preservation', 19),
  ('climate_energy', 'environment', 'Climate & energy', 20),
  ('waste', 'environment', 'Trash & recycling', 21),
  ('pollution', 'environment', 'Air & water quality', 22),
  ('trees_green', 'environment', 'Trees & green space', 23),
  ('healthcare_access', 'health', 'Healthcare access', 24),
  ('mental_health', 'health', 'Mental health', 25),
  ('substance_use', 'health', 'Drugs & substance use', 26),
  ('public_health', 'health', 'Public health', 27),
  ('k12', 'education', 'K-12 schools', 28),
  ('early_childhood', 'education', 'Child care & early learning', 29),
  ('higher_ed', 'education', 'College & job training', 30),
  ('youth_programs', 'education', 'Youth programs', 31),
  ('wages_benefits', 'labor', 'Wages & benefits', 32),
  ('workplace_rules', 'labor', 'Workplace rules & safety', 33),
  ('public_workforce', 'labor', 'Government employees', 34),
  ('licensing', 'business', 'Business licenses & permits', 35),
  ('alcohol_nightlife', 'business', 'Alcohol & nightlife', 36),
  ('economic_development', 'business', 'Economic development & incentives', 37),
  ('consumer_protection', 'business', 'Consumer protection', 38),
  ('parks_rec', 'parks_culture', 'Parks & recreation', 39),
  ('arts_events', 'parks_culture', 'Arts, events & festivals', 40),
  ('sports_venues', 'parks_culture', 'Stadiums & sports', 41),
  ('homeless_services', 'social_services', 'Homelessness services', 42),
  ('food_basic_needs', 'social_services', 'Food & basic needs', 43),
  ('public_benefits', 'social_services', 'Public benefits', 44),
  ('utilities', 'infrastructure', 'Water, power & utilities', 45),
  ('broadband', 'infrastructure', 'Internet & broadband', 46),
  ('public_buildings', 'infrastructure', 'Public buildings & facilities', 47),
  ('discrimination', 'civil_rights', 'Discrimination & equal rights', 48),
  ('immigrant_rights', 'civil_rights', 'Immigrant rights', 49),
  ('privacy', 'civil_rights', 'Privacy & surveillance', 50),
  ('language_access', 'civil_rights', 'Language access', 51),
  ('elections', 'government', 'Elections & voting', 52),
  ('ethics_transparency', 'government', 'Ethics & transparency', 53),
  ('agencies_boards', 'government', 'Agencies & boards', 54),
  ('council_rules', 'government', 'Council procedures', 55)
on conflict (id) do update set subject_id = excluded.subject_id, label = excluded.label, sort_order = excluded.sort_order;
