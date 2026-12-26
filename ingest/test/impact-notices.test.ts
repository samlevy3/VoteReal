import { describe, expect, it } from 'vitest';
import { notifyByImpact, type ImpactBill, type ImpactNoticeStore } from '../src/impact-notices.ts';
import type { PushMessage } from '../src/push.ts';

const now = new Date('2026-12-23T12:00:00Z');
const bill = (id: string, impacts: string[], extra: Partial<ImpactBill> = {}): ImpactBill => ({
  billId: id, jurisdiction: 'dc', title: `Bill ${id}`, impacts, subjects: [], tagged: true, outcome: null, introducedOn: '2026-12-22', ...extra,
});

function fakeStore(bills: ImpactBill[]) {
  const marked: string[] = [];
  const store: ImpactNoticeStore = {
    pendingImpactNotices: async () => bills,
    impactFollowers: async (j) => (j === 'dc' ? [{ userId: 'u1', impacts: ['renters'], subjects: [] }, { userId: 'u2', impacts: ['drivers'], subjects: ['housing'] }] : []),
    tokensForUsers: async (ids) => ids.map((u) => ({ token: `tok-${u}`, userId: u })),
    markImpactNotified: async (ids) => void marked.push(...ids),
    deleteTokens: async () => {},
  };
  return { store, marked };
}

describe('impact notifications', () => {
  it('alerts people who follow a topic, and names it', async () => {
    const { store } = fakeStore([bill('h', ['seniors'], { subjects: ['housing'] })]);
    const sent: PushMessage[] = [];
    await notifyByImpact({ store, now, notify: true, log: () => {}, push: async (m) => (sent.push(...m), { sent: m.length, deadTokens: [] }) });
    expect(sent.map((m) => [m.to, m.title])).toEqual([['tok-u2', 'New bill: Housing']]);
  });

  it('says which city, and opens it', async () => {
    const { store } = fakeStore([bill('a', ['renters']), bill('b', ['renters'])]);
    const sent: PushMessage[] = [];
    await notifyByImpact({ store, now, notify: true, log: () => {}, cityName: () => 'Washington, DC', push: async (m) => (sent.push(...m), { sent: m.length, deadTokens: [] }) });
    expect(sent).toEqual([{ to: 'tok-u1', title: '2 new Washington, DC bills you follow', body: 'Vote before the council does.', data: { screen: 'vote', city: 'dc' } }]);
  });

  it('waits for tagging and for daytime without losing the bill', async () => {
    const { store, marked } = fakeStore([bill('a', ['renters'], { tagged: false }), bill('stuck', [], { tagged: false, introducedOn: '2026-12-21' })]);
    const push = async () => ({ sent: 0, deadTokens: [] });
    await notifyByImpact({ store, now, notify: true, log: () => {}, push, quiet: () => true });
    expect(marked).toEqual([]);
    await notifyByImpact({ store, now, notify: true, log: () => {}, push });
    expect(marked).toEqual(['stuck']);
  });

  it('alerts followers of a group about new, undecided bills only', async () => {
    const { store, marked } = fakeStore([
      bill('a', ['renters', 'low_income']),
      bill('old', ['renters'], { introducedOn: '2026-11-01' }),
      bill('done', ['renters'], { outcome: 'passed' }),
    ]);
    const sent: PushMessage[] = [];
    await notifyByImpact({ store, now, notify: true, log: () => {}, push: async (m) => (sent.push(...m), { sent: m.length, deadTokens: [] }) });
    expect(sent).toEqual([{ to: 'tok-u1', title: 'New bill affecting renters', body: 'Bill a', data: { billId: 'a' } }]);
    expect(marked.sort()).toEqual(['a', 'done', 'old']);
  });

  it('marks bills handled without sending when notifications are off', async () => {
    const { store, marked } = fakeStore([bill('a', ['renters'])]);
    let calls = 0;
    await notifyByImpact({ store, now, notify: false, log: () => {}, push: async () => (calls++, { sent: 0, deadTokens: [] }) });
    expect(calls).toBe(0);
    expect(marked).toEqual(['a']);
  });
});
