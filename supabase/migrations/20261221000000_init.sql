-- VoteReal v2 schema
-- Public civic data (jurisdictions, members, bills, council votes) is readable by anyone.
-- User data (profiles, user votes, push tokens) is visible only to its owner.
-- Only the ingest job (service role / secret key, which bypasses RLS) writes civic data.

-- ---------------------------------------------------------------------------
-- Civic data
-- ---------------------------------------------------------------------------

create table public.jurisdictions (
  id          text primary key,              -- 'seattle' | 'sf' | 'dc'
  name        text not null,                 -- 'Seattle'
  body_name   text not null,                 -- 'City Council'
  member_noun text not null default 'Councilmember',
  source      text not null,                 -- 'legistar' | 'dc_lims'
  source_url  text not null,
  sort_order  int  not null default 0
);

create table public.members (
  id              uuid primary key default gen_random_uuid(),
  jurisdiction_id text not null references public.jurisdictions(id),
  external_id     text not null,             -- Legistar PersonId, or a name slug for DC
  name            text not null,
  title           text,                      -- 'Council President', 'District 3', ...
  email           text,
  website         text,
  photo_url       text,
  active          boolean not null default true,
  updated_at      timestamptz not null default now(),
  unique (jurisdiction_id, external_id)
);

create table public.bills (
  id                  uuid primary key default gen_random_uuid(),
  jurisdiction_id     text not null references public.jurisdictions(id),
  external_id         text not null,         -- Legistar MatterId, or DC legislation number
  file_number         text not null,         -- 'CB 120934', 'B26-0412', '250981'
  title               text not null,         -- short name
  official_title      text not null,         -- full official title / summary text
  bill_type           text not null,         -- 'Council Bill', 'Ordinance', 'Bill', ...
  status              text,                  -- source system's status label
  introduced_on       date,
  decided_on          date,
  -- null = upcoming (no final vote yet)
  outcome             text check (outcome in ('passed', 'failed')),
  -- withdrawn/filed/tabled before a final vote; hidden from the feed but kept for history
  withdrawn           boolean not null default false,
  source_url          text not null,         -- official page for this bill
  documents           jsonb not null default '[]'::jsonb,  -- [{label, url}]
  sponsors            text[] not null default '{}',
  source_hash         text,                  -- lets ingest skip unchanged bills
  notified_new_at     timestamptz,
  notified_decided_at timestamptz,
  updated_at          timestamptz not null default now(),
  unique (jurisdiction_id, external_id),
  check ((outcome is null) = (decided_on is null))
);

create index bills_feed_idx on public.bills (jurisdiction_id, decided_on desc nulls first, introduced_on desc);

create table public.council_votes (
  bill_id   uuid not null references public.bills(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  vote      text not null check (vote in ('yes', 'no', 'absent', 'excused', 'abstain', 'other')),
  primary key (bill_id, member_id)
);

create index council_votes_member_idx on public.council_votes (member_id);

create table public.ingest_runs (
  jurisdiction_id text not null references public.jurisdictions(id),
  started_at      timestamptz not null,
  finished_at     timestamptz,
  ok              boolean not null default false,
  bills_upserted  int not null default 0,
  error           text,
  primary key (jurisdiction_id, started_at)
);

-- ---------------------------------------------------------------------------
-- User data
-- ---------------------------------------------------------------------------

create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  jurisdiction_id text not null default 'seattle' references public.jurisdictions(id),
  notify_new      boolean not null default true,
  notify_decided  boolean not null default true,
  created_at      timestamptz not null default now()
);

create table public.user_votes (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  bill_id    uuid not null references public.bills(id) on delete cascade,
  vote       boolean not null,               -- true = yes
  -- true when the user voted before the council decided
  before_decision boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, bill_id)
);

create index user_votes_bill_idx on public.user_votes (bill_id);

create table public.push_tokens (
  token      text primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform   text,
  updated_at timestamptz not null default now()
);

-- New auth user -> profile row.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Stamp before_decision from the bill at insert time so clients can't fake it.
create function public.stamp_user_vote() returns trigger
language plpgsql set search_path = '' as $$
begin
  select b.outcome is null into new.before_decision from public.bills b where b.id = new.bill_id;
  new.updated_at := now();
  return new;
end;
$$;

create trigger user_votes_stamp
  before insert on public.user_votes
  for each row execute function public.stamp_user_vote();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.jurisdictions enable row level security;
alter table public.members       enable row level security;
alter table public.bills         enable row level security;
alter table public.council_votes enable row level security;
alter table public.ingest_runs   enable row level security;
alter table public.profiles      enable row level security;
alter table public.user_votes    enable row level security;
alter table public.push_tokens   enable row level security;

create policy "public read" on public.jurisdictions for select to anon, authenticated using (true);
create policy "public read" on public.members       for select to anon, authenticated using (true);
create policy "public read" on public.bills         for select to anon, authenticated using (true);
create policy "public read" on public.council_votes for select to anon, authenticated using (true);
-- ingest_runs: no policies -> service role only.

create policy "own profile read"   on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "own profile update" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "own votes read" on public.user_votes for select to authenticated
  using (user_id = (select auth.uid()));
create policy "own votes insert" on public.user_votes for insert to authenticated
  with check (user_id = (select auth.uid()));
-- A vote can be changed or withdrawn only while the bill is still undecided,
-- so nobody can "fix" their record after seeing the council's result.
create policy "own votes update while undecided" on public.user_votes for update to authenticated
  using (user_id = (select auth.uid())
         and exists (select 1 from public.bills b where b.id = bill_id and b.outcome is null))
  with check (user_id = (select auth.uid()));
create policy "own votes delete while undecided" on public.user_votes for delete to authenticated
  using (user_id = (select auth.uid())
         and exists (select 1 from public.bills b where b.id = bill_id and b.outcome is null));

create policy "own tokens all" on public.push_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Column-level guard: users may only change their vote value, not the stamps.
revoke update on public.user_votes from authenticated, anon;
grant update (vote) on public.user_votes to authenticated;
revoke update on public.profiles from authenticated, anon;
grant update (jurisdiction_id, notify_new, notify_decided) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Alignment: how often the signed-in user agrees with each member.
-- Compares only bills where the member cast yes/no and the user voted.
-- Runs as the caller, so RLS limits it to the caller's own votes.
-- ---------------------------------------------------------------------------

create function public.my_alignment(p_jurisdiction text)
returns table (
  member_id uuid,
  name      text,
  title     text,
  active    boolean,
  agreed    bigint,
  compared  bigint
)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.name, m.title, m.active,
         coalesce(s.agreed, 0), coalesce(s.compared, 0)
  from public.members m
  left join (
    select cv.member_id,
           count(*) filter (where (cv.vote = 'yes') = uv.vote) as agreed,
           count(*)                                              as compared
    from public.council_votes cv
    join public.user_votes uv
      on uv.bill_id = cv.bill_id and uv.user_id = (select auth.uid())
    where cv.vote in ('yes', 'no')
    group by cv.member_id
  ) s on s.member_id = m.id
  where m.jurisdiction_id = p_jurisdiction
    and (m.active or coalesce(s.compared, 0) > 0)
  order by m.active desc, m.name;
$$;

grant execute on function public.my_alignment(text) to authenticated;
