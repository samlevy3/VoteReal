-- Multi-select feed filters.
-- Topics: a bill matches if it has any chosen subject OR any chosen subtopic. (The app sends a subject only
-- when none of its subtopics are picked, so picking subtopics narrows that subject.)
-- Who it affects: any chosen group. Topics and groups combine with AND.
--
-- Added next to the single-select version rather than replacing it, so the deployed app keeps working
-- until the new one ships. The two never clash: callers name their arguments (p_subjects vs p_subject).
-- Drop the old one in a later migration.

create function public.bill_feed(
  p_jurisdiction    text,
  p_subjects        text[]  default null,
  p_subtopics       text[]  default null,
  p_impacts         text[]  default null,
  p_contested_only  boolean default false,
  p_include_routine boolean default false,
  p_limit           int     default 150
)
returns setof public.bills
language sql stable security invoker set search_path = '' as $$
  with candidates as (
    select b
    from public.bills b
    where b.jurisdiction_id = p_jurisdiction
      and not b.withdrawn
      and (
        (coalesce(cardinality(p_subjects), 0) = 0 and coalesce(cardinality(p_subtopics), 0) = 0)
        or b.subjects && p_subjects
        or b.subtopics && p_subtopics
      )
      and (coalesce(cardinality(p_impacts), 0) = 0 or b.impacts && p_impacts)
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
    f.routine,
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

revoke execute on function public.bill_feed(text, text[], text[], text[], boolean, boolean, int) from public, anon;
grant execute on function public.bill_feed(text, text[], text[], text[], boolean, boolean, int) to authenticated;
