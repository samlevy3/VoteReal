import { describe, expect, it, vi } from 'vitest';
import { PIPELINE_VERSION, runJurisdiction } from '../src/pipeline.ts';
import type { NormalizedBill, SourceAdapter } from '../src/types.ts';
import { MemoryStore } from './helpers.ts';

const bill = (id: string, over: Partial<NormalizedBill> = {}): NormalizedBill => ({
  externalId: id, fileNumber: `CB ${id}`, title: `Bill ${id}`, officialTitle: `AN ORDINANCE ${id}`, billType: 'Council Bill',
  status: null, introducedOn: '2026-12-20', decidedOn: null, outcome: null, sourceUrl: 'https://x', documents: [], sponsors: [], votes: [],
  ...over,
});

function adapter(bills: Record<string, NormalizedBill>, hashes: Record<string, string>, roster = true): SourceAdapter & { detail: ReturnType<typeof vi.fn> } {
  const detail = vi.fn(async (id: string) => bills[id] ?? null);
  return {
    detail,
    members: async () => (roster ? [{ externalId: '1', name: 'Alex', active: true }, { externalId: '2', name: 'Bo', active: true }] : null),
    listBills: async () => Object.keys(hashes).map((externalId) => ({ externalId, hash: hashes[externalId]! })),
    bill: detail,
  };
}

const NOW = new Date('2026-12-21T15:00:00Z');
const quiet = () => {};

describe('pipeline', () => {
  it('upserts bills and votes and skips unchanged ones on the next run', async () => {
    const store = new MemoryStore();
    const decided = bill('1', { outcome: 'passed', decidedOn: '2026-12-01', votes: [
      { memberExternalId: '1', memberName: 'Alex', vote: 'yes' },
      { memberExternalId: '2', memberName: 'Bo', vote: 'no' },
    ] });
    const a = adapter({ '1': decided, '2': bill('2') }, { '1': 'h1', '2': 'h2' });
    const s1 = await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null });
    expect(s1).toMatchObject({ listed: 2, changed: 2, upserted: 2, failed: 0 });
    expect(store.votes.get(store.bills.get('seattle:1')!.id)).toHaveLength(2);
    expect(store.runs.at(-1)).toMatchObject({ ok: true });

    const s2 = await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null });
    expect(s2).toMatchObject({ changed: 0, upserted: 0 });
    expect(a.detail).toHaveBeenCalledTimes(2);
  });

  it('does not add bills that died before first sight, but flags known ones', async () => {
    const store = new MemoryStore();
    await runJurisdiction({ jurisdiction: 'sf', cityName: 'SF', adapter: adapter({ '5': bill('5') }, { '5': 'a' }), store, now: NOW, notify: false, log: quiet, extract: null });
    const a = adapter({ '5': bill('5', { dead: true }), '6': bill('6', { dead: true }) }, { '5': 'b', '6': 'x' });
    await runJurisdiction({ jurisdiction: 'sf', cityName: 'SF', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null });
    expect(store.bills.get('sf:5')?.dead).toBe(true);
    expect(store.bills.has('sf:6')).toBe(false);
  });

  it('does not add bills decided over a year ago', async () => {
    const store = new MemoryStore();
    const a = adapter({ '7': bill('7', { outcome: 'passed', decidedOn: '2002-11-07' }), '8': bill('8', { outcome: 'passed', decidedOn: '2026-02-01' }) }, { '7': 'a', '8': 'a' });
    await runJurisdiction({ jurisdiction: 'nyc', cityName: 'NYC', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null });
    expect([...store.bills.keys()]).toEqual(['nyc:8']);
  });

  it('derives the current members from the newest roll call when the source has no roster (DC)', async () => {
    const store = new MemoryStore();
    const v = (id: string, name: string) => ({ memberExternalId: id, memberName: name, vote: 'yes' as const });
    const a = adapter(
      {
        B1: bill('B1', { outcome: 'passed', decidedOn: '2026-06-02', votes: [v('trayon-white', 'Trayon White'), v('charles-allen', 'Charles Allen')] }),
        B2: bill('B2', { outcome: 'passed', decidedOn: '2026-12-02', votes: [v('jamal-holtz', 'Jamal Holtz'), v('charles-allen', 'Charles Allen')] }),
      },
      { B1: 'h', B2: 'h' },
      false,
    );
    await runJurisdiction({ jurisdiction: 'dc', cityName: 'DC', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null });
    expect(store.members.get('dc:charles-allen')).toMatchObject({ name: 'Charles Allen', active: true });
    expect(store.members.get('dc:jamal-holtz')?.active).toBe(true);
    expect(store.members.get('dc:trayon-white')?.active).toBe(false);
  });

  it('notifies followers about fresh bills only, and voters when bills are decided', async () => {
    const store = new MemoryStore();
    store.tokens.push({ token: 'ExponentPushToken[a]', userId: 'u1', jurisdiction: 'seattle' });
    store.tokens.push({ token: 'ExponentPushToken[b]', userId: 'u2', jurisdiction: 'seattle' });
    const push = vi.fn(async (m: { to: string }[]) => ({ sent: m.length, deadTokens: ['ExponentPushToken[b]'] }));

    // First run: one fresh bill, one stale bill from the backfill.
    let a = adapter({ '1': bill('1'), '2': bill('2', { introducedOn: '2026-09-01' }) }, { '1': 'a', '2': 'a' });
    await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: true, push, log: quiet, extract: null });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toEqual([
      { to: 'ExponentPushToken[a]', title: 'New Seattle bill', body: 'Bill 1', data: { billId: store.bills.get('seattle:1')!.id } },
      { to: 'ExponentPushToken[b]', title: 'New Seattle bill', body: 'Bill 1', data: { billId: store.bills.get('seattle:1')!.id } },
    ]);
    expect(store.deleted).toEqual(['ExponentPushToken[b]']);

    // u1 votes on bill 1 before the council does; then the council decides it.
    store.userVotes.push({ userId: 'u1', billId: store.bills.get('seattle:1')!.id, beforeDecision: true });
    a = adapter({ '1': bill('1', { outcome: 'passed', decidedOn: '2026-12-21' }), '2': bill('2', { introducedOn: '2026-09-01' }) }, { '1': 'b', '2': 'a' });
    push.mockClear();
    await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: true, push, log: quiet, extract: null });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toEqual([
      { to: 'ExponentPushToken[a]', title: 'Council vote: passed', body: 'Bill 1 — see how you compare.', data: { billId: store.bills.get('seattle:1')!.id } },
    ]);

    // Nothing pending afterwards.
    push.mockClear();
    await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: true, push, log: quiet, extract: null });
    expect(push).not.toHaveBeenCalled();
  });

  it('marks the run failed when many bills fail', async () => {
    const store = new MemoryStore();
    const hashes = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), 'h']));
    const a: SourceAdapter = { members: async () => null, listBills: async () => Object.keys(hashes).map((externalId) => ({ externalId, hash: 'h' })), bill: async () => { throw new Error('boom'); } };
    await expect(runJurisdiction({ jurisdiction: 'sf', cityName: 'SF', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null })).rejects.toThrow('10 of 10');
    expect(store.runs.at(-1)).toMatchObject({ ok: false });
  });
});

describe('incremental runs', () => {
  it('does a full refresh when stored bills come from an older pipeline version', async () => {
    const store = new MemoryStore();
    store.lastRun = new Date('2026-12-20T00:00:00Z');
    await store.upsertBill('dc', bill('B1'), 'p1|old');
    const sinces: Date[] = [];
    const a: SourceAdapter = { members: async () => null, listBills: async (s) => (sinces.push(s), []), bill: async () => null };
    await runJurisdiction({ jurisdiction: 'dc', cityName: 'DC', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null, backfillDays: 120 });
    expect(sinces[0]!.toISOString().slice(0, 10)).toBe('2026-08-23');
  });

  it('does not reset the current members from an older roll call', async () => {
    const store = new MemoryStore();
    const v = (id: string) => ({ memberExternalId: id, memberName: id, vote: 'yes' as const });
    await runJurisdiction({
      jurisdiction: 'dc', cityName: 'DC', store, now: NOW, notify: false, log: quiet, extract: null,
      adapter: adapter({ B2: bill('B2', { outcome: 'passed', decidedOn: '2026-12-16', votes: [v('new-member')] }) }, { B2: 'h' }, false),
    });
    await runJurisdiction({
      jurisdiction: 'dc', cityName: 'DC', store, now: NOW, notify: false, log: quiet, extract: null,
      adapter: adapter({ B1: bill('B1', { outcome: 'passed', decidedOn: '2026-06-01', votes: [v('old-member')] }) }, { B1: 'h' }, false),
    });
    expect(store.members.get('dc:new-member')?.active).toBe(true);
    expect(store.members.get('dc:old-member')?.active).toBe(false);
  });
});

describe('prepare (official summary, tags, text)', () => {
  it('uses the source summary, tags by rules, and keeps the first readable text', async () => {
    const { prepare } = await import('../src/pipeline.ts');
    const b = bill('9', {
      committees: ['Housing'],
      officialSummary: { text: 'Would cap rent increases for tenants.', label: 'Council bill summary', url: 'https://x/9' },
      textDocs: [{ label: 'Enrolled', url: 'https://x/enrolled.pdf' }, { label: 'Introduced', url: 'https://x/intro.pdf' }],
    });
    const extract = vi.fn(async (u: string) => (u.includes('enrolled') ? null : { text: 'SECTION 1. '.repeat(60) }));
    const r = await prepare(b, extract, () => {});
    expect(r.extras.officialSummary?.label).toBe('Council bill summary');
    expect(r.extras.ruleSubjects).toContain('housing');
    expect(r.text?.source).toBe('https://x/intro.pdf');
  });

  it('extracts the official summary from a summary document when the source has no text', async () => {
    const { prepare } = await import('../src/pipeline.ts');
    const b = bill('10', { summaryDoc: { label: 'City Attorney legislative digest', url: 'https://x/digest.pdf' } });
    const r = await prepare(b, async () => ({ text: 'This ordinance would require the city to plant 500 street trees each year in neighborhoods with low canopy.' }), () => {});
    expect(r.extras.officialSummary).toMatchObject({ label: 'City Attorney legislative digest', url: 'https://x/digest.pdf' });
    expect(r.extras.ruleSubjects).toContain('environment');
  });

  it('re-processes every bill when the pipeline version changes', async () => {
    const store = new MemoryStore();
    const a = adapter({ '1': bill('1') }, { '1': 'h' });
    await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null });
    expect(store.bills.get('seattle:1')?.hash.startsWith(`${PIPELINE_VERSION}|`)).toBe(true);
  });
});

describe('engagement features in the pipeline', () => {
  const rows = [{ id: 'ward-1', name: 'Ward 1', geometry: { type: 'Polygon' as const, coordinates: [] }, rep_name: 'Bo', rep_email: 'bo@x.gov', rep_phone: null, rep_url: null }];
  const cfg = { url: 'x', idField: 'WARD', idPrefix: 'ward', label: (id: string) => `Ward ${id}`, repNameField: 'REP_NAME' };

  it('syncs city settings, district seats, routine flags and vote counts', async () => {
    const store = new MemoryStore();
    const v = (id: string, vote: 'yes' | 'no') => ({ memberExternalId: id, memberName: id === '1' ? 'Alex' : 'Bo', vote });
    const a = adapter({ '1': bill('1', { title: 'Main Street Way Designation Act', outcome: 'passed', decidedOn: '2026-12-01', votes: [v('1', 'yes'), v('2', 'no')] }) }, { '1': 'h' });
    await runJurisdiction({
      jurisdiction: 'dc', cityName: 'DC', adapter: a, store, now: NOW, notify: false, log: quiet, extract: null,
      meta: { id: 'dc', name: 'DC', body_name: 'Council', member_noun: 'Councilmember', source: 'x', source_url: 'https://x', contact_url: null, sort_order: 1 },
      districts: cfg, loadDistricts: async () => rows,
    });
    expect(store.jurisdictions.get('dc')?.body_name).toBe('Council');
    expect(store.bills.get('dc:1')?.extras?.routineRule).toBe(true);
    expect(store.members.get('dc:2')).toMatchObject({ seat: 'district', district_id: 'ward-1', email: 'bo@x.gov' });
    expect(store.members.get('dc:1')).toMatchObject({ seat: 'at_large' });
  });

  it('treats every member as citywide when a city has no districts (future cities)', async () => {
    const store = new MemoryStore();
    await runJurisdiction({ jurisdiction: 'newtown', cityName: 'Newtown', adapter: adapter({}, {}), store, now: NOW, notify: false, log: quiet, extract: null });
    expect([...store.members.values()].every((m) => m.seat === 'at_large')).toBe(true);
  });

  it('applies agendas and tells people who voted that a vote is coming up, once', async () => {
    const store = new MemoryStore();
    store.tokens.push({ token: 'ExponentPushToken[a]', userId: 'u1', jurisdiction: 'dc' });
    const push = vi.fn(async (m: { to: string }[]) => ({ sent: m.length, deadTokens: [] }));
    const a = { ...adapter({ '7': bill('7', { introducedOn: '2026-01-01' }) }, { '7': 'h' }), agenda: async () => [{ externalId: '7', date: '2027-01-06', label: 'On the Jan 6 agenda' }] };
    await runJurisdiction({ jurisdiction: 'dc', cityName: 'DC', memberNoun: 'councilmember', adapter: a, store, now: NOW, notify: true, push, log: quiet, extract: null });
    expect(push).not.toHaveBeenCalled(); // nobody voted yet; the notice is still marked as handled

    // Same agenda, someone votes, then the date moves: they get exactly one notice for the new date.
    store.userVotes.push({ userId: 'u1', billId: store.bills.get('dc:7')!.id, beforeDecision: true });
    const moved = { ...a, agenda: async () => [{ externalId: '7', date: '2027-01-20', label: 'On the Jan 20 agenda' }] };
    await runJurisdiction({ jurisdiction: 'dc', cityName: 'DC', memberNoun: 'councilmember', adapter: moved, store, now: NOW, notify: true, push, log: quiet, extract: null });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toEqual([
      { to: 'ExponentPushToken[a]', title: 'Vote coming up', body: 'Bill 7: On the Jan 20 agenda. Tell your councilmember how you\'d vote.', data: { billId: store.bills.get('dc:7')!.id } },
    ]);
    await runJurisdiction({ jurisdiction: 'dc', cityName: 'DC', memberNoun: 'councilmember', adapter: moved, store, now: NOW, notify: true, push, log: quiet, extract: null });
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('saves the hearing record excerpt next to the bill text', async () => {
    const store = new MemoryStore();
    const report = 'Cover page. SUMMARY OF TESTIMONY ' + 'The DC Tenants Union testified in support of the bill. '.repeat(20) + 'IMPACT ON EXISTING LAW Amends the code.';
    const b = bill('7', {
      textDocs: [{ label: 'Introduced', url: 'https://x/text.pdf' }],
      recordDoc: { label: 'Committee report', url: 'https://x/report.pdf' },
    });
    const extract = async (url: string) => ({ text: url.endsWith('report.pdf') ? report : 'Bill text. '.repeat(60), pages: 1 });
    await runJurisdiction({ jurisdiction: 'dc', cityName: 'DC', adapter: adapter({ '7': b }, { '7': 'a' }), store, now: NOW, notify: false, log: quiet, extract });
    const saved = [...store.texts.values()][0]!;
    expect(saved.record?.source).toBe('https://x/report.pdf');
    expect(saved.record?.text.startsWith('SUMMARY OF TESTIMONY')).toBe(true);
    expect(saved.record?.text).not.toContain('Amends the code');
    expect(saved.text.startsWith('Bill text.')).toBe(true);
  });
});
