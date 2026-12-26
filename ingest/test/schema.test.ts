// Applies the real Supabase migrations to an in-process Postgres (PGlite) with a
// minimal stand-in for Supabase's auth schema and roles, then checks RLS rules.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { IMPACT_IDS, SUBTOPIC_IDS, SUBTOPICS } from '../src/taxonomy.ts';

const MIGRATIONS = join(import.meta.dirname, '../../supabase/migrations');

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`;

// No default grants: the migrations must grant everything the API roles need.

const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';

let db: PGlite;

async function as(user: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ''}', false);`);
  await db.exec(user ? 'set role authenticated' : 'set role anon');
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec('reset role');
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const f of readdirSync(MIGRATIONS).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'));
  }
  // Civic data, as the ingest job would write it.
  await db.exec(`
    insert into auth.users values ('${U1}'), ('${U2}');
    insert into members (id, jurisdiction_id, external_id, name) values
      ('aaaaaaaa-0000-0000-0000-000000000001', 'seattle', '1', 'Alex Rivera'),
      ('aaaaaaaa-0000-0000-0000-000000000002', 'seattle', '2', 'Bo Chen');
    insert into bills (id, jurisdiction_id, external_id, file_number, title, official_title, bill_type, source_url, outcome, decided_on) values
      ('bbbbbbbb-0000-0000-0000-000000000001', 'seattle', '100', 'CB 1', 'Decided bill', 'AN ORDINANCE ...', 'Council Bill', 'https://x', 'passed', '2026-12-01'),
      ('bbbbbbbb-0000-0000-0000-000000000002', 'seattle', '101', 'CB 2', 'Upcoming bill', 'AN ORDINANCE ...', 'Council Bill', 'https://x', null, null),
      ('bbbbbbbb-0000-0000-0000-000000000003', 'seattle', '102', 'CB 3', 'Decided bill 2', 'AN ORDINANCE ...', 'Council Bill', 'https://x', 'failed', '2026-12-02');
    insert into council_votes values
      ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'yes'),
      ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'no'),
      ('bbbbbbbb-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'no'),
      ('bbbbbbbb-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000002', 'absent');
  `);
});

describe('schema', () => {
  it('seeds the three jurisdictions', async () => {
    const r = await as(null, 'select id from jurisdictions order by sort_order');
    expect(r.rows.map((x: any) => x.id)).toEqual(['seattle', 'dc', 'sf']);
  });

  it('creates a profile for each new auth user', async () => {
    const r = await as(U1, 'select id, jurisdiction_id from profiles');
    expect(r.rows).toEqual([{ id: U1, jurisdiction_id: 'seattle' }]);
  });

  it('lets anyone read civic data but not write it', async () => {
    expect((await as(null, 'select count(*)::int n from bills')).rows[0]).toEqual({ n: 3 });
    await expect(as(U1, `update bills set title = 'hacked'`)).rejects.toThrow();
    await expect(as(null, `select count(*) from user_votes`)).rejects.toThrow(/permission denied/);
    await expect(as(null, `select count(*) from ingest_runs`)).rejects.toThrow(/permission denied/);
  });

  it('stamps before_decision and keeps votes private', async () => {
    await as(U1, `insert into user_votes (bill_id, vote, before_decision) values
      ('bbbbbbbb-0000-0000-0000-000000000001', true, true),
      ('bbbbbbbb-0000-0000-0000-000000000002', false, false),
      ('bbbbbbbb-0000-0000-0000-000000000003', true, true)`);
    const mine = await as(U1, 'select bill_id, before_decision from user_votes order by bill_id');
    expect(mine.rows.map((r: any) => r.before_decision)).toEqual([false, true, false]);
    expect((await as(U2, 'select count(*)::int n from user_votes')).rows[0]).toEqual({ n: 0 });
  });

  it('blocks voting as someone else', async () => {
    await expect(
      as(U2, `insert into user_votes (user_id, bill_id, vote) values ('${U1}', 'bbbbbbbb-0000-0000-0000-000000000002', true)`),
    ).rejects.toThrow();
  });

  it('allows changing a vote only while the bill is undecided', async () => {
    await as(U1, `update user_votes set vote = true where bill_id = 'bbbbbbbb-0000-0000-0000-000000000002'`);
    await as(U1, `update user_votes set vote = false where bill_id = 'bbbbbbbb-0000-0000-0000-000000000001'`);
    const r = await as(U1, 'select bill_id, vote from user_votes order by bill_id');
    expect(r.rows.map((x: any) => x.vote)).toEqual([true, true, true]); // decided bill unchanged
    await expect(as(U1, `update user_votes set before_decision = true`)).rejects.toThrow();
  });

  it('rejects upserts that would rewrite locked columns (the app updates, then inserts)', async () => {
    await expect(
      as(U1, `insert into user_votes (bill_id, vote) values ('bbbbbbbb-0000-0000-0000-000000000002', false)
              on conflict (user_id, bill_id) do update set bill_id = excluded.bill_id, vote = excluded.vote`),
    ).rejects.toThrow(/permission denied/);
    const r = await as(U1, `update user_votes set vote = false where bill_id = 'bbbbbbbb-0000-0000-0000-000000000002' returning vote`);
    expect(r.rows).toEqual([{ vote: false }]);
    await as(U1, `update user_votes set vote = true where bill_id = 'bbbbbbbb-0000-0000-0000-000000000002'`);
  });

  it('prefers AI subjects over rule subjects and keeps bill text private', async () => {
    await db.exec(`update bills set rule_subjects = '{housing}' where id = 'bbbbbbbb-0000-0000-0000-000000000002'`);
    let r = await as(null, `select subjects, subjects_source from bills where id = 'bbbbbbbb-0000-0000-0000-000000000002'`);
    expect(r.rows[0]).toEqual({ subjects: ['housing'], subjects_source: 'rules' });
    await db.exec(`update bills set ai_subjects = '{transportation,environment}' where id = 'bbbbbbbb-0000-0000-0000-000000000002'`);
    r = await as(null, `select subjects, subjects_source from bills where id = 'bbbbbbbb-0000-0000-0000-000000000002'`);
    expect(r.rows[0]).toEqual({ subjects: ['transportation', 'environment'], subjects_source: 'ai' });
    r = await as(null, `select count(*)::int n from bills where subjects && '{environment}'`);
    expect(r.rows[0]).toEqual({ n: 1 });

    expect((await as(null, 'select count(*)::int n from subjects')).rows[0]).toEqual({ n: 15 });
    await db.exec(`insert into bill_texts (bill_id, text) values ('bbbbbbbb-0000-0000-0000-000000000002', 'SECTION 1')`);
    await expect(as(U1, 'select * from bill_texts')).rejects.toThrow(/permission denied/);
    await expect(as(null, 'select * from ai_batches')).rejects.toThrow(/permission denied/);
  });

  it('computes alignment from yes/no council votes only', async () => {
    const r = await as(U1, `select name, agreed::int, compared::int from my_alignment('seattle')`);
    // Bill 1 passed: user yes; Alex yes (agree), Bo no (disagree).
    // Bill 3: user yes; Alex no (disagree), Bo absent (ignored).
    expect(r.rows).toEqual([
      { name: 'Alex Rivera', agreed: 1, compared: 2 },
      { name: 'Bo Chen', agreed: 0, compared: 1 },
    ]);
    const other = await as(U2, `select agreed::int, compared::int from my_alignment('seattle')`);
    expect(other.rows.every((x: any) => x.compared === 0)).toBe(true);
  });

  it('ranks the feed: upcoming first, contested next, routine and voted bills hidden', async () => {
    await db.exec(`
      insert into bills (id, jurisdiction_id, external_id, file_number, title, official_title, bill_type, source_url, outcome, decided_on, introduced_on, yes_count, no_count, routine_rule) values
        ('cccccccc-0000-0000-0000-000000000001', 'dc', 'F1', 'B1', 'Unanimous', 't', 'Bill', 'https://x', 'passed', current_date - 3, current_date - 30, 13, 0, false),
        ('cccccccc-0000-0000-0000-000000000002', 'dc', 'F2', 'B2', 'Contested', 't', 'Bill', 'https://x', 'passed', current_date - 3, current_date - 30, 7, 6, false),
        ('cccccccc-0000-0000-0000-000000000003', 'dc', 'F3', 'B3', 'Upcoming', 't', 'Bill', 'https://x', null, null, current_date - 5, 0, 0, false),
        ('cccccccc-0000-0000-0000-000000000004', 'dc', 'F4', 'B4', 'Street naming', 't', 'Bill', 'https://x', null, null, current_date - 1, 0, 0, true),
        ('cccccccc-0000-0000-0000-000000000005', 'dc', 'F5', 'B5', 'Voted already', 't', 'Bill', 'https://x', null, null, current_date - 1, 0, 0, false);
      insert into user_votes (user_id, bill_id, vote) values ('${U2}', 'cccccccc-0000-0000-0000-000000000005', true);
    `);
    const titles = async (sql: string) => (await as(U2, sql)).rows.map((r: any) => r.title);
    // A close, freshly decided vote outranks a bill that's merely pending in committee...
    expect(await titles(`select title from bill_feed('dc', p_subjects => null)`)).toEqual(['Contested', 'Upcoming', 'Unanimous']);
    // ...but a bill with a vote coming up goes first.
    await db.exec(`update bills set next_vote_on = current_date + 6, next_vote_label = 'On the agenda' where id = 'cccccccc-0000-0000-0000-000000000003'`);
    expect(await titles(`select title from bill_feed('dc', p_subjects => null, p_contested_only => true)`)).toEqual(['Contested']);
    expect(await titles(`select title from bill_feed('dc', p_subjects => null)`)).toEqual(['Upcoming', 'Contested', 'Unanimous']);
    expect(await titles(`select title from bill_feed('dc', p_subjects => null, p_include_routine => true)`)).toEqual(['Upcoming', 'Contested', 'Unanimous', 'Street naming']);
    const c = await as(null, `select contested, routine from bills where id = 'cccccccc-0000-0000-0000-000000000002'`);
    expect(c.rows[0]).toEqual({ contested: true, routine: false });
    await db.exec(`update bills set ai_routine = false where id = 'cccccccc-0000-0000-0000-000000000004'`);
    expect(await titles(`select title from bill_feed('dc', p_subjects => null)`)).toContain('Street naming'); // AI overrides the rule
  });

  it('seeds impact areas and subtopics exactly as taxonomy.ts defines them', async () => {
    const impacts = (await as(null, `select id from impact_areas order by sort_order`)).rows.map((r: any) => r.id);
    expect(impacts).toEqual(IMPACT_IDS);
    const subs = (await as(null, `select id, subject_id from subtopics order by sort_order`)).rows;
    expect(subs).toEqual(SUBTOPIC_IDS.map((id) => ({ id, subject_id: SUBTOPICS[id][0] })));
  });

  it('shows one bill per family and hides the family once any version is voted on', async () => {
    await db.exec(`
      insert into bills (id, jurisdiction_id, external_id, file_number, title, official_title, bill_type, source_url, introduced_on, family_key, version_rank) values
        ('eeeeeeee-0000-0000-0000-000000000001', 'sf', 'G1', 'E1', 'Porch Emergency', 't', 'Bill', 'https://x', current_date - 2, 'porch', 1),
        ('eeeeeeee-0000-0000-0000-000000000002', 'sf', 'G2', 'E2', 'Porch Temporary', 't', 'Bill', 'https://x', current_date - 2, 'porch', 2),
        ('eeeeeeee-0000-0000-0000-000000000003', 'sf', 'G3', 'E3', 'Porch', 't', 'Bill', 'https://x', current_date - 9, 'porch', 0),
        ('eeeeeeee-0000-0000-0000-000000000004', 'sf', 'G4', 'E4', 'Solo', 't', 'Bill', 'https://x', current_date - 2, null, 0);
    `);
    const titles = async (u: string) => (await as(u, `select title from bill_feed('sf', p_subjects => null)`)).rows.map((r: any) => r.title).sort();
    expect(await titles(U1)).toEqual(['Porch', 'Solo']);
    await as(U1, `insert into user_votes (bill_id, vote) values ('eeeeeeee-0000-0000-0000-000000000002', true)`);
    expect(await titles(U1)).toEqual(['Solo']);
    expect(await titles(U2)).toEqual(['Porch', 'Solo']);
  });

  it('filters the feed by several topics, subtopics and groups', async () => {
    await db.exec(`
      update bills set ai_subjects = '{housing}', impacts = '{renters}', subtopics = '{rent_tenants}' where id = 'eeeeeeee-0000-0000-0000-000000000004';
      update bills set ai_subjects = '{transportation}', impacts = '{drivers}', subtopics = '{parking}' where id = 'eeeeeeee-0000-0000-0000-000000000003';
    `);
    const t = async (args: string) =>
      (await as(U2, `select title from bill_feed('sf'${args || ', p_subjects => null'})`)).rows.map((r: any) => r.title).sort();
    expect(await t(``)).toEqual(['Porch', 'Solo']);
    expect(await t(`, p_subjects => '{housing,transportation}'`)).toEqual(['Porch', 'Solo']);
    expect(await t(`, p_subjects => '{transportation}', p_subtopics => '{rent_tenants}'`)).toEqual(['Porch', 'Solo']);
    expect(await t(`, p_subtopics => '{parking}'`)).toEqual(['Porch']);
    expect(await t(`, p_impacts => '{renters,seniors}'`)).toEqual(['Solo']);
    expect(await t(`, p_subjects => '{transportation}', p_impacts => '{renters}'`)).toEqual([]);
    expect(await t(`, p_subjects => '{}', p_impacts => '{}'`)).toEqual(['Porch', 'Solo']);
  });

  it('reports contested alignment separately and by subject', async () => {
    await db.exec(`update bills set no_count = 1, yes_count = 1, rule_subjects = '{housing}' where id = 'bbbbbbbb-0000-0000-0000-000000000001'`);
    const r = await as(U1, `select name, agreed::int, compared::int, contested_agreed::int ca, contested_compared::int cc from my_alignment('seattle') order by name`);
    expect(r.rows).toEqual([
      { name: 'Alex Rivera', agreed: 1, compared: 2, ca: 1, cc: 1 },
      { name: 'Bo Chen', agreed: 0, compared: 1, ca: 0, cc: 1 },
    ]);
    const bySubject = await as(U1, `select subject, agreed::int, compared::int from my_alignment_by_subject('aaaaaaaa-0000-0000-0000-000000000001')`);
    expect(bySubject.rows).toEqual([{ subject: 'housing', agreed: 1, compared: 1 }]);
  });

  it('shows community results only once 25 people have voted, and never to anonymous visitors', async () => {
    const bill = 'cccccccc-0000-0000-0000-000000000003';
    const ids = Array.from({ length: 25 }, (_, i) => `dddddddd-0000-0000-0000-${String(i).padStart(12, '0')}`);
    await db.exec(`insert into auth.users values ${ids.map((id) => `('${id}')`).join(',')}`);
    for (const [i, id] of ids.slice(0, 24).entries()) await as(id, `insert into user_votes (bill_id, vote) values ('${bill}', ${i % 3 !== 0})`);
    expect((await as(U1, `select * from community_results(array['${bill}']::uuid[])`)).rows).toEqual([]);
    await as(ids[24]!, `insert into user_votes (bill_id, vote) values ('${bill}', true)`);
    const r = await as(U1, `select yes::int, no::int, total::int from community_results(array['${bill}']::uuid[])`);
    expect(r.rows).toEqual([{ yes: 17, no: 8, total: 25 }]);
    await expect(as(null, `select * from community_results(array['${bill}']::uuid[])`)).rejects.toThrow(/permission denied/);
  });

  it('counts votes on every bill and shows the split from 10 votes', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `dddddddd-0000-0000-0000-${String(i).padStart(12, '0')}`);
    await db.exec(`insert into bills (id, jurisdiction_id, external_id, file_number, title, official_title, bill_type, source_url)
                   values ('ffffffff-0000-0000-0000-000000000001', 'sf', 'T1', 'T1', 'Tally', 't', 'Bill', 'https://x')`);
    const bill = 'ffffffff-0000-0000-0000-000000000001';
    for (const [i, id] of ids.slice(0, 9).entries()) await as(id, `insert into user_votes (bill_id, vote) values ('${bill}', ${i < 6})`);
    const q = `select total::int, yes::int, no::int from vote_tallies(array['${bill}']::uuid[])`;
    expect((await as(U1, q)).rows).toEqual([{ total: 9, yes: null, no: null }]);
    await as(ids[9]!, `insert into user_votes (bill_id, vote) values ('${bill}', false)`);
    expect((await as(U1, q)).rows).toEqual([{ total: 10, yes: 6, no: 4 }]);
    await expect(as(null, q)).rejects.toThrow(/permission denied/);
  });

  it('takes reports on AI summaries, keeps them private, and hides a summary after 3 accuracy reports', async () => {
    const bill = 'ffffffff-0000-0000-0000-000000000001';
    await db.exec(`update bills set ai_input_hash = 'h1', ai_summary = '{"one_liner":"x"}' where id = '${bill}'`);
    const ids = Array.from({ length: 4 }, (_, i) => `dddddddd-0000-0000-0000-${String(i).padStart(12, '0')}`);
    const hidden = async () => (await db.query(`select ai_hidden from bills where id = '${bill}'`)).rows[0];
    // Anonymous accounts' reports are recorded but never count toward hiding.
    const anon = ['dddddddd-0000-0000-0000-0000000000a1', 'dddddddd-0000-0000-0000-0000000000a2', 'dddddddd-0000-0000-0000-0000000000a3'];
    await db.exec(`insert into auth.users (id, is_anonymous) values ${anon.map((id) => `('${id}', true)`).join(',')}`);
    for (const id of anon) await as(id, `insert into summary_reports (bill_id, reason) values ('${bill}', 'inaccurate')`);
    expect(await hidden()).toEqual({ ai_hidden: false });
    await as(ids[0]!, `insert into summary_reports (bill_id, reason) values ('${bill}', 'tags')`);
    await as(ids[1]!, `insert into summary_reports (bill_id, reason, note) values ('${bill}', 'inaccurate', 'wrong date')`);
    await as(ids[2]!, `insert into summary_reports (bill_id, reason) values ('${bill}', 'missing')`);
    expect(await hidden()).toEqual({ ai_hidden: false });
    await expect(as(ids[1]!, `insert into summary_reports (bill_id, reason) values ('${bill}', 'inaccurate')`)).rejects.toThrow(/duplicate/);
    await expect(as(ids[3]!, `insert into summary_reports (bill_id, user_id, reason) values ('${bill}', '${U1}', 'inaccurate')`)).rejects.toThrow(/permission denied/);
    await as(ids[3]!, `insert into summary_reports (bill_id, reason) values ('${bill}', 'inaccurate')`);
    expect(await hidden()).toEqual({ ai_hidden: true });
    expect((await db.query(`select count(*)::int n from summary_reports where ai_input_hash = 'h1'`)).rows[0]).toEqual({ n: 7 });
    await expect(as(ids[1]!, `select * from summary_reports`)).rejects.toThrow(/permission denied/);
    await expect(as(ids[1]!, `select * from summary_reports_open`)).rejects.toThrow(/permission denied/);
  });

  it('reports weekly activity to the service role only', async () => {
    await db.exec('set role service_role');
    const rows = (await db.query(`select active_voters::int, votes::int from weekly_activity()`)).rows as any[];
    await db.exec('reset role');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].active_voters).toBeGreaterThan(0);
    await expect(as(U1, `select * from weekly_activity()`)).rejects.toThrow(/permission denied/);
  });

  it('saves each user’s filters on their own profile, with a size cap', async () => {
    await as(U1, `update profiles set filters = '{"vote": {"subjects": ["housing"], "impacts": ["renters"], "subtopics": [], "split": true, "routine": false}}'`);
    expect((await as(U1, `select filters->'vote'->'subjects' s from profiles`)).rows).toEqual([{ s: ['housing'] }]);
    expect((await as(U2, `select filters from profiles`)).rows).toEqual([{ filters: {} }]);
    await expect(as(U1, `update profiles set filters = jsonb_build_object('x', repeat('a', 20000))`)).rejects.toThrow(/profiles_filters_size/);
  });

  it('lets users set their own district but not other profile fields', async () => {
    await as(U1, `update profiles set district_id = 'ward-1'`);
    expect((await as(U1, `select district_id from profiles`)).rows).toEqual([{ district_id: 'ward-1' }]);
    await expect(as(U1, `update profiles set id = '${U2}'`)).rejects.toThrow(/permission denied/);
    expect((await as(null, `select count(*)::int n from districts`)).rows[0]).toEqual({ n: 0 });
  });

  it('registers devices: web needs a real push service and keys, and a device moves with whoever used it last', async () => {
    const reg = `select register_push_device($1, $2, $3::jsonb)`;
    const ep = 'https://web.push.apple.com/abc';
    const keys = JSON.stringify({ p256dh: 'p', auth: 'a' });
    await as(U1, reg, [ep, 'web', keys]);
    await as(U2, reg, [ep, 'web', keys]);
    expect((await as(U1, `select token from push_tokens`)).rows).toEqual([]);
    expect((await as(U2, `select token from push_tokens`)).rows).toEqual([{ token: ep }]);
    for (const bad of ['https://evil.example/x', 'https://web.push.apple.com.evil.example/x', 'https://evil.example/https://web.push.apple.com/', 'http://web.push.apple.com/x'])
      await expect(as(U1, reg, [bad, 'web', keys])).rejects.toThrow(/push_tokens_web_shape/);
    await expect(as(U1, reg, [ep, 'web', null])).rejects.toThrow(/push_tokens_web_shape/);
    await expect(as(null, reg, [ep, 'web', keys])).rejects.toThrow(/permission denied/);
    for (let i = 0; i < 12; i++) await as(U1, reg, [`https://fcm.googleapis.com/fcm/send/${i}`, 'web', keys]);
    expect((await as(U1, `select count(*)::int n from push_tokens`)).rows).toEqual([{ n: 10 }]);
    await as(U1, reg, ['ExponentPushToken[x]', 'ios', null]);
  });

  it('lets people read the app config but not change it, and set the new preferences', async () => {
    await db.exec(`set role service_role; insert into app_config (key, value) values ('vapid_public_key', 'k'); reset role;`);
    expect((await as(null, `select value from app_config`)).rows).toEqual([{ value: 'k' }]);
    await expect(as(U1, `update app_config set value = 'x'`)).rejects.toThrow(/permission denied/);
    await as(U1, `update profiles set notify_upcoming = false, notify_subjects = '{housing}'`);
    expect((await as(U1, `select notify_upcoming, notify_subjects from profiles`)).rows).toEqual([{ notify_upcoming: false, notify_subjects: ['housing'] }]);
  });

  it('records setup and follow alerts on your own profile only', async () => {
    await as(U1, `update profiles set onboarded_at = now(), notify_follows = false`);
    expect((await as(U1, `select onboarded_at is not null done, notify_follows from profiles`)).rows).toEqual([{ done: true, notify_follows: false }]);
    expect((await as(U2, `select onboarded_at is not null done, notify_follows from profiles`)).rows).toEqual([{ done: false, notify_follows: true }]);
  });

  it('keeps alert settings per city, for your own profile only', async () => {
    await as(U1, `update profiles set city_settings = '{"dc":{"alerts":"all","district":"ward-1"},"nyc":{"alerts":"follow"}}'`);
    expect((await as(U1, `select city_settings->'dc'->>'alerts' dc, city_settings->'nyc'->>'alerts' nyc from profiles`)).rows).toEqual([{ dc: 'all', nyc: 'follow' }]);
    expect((await as(U2, `select city_settings->'nyc'->>'alerts' nyc from profiles`)).rows).toEqual([{ nyc: null }]);
    await expect(as(U1, `update profiles set city_settings = '[]'`)).rejects.toThrow(/city_settings_shape/);
  });
});
