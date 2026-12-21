-- Subject tags and summaries for bills.

-- Fixed subject list used for filters. The ingest job only assigns ids from this table.
create table public.subjects (
  id         text primary key,
  label      text not null,
  sort_order int  not null
);

insert into public.subjects (id, label, sort_order) values
  ('housing',        'Housing',                     1),
  ('transportation', 'Transportation',              2),
  ('public_safety',  'Public safety',               3),
  ('budget_taxes',   'Budget & taxes',              4),
  ('land_use',       'Land use & zoning',           5),
  ('environment',    'Environment & climate',       6),
  ('health',         'Health',                      7),
  ('education',      'Education & youth',           8),
  ('labor',          'Workers & labor',             9),
  ('business',       'Business & economy',         10),
  ('parks_culture',  'Parks, arts & culture',      11),
  ('social_services','Homelessness & services',    12),
  ('infrastructure', 'Utilities & infrastructure', 13),
  ('civil_rights',   'Civil rights',               14),
  ('government',     'Government & elections',     15);

alter table public.bills
  add column committees             text[] not null default '{}',
  -- Tags from free rules (committee + keywords), written by every ingest run.
  add column rule_subjects          text[] not null default '{}',
  -- Tags from the AI step; preferred when present.
  add column ai_subjects            text[] not null default '{}',
  -- Plain-language summary published by the city itself (e.g. DC "BILL SUMMARY", SF Legislative Digest).
  add column official_summary       text,
  add column official_summary_label text,
  add column official_summary_url   text,
  -- AI summary of the official text: {one_liner, bullets[], who_it_affects, yes_means, no_means}
  add column ai_summary             jsonb,
  add column ai_model               text,
  add column ai_generated_at        timestamptz,
  add column ai_input_hash          text;

-- What the app filters on: AI tags when we have them, otherwise rule tags.
alter table public.bills
  add column subjects text[] generated always as
    (case when cardinality(ai_subjects) > 0 then ai_subjects else rule_subjects end) stored,
  add column subjects_source text generated always as
    (case when cardinality(ai_subjects) > 0 then 'ai' when cardinality(rule_subjects) > 0 then 'rules' end) stored;

create index bills_subjects_idx on public.bills using gin (subjects);

-- Extracted bill text used as AI input. Not exposed through the API.
create table public.bill_texts (
  bill_id    uuid primary key references public.bills(id) on delete cascade,
  text       text not null,
  source     text,
  updated_at timestamptz not null default now()
);

-- Anthropic Message Batches in flight, so results can be collected on a later run.
create table public.ai_batches (
  id           text primary key,
  created_at   timestamptz not null default now(),
  status       text not null default 'submitted' check (status in ('submitted', 'done', 'failed')),
  bill_ids     uuid[] not null,
  input_hashes text[] not null,
  model        text not null,
  finished_at  timestamptz,
  error        text
);

alter table public.subjects   enable row level security;
alter table public.bill_texts enable row level security;
alter table public.ai_batches enable row level security;

create policy "public read" on public.subjects for select to anon, authenticated using (true);

grant select on public.subjects to anon, authenticated;
grant select, insert, update, delete on public.subjects, public.bill_texts, public.ai_batches to service_role;
