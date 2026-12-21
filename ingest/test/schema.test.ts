// Applies the real Supabase migrations to an in-process Postgres (PGlite) with a
// minimal stand-in for Supabase's auth schema and roles, then checks RLS rules.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const MIGRATIONS = join(import.meta.dirname, '../../supabase/migrations');

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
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
});
