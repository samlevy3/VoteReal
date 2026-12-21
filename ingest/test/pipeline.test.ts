import { describe, expect, it, vi } from 'vitest';
import { runJurisdiction } from '../src/pipeline.ts';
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
    const s1 = await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: false, log: quiet });
    expect(s1).toMatchObject({ listed: 2, changed: 2, upserted: 2, failed: 0 });
    expect(store.votes.get(store.bills.get('seattle:1')!.id)).toHaveLength(2);
    expect(store.runs.at(-1)).toMatchObject({ ok: true });

    const s2 = await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: false, log: quiet });
    expect(s2).toMatchObject({ changed: 0, upserted: 0 });
    expect(a.detail).toHaveBeenCalledTimes(2);
  });

  it('does not add bills that died before first sight, but flags known ones', async () => {
    const store = new MemoryStore();
    await runJurisdiction({ jurisdiction: 'sf', cityName: 'SF', adapter: adapter({ '5': bill('5') }, { '5': 'a' }), store, now: NOW, notify: false, log: quiet });
    const a = adapter({ '5': bill('5', { dead: true }), '6': bill('6', { dead: true }) }, { '5': 'b', '6': 'x' });
    await runJurisdiction({ jurisdiction: 'sf', cityName: 'SF', adapter: a, store, now: NOW, notify: false, log: quiet });
    expect(store.bills.get('sf:5')?.dead).toBe(true);
    expect(store.bills.has('sf:6')).toBe(false);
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
    await runJurisdiction({ jurisdiction: 'dc', cityName: 'DC', adapter: a, store, now: NOW, notify: false, log: quiet });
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
    await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: true, push, log: quiet });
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
    await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: true, push, log: quiet });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toEqual([
      { to: 'ExponentPushToken[a]', title: 'Council vote: passed', body: 'Bill 1 — see how you compare.', data: { billId: store.bills.get('seattle:1')!.id } },
    ]);

    // Nothing pending afterwards.
    push.mockClear();
    await runJurisdiction({ jurisdiction: 'seattle', cityName: 'Seattle', adapter: a, store, now: NOW, notify: true, push, log: quiet });
    expect(push).not.toHaveBeenCalled();
  });

  it('marks the run failed when many bills fail', async () => {
    const store = new MemoryStore();
    const hashes = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i), 'h']));
    const a: SourceAdapter = { members: async () => null, listBills: async () => Object.keys(hashes).map((externalId) => ({ externalId, hash: 'h' })), bill: async () => { throw new Error('boom'); } };
    await expect(runJurisdiction({ jurisdiction: 'sf', cityName: 'SF', adapter: a, store, now: NOW, notify: false, log: quiet })).rejects.toThrow('10 of 10');
    expect(store.runs.at(-1)).toMatchObject({ ok: false });
  });
});
