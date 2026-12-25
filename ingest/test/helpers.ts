import type { Fetch } from '../src/http.ts';
import type { DistrictRow, MemberLite, SeatUpdate } from '../src/districts.ts';
import { scheduledKey, type BillExtras, type JurisdictionMeta, type PendingNotice, type ScheduledNotice, type Store, type StoredBill } from '../src/store.ts';
import type { AgendaEntry } from '../src/types.ts';
import type { CouncilVote, NormalizedBill, NormalizedMember } from '../src/types.ts';

/** fetch stub: routes are [predicate-substring, body]; first substring match wins. */
export function fakeFetch(routes: [string | RegExp, unknown][], calls: string[] = []): Fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = decodeURIComponent(String(input).replace(/\+/g, ' '));
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    const hit = routes.find(([k]) => (typeof k === 'string' ? url.includes(k) : k.test(url)));
    if (!hit) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(hit[1]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as Fetch;
}

interface MemBill extends NormalizedBill {
  id: string;
  extras?: BillExtras;
  hash: string;
  notifiedNew: boolean;
  notifiedDecided: boolean;
}

export class MemoryStore implements Store {
  runs: { j: string; ok: boolean; error?: string }[] = [];
  members = new Map<string, { id: string; name: string; active: boolean; title?: string | null; seat?: string | null; district_id?: string | null; email?: string | null }>(); // key j:ext
  jurisdictions = new Map<string, JurisdictionMeta>();
  districts = new Map<string, DistrictRow[]>();
  agenda = new Map<string, { date: string; label: string; source: 'agenda' }>(); // bill id
  scheduledSent = new Map<string, string>();
  bills = new Map<string, MemBill>(); // key j:ext
  votes = new Map<string, { memberId: string; vote: CouncilVote }[]>();
  userVotes: { userId: string; billId: string; beforeDecision: boolean }[] = [];
  tokens: { token: string; userId: string; jurisdiction: string }[] = [];
  deleted: string[] = [];
  private seq = 0;
  lastRun: Date | null = null;

  async lastSuccessfulRun() { return this.lastRun; }
  async recordRun(j: string, _s: Date, r: { ok: boolean; error?: string }) { this.runs.push({ j, ok: r.ok, error: r.error }); }
  async storedBills(j: string) {
    const out = new Map<string, StoredBill>();
    for (const [k, b] of this.bills) if (k.startsWith(`${j}:`)) out.set(b.externalId, { id: b.id, hash: b.hash, outcome: b.outcome });
    return out;
  }
  async syncRoster(j: string, ms: NormalizedMember[]) {
    for (const [k, m] of this.members) if (k.startsWith(`${j}:`)) m.active = false;
    for (const m of ms) {
      const k = `${j}:${m.externalId}`;
      this.members.set(k, { id: this.members.get(k)?.id ?? `m${++this.seq}`, name: m.name, title: m.title, active: true });
    }
  }
  async ensureMembers(j: string, ms: { externalId: string; name: string }[], markActive: boolean) {
    const out = new Map<string, string>();
    for (const m of ms) {
      const k = `${j}:${m.externalId}`;
      let row = this.members.get(k);
      if (!row) this.members.set(k, (row = { id: `m${++this.seq}`, name: m.name, active: markActive }));
      if (markActive) row.active = true;
      out.set(m.externalId, row.id);
    }
    return out;
  }
  async latestRollCallDate(j: string) {
    const dates = [...this.bills.entries()]
      .filter(([k, b]) => k.startsWith(`${j}:`) && b.decidedOn && (this.votes.get(b.id)?.length ?? 0) > 0)
      .map(([, b]) => b.decidedOn!);
    return dates.sort().at(-1) ?? null;
  }
  async setActiveMembers(j: string, ids: string[]) {
    for (const [k, m] of this.members) if (k.startsWith(`${j}:`)) m.active = ids.includes(k.slice(j.length + 1));
  }
  texts = new Map<string, { text: string; source: string | null; record: { text: string; source: string } | null }>();
  async saveBillText(billId: string, text: string, source: string | null, record?: { text: string; source: string } | null) { this.texts.set(billId, { text, source, record: record ?? null }); }
  async upsertBill(j: string, b: NormalizedBill, hash: string, extras?: BillExtras) {
    const k = `${j}:${b.externalId}`;
    const prev = this.bills.get(k);
    const id = prev?.id ?? `b${++this.seq}`;
    this.bills.set(k, { ...b, id, hash, extras, notifiedNew: prev?.notifiedNew ?? false, notifiedDecided: prev?.notifiedDecided ?? false });
    return id;
  }
  async replaceVotes(billId: string, v: { memberId: string; vote: CouncilVote }[]) { this.votes.set(billId, v); }
  async pendingNotices(j: string, kind: 'new' | 'decided'): Promise<PendingNotice[]> {
    return [...this.bills.entries()]
      .filter(([k, b]) => k.startsWith(`${j}:`) && (kind === 'new' ? !b.notifiedNew : !b.notifiedDecided && b.outcome))
      .map(([, b]) => ({ billId: b.id, title: b.title, introducedOn: b.introducedOn, decidedOn: b.decidedOn, outcome: b.outcome }));
  }
  async markNotified(ids: string[], kind: 'new' | 'decided') {
    for (const b of this.bills.values()) if (ids.includes(b.id)) kind === 'new' ? (b.notifiedNew = true) : (b.notifiedDecided = true);
  }
  async tokensForNewBills(j: string) { return this.tokens.filter((t) => t.jurisdiction === j); }
  async tokensForVoters(ids: string[], _kind: 'decided' | 'upcoming') {
    return this.userVotes
      .filter((v) => ids.includes(v.billId) && v.beforeDecision)
      .flatMap((v) => this.tokens.filter((t) => t.userId === v.userId).map((t) => ({ token: t.token, userId: t.userId, billId: v.billId })));
  }
  async deleteTokens(t: string[]) { this.deleted.push(...t); }
  async syncJurisdiction(m: JurisdictionMeta) { this.jurisdictions.set(m.id, m); }
  async syncDistricts(j: string, rows: DistrictRow[]) { this.districts.set(j, rows); }
  async activeMembers(j: string): Promise<MemberLite[]> {
    return [...this.members.entries()].filter(([k, m]) => k.startsWith(`${j}:`) && m.active)
      .map(([, m]) => ({ id: m.id, name: m.name, email: m.email ?? null, phone: null, website: null }));
  }
  async updateSeats(_j: string, updates: SeatUpdate[]) {
    for (const u of updates) for (const m of this.members.values()) if (m.id === u.id) Object.assign(m, { seat: u.seat, district_id: u.district_id, email: u.email });
  }
  private nextVote(b: MemBill) {
    const a = this.agenda.get(b.id);
    if (b.outcome) return { next_vote_on: null, next_vote_label: null };
    if (a) return { next_vote_on: a.date, next_vote_label: a.label };
    return { next_vote_on: b.nextVote?.date ?? null, next_vote_label: b.nextVote?.label ?? null };
  }
  async applyAgenda(j: string, entries: AgendaEntry[]) {
    for (const [id] of this.agenda) if (![...this.bills.values()].some((b) => b.id === id && entries.some((e) => e.externalId === b.externalId))) this.agenda.delete(id);
    let n = 0;
    for (const e of entries) {
      const b = this.bills.get(`${j}:${e.externalId}`);
      if (b && !b.outcome) (this.agenda.set(b.id, { date: e.date, label: e.label, source: 'agenda' }), n++);
    }
    return n;
  }
  async pendingScheduled(j: string): Promise<ScheduledNotice[]> {
    return [...this.bills.entries()].filter(([k]) => k.startsWith(`${j}:`)).map(([, b]) => ({ b, nv: this.nextVote(b) }))
      .filter(({ nv }) => nv.next_vote_label)
      .map(({ b, nv }) => ({ billId: b.id, title: b.title, label: nv.next_vote_label!, key: scheduledKey(nv) }))
      .filter((n) => this.scheduledSent.get(n.billId) !== n.key);
  }
  async markScheduled(billId: string, key: string) { this.scheduledSent.set(billId, key); }
}
