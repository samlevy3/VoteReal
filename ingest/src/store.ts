import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AiSummary, EnrichCandidate, EnrichStore, PendingBatch } from './enrich.ts';
import type { SubjectId } from './subjects.ts';
import type { CouncilVote, NormalizedBill, NormalizedMember } from './types.ts';

/** Extra fields the pipeline computes for a bill (tags, extracted text). */
export interface BillExtras {
  ruleSubjects: SubjectId[];
  officialSummary: { text: string; label: string; url: string } | null;
}

export interface StoredBill {
  id: string;
  hash: string | null;
  outcome: 'passed' | 'failed' | null;
}

export interface PendingNotice {
  billId: string;
  title: string;
  introducedOn: string | null;
  decidedOn: string | null;
  outcome: 'passed' | 'failed' | null;
}

export interface Store {
  lastSuccessfulRun(jurisdiction: string): Promise<Date | null>;
  recordRun(jurisdiction: string, startedAt: Date, result: { ok: boolean; billsUpserted: number; error?: string }): Promise<void>;
  storedBills(jurisdiction: string): Promise<Map<string, StoredBill>>;
  /** Upsert the current roster. Marks every other member of the jurisdiction inactive. */
  syncRoster(jurisdiction: string, members: NormalizedMember[]): Promise<void>;
  /** Make sure members exist (creating them from roll-call names); returns externalId -> id. */
  ensureMembers(jurisdiction: string, members: { externalId: string; name: string }[], markActive: boolean): Promise<Map<string, string>>;
  /** Date of the newest decided bill that has a stored roll call. */
  latestRollCallDate(jurisdiction: string): Promise<string | null>;
  /** Roster-less sources: mark exactly these members active (the latest roll call), others inactive. */
  setActiveMembers(jurisdiction: string, externalIds: string[]): Promise<void>;
  upsertBill(jurisdiction: string, bill: NormalizedBill, hash: string, extras?: BillExtras): Promise<string>;
  saveBillText(billId: string, text: string, source: string): Promise<void>;
  replaceVotes(billId: string, votes: { memberId: string; vote: CouncilVote }[]): Promise<void>;
  pendingNotices(jurisdiction: string, kind: 'new' | 'decided'): Promise<PendingNotice[]>;
  markNotified(billIds: string[], kind: 'new' | 'decided'): Promise<void>;
  /** Push tokens of users following `jurisdiction` who want new-bill alerts. */
  tokensForNewBills(jurisdiction: string): Promise<{ token: string; userId: string }[]>;
  /** Push tokens of users who voted on these bills before they were decided, with decided alerts on. */
  tokensForDecided(billIds: string[]): Promise<{ token: string; userId: string; billId: string }[]>;
  deleteTokens(tokens: string[]): Promise<void>;
}

const CHUNK = 500;
const chunks = <T>(xs: T[], n = CHUNK) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

function check<T>(res: { data: T | null; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

export class SupabaseStore implements Store, EnrichStore {
  private db: SupabaseClient;

  constructor(url: string, secretKey: string) {
    this.db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async lastSuccessfulRun(j: string) {
    const data = check(
      await this.db.from('ingest_runs').select('started_at').eq('jurisdiction_id', j).eq('ok', true)
        .order('started_at', { ascending: false }).limit(1),
      'lastSuccessfulRun',
    );
    return data[0] ? new Date(data[0].started_at) : null;
  }

  async recordRun(j: string, startedAt: Date, r: { ok: boolean; billsUpserted: number; error?: string }) {
    check(
      await this.db.from('ingest_runs').insert({
        jurisdiction_id: j, started_at: startedAt.toISOString(), finished_at: new Date().toISOString(),
        ok: r.ok, bills_upserted: r.billsUpserted, error: r.error ?? null,
      }),
      'recordRun',
    );
  }

  async storedBills(j: string) {
    const out = new Map<string, StoredBill>();
    for (let from = 0; ; from += 1000) {
      const data = check(
        await this.db.from('bills').select('id, external_id, source_hash, outcome').eq('jurisdiction_id', j).range(from, from + 999),
        'storedBills',
      );
      for (const b of data) out.set(b.external_id, { id: b.id, hash: b.source_hash, outcome: b.outcome });
      if (data.length < 1000) break;
    }
    return out;
  }

  async syncRoster(j: string, members: NormalizedMember[]) {
    if (members.length === 0) return; // never wipe the roster because a source hiccuped
    check(
      await this.db.from('members').upsert(
        members.map((m) => ({
          jurisdiction_id: j, external_id: m.externalId, name: m.name, title: m.title ?? null,
          email: m.email ?? null, website: m.website ?? null, active: true, updated_at: new Date().toISOString(),
        })),
        { onConflict: 'jurisdiction_id,external_id' },
      ),
      'syncRoster upsert',
    );
    const keep = members.map((m) => m.externalId);
    check(
      await this.db.from('members').update({ active: false }).eq('jurisdiction_id', j)
        .not('external_id', 'in', `(${keep.map((k) => `"${k}"`).join(',')})`),
      'syncRoster deactivate',
    );
  }

  async ensureMembers(j: string, members: { externalId: string; name: string }[], markActive: boolean) {
    const unique = [...new Map(members.map((m) => [m.externalId, m])).values()];
    const out = new Map<string, string>();
    if (unique.length === 0) return out;
    const existing = check(
      await this.db.from('members').select('id, external_id').eq('jurisdiction_id', j).in('external_id', unique.map((m) => m.externalId)),
      'ensureMembers select',
    );
    for (const m of existing) out.set(m.external_id, m.id);
    const missing = unique.filter((m) => !out.has(m.externalId));
    if (missing.length) {
      const created = check(
        await this.db.from('members').insert(
          missing.map((m) => ({ jurisdiction_id: j, external_id: m.externalId, name: m.name, active: markActive })),
        ).select('id, external_id'),
        'ensureMembers insert',
      );
      for (const m of created) out.set(m.external_id, m.id);
    }
    if (markActive && existing.length) {
      check(await this.db.from('members').update({ active: true }).in('id', existing.map((m) => m.id)), 'ensureMembers activate');
    }
    return out;
  }

  async latestRollCallDate(j: string) {
    const rows = check(
      await this.db.from('bills').select('decided_on, council_votes!inner(bill_id)').eq('jurisdiction_id', j)
        .not('decided_on', 'is', null).order('decided_on', { ascending: false }).limit(1),
      'latestRollCallDate',
    );
    return (rows[0]?.decided_on as string | undefined) ?? null;
  }

  async setActiveMembers(j: string, ids: string[]) {
    if (ids.length === 0) return;
    const list = `(${ids.map((k) => `"${k}"`).join(',')})`;
    check(await this.db.from('members').update({ active: true }).eq('jurisdiction_id', j).in('external_id', ids), 'setActiveMembers on');
    check(await this.db.from('members').update({ active: false }).eq('jurisdiction_id', j).not('external_id', 'in', list), 'setActiveMembers off');
  }

  async upsertBill(j: string, b: NormalizedBill, hash: string, extras?: BillExtras) {
    const data = check(
      await this.db.from('bills').upsert(
        {
          jurisdiction_id: j, external_id: b.externalId, file_number: b.fileNumber, title: b.title,
          official_title: b.officialTitle, bill_type: b.billType, status: b.status,
          introduced_on: b.introducedOn, decided_on: b.outcome ? b.decidedOn ?? b.introducedOn : null,
          outcome: b.outcome, source_url: b.sourceUrl, documents: b.documents, sponsors: b.sponsors,
          withdrawn: !!b.dead && !b.outcome, source_hash: hash, updated_at: new Date().toISOString(),
          committees: b.committees ?? [],
          ...(extras
            ? {
                rule_subjects: extras.ruleSubjects,
                official_summary: extras.officialSummary?.text ?? null,
                official_summary_label: extras.officialSummary?.label ?? null,
                official_summary_url: extras.officialSummary?.url ?? null,
              }
            : {}),
        },
        { onConflict: 'jurisdiction_id,external_id' },
      ).select('id').single(),
      'upsertBill',
    );
    return (data as unknown as { id: string }).id;
  }

  async saveBillText(billId: string, text: string, source: string) {
    check(
      await this.db.from('bill_texts').upsert({ bill_id: billId, text, source, updated_at: new Date().toISOString() }),
      'saveBillText',
    );
  }

  // ---- AI enrichment ----

  async pendingBatches(): Promise<PendingBatch[]> {
    const rows = check(await this.db.from('ai_batches').select('id, bill_ids, input_hashes').eq('status', 'submitted'), 'pendingBatches');
    return rows.map((r) => ({ id: r.id, billIds: r.bill_ids, inputHashes: r.input_hashes }));
  }

  async recordBatch(id: string, billIds: string[], inputHashes: string[], model: string) {
    check(await this.db.from('ai_batches').insert({ id, bill_ids: billIds, input_hashes: inputHashes, model }), 'recordBatch');
  }

  async finishBatch(id: string, status: 'done' | 'failed', error?: string) {
    check(
      await this.db.from('ai_batches').update({ status, error: error ?? null, finished_at: new Date().toISOString() }).eq('id', id),
      'finishBatch',
    );
  }

  async enrichCandidates(): Promise<EnrichCandidate[]> {
    const juris = check(await this.db.from('jurisdictions').select('id, name, body_name'), 'jurisdictions');
    const jmap = new Map(juris.map((j) => [j.id, j]));
    const out: EnrichCandidate[] = [];
    for (let from = 0; ; from += 500) {
      const rows = check(
        await this.db
          .from('bills')
          .select('id, jurisdiction_id, file_number, bill_type, title, official_title, committees, official_summary, ai_input_hash, bill_texts(text)')
          .eq('withdrawn', false)
          .order('id')
          .range(from, from + 499),
        'enrichCandidates',
      );
      for (const r of rows) {
        const j = jmap.get(r.jurisdiction_id);
        const bt = Array.isArray(r.bill_texts) ? r.bill_texts[0] : r.bill_texts;
        out.push({
          id: r.id,
          jurisdictionName: j?.name ?? r.jurisdiction_id,
          bodyName: j?.body_name ?? 'council',
          fileNumber: r.file_number,
          billType: r.bill_type,
          title: r.title,
          officialTitle: r.official_title,
          committees: r.committees ?? [],
          officialSummary: r.official_summary,
          text: bt?.text ?? null,
          aiInputHash: r.ai_input_hash,
        });
      }
      if (rows.length < 500) break;
    }
    return out;
  }

  async saveAi(billId: string, r: { summary: AiSummary | null; subjects: SubjectId[]; model: string; inputHash: string }) {
    check(
      await this.db
        .from('bills')
        .update({
          ai_summary: r.summary,
          ai_subjects: r.subjects,
          ai_model: r.model,
          ai_generated_at: new Date().toISOString(),
          ai_input_hash: r.inputHash,
        })
        .eq('id', billId),
      'saveAi',
    );
  }

  async replaceVotes(billId: string, votes: { memberId: string; vote: CouncilVote }[]) {
    check(await this.db.from('council_votes').delete().eq('bill_id', billId), 'replaceVotes delete');
    if (votes.length) {
      const rows = [...new Map(votes.map((v) => [v.memberId, v])).values()];
      check(
        await this.db.from('council_votes').insert(rows.map((v) => ({ bill_id: billId, member_id: v.memberId, vote: v.vote }))),
        'replaceVotes insert',
      );
    }
  }

  async pendingNotices(j: string, kind: 'new' | 'decided') {
    let q = this.db.from('bills').select('id, title, introduced_on, decided_on, outcome').eq('jurisdiction_id', j);
    q = kind === 'new' ? q.is('notified_new_at', null) : q.is('notified_decided_at', null).not('outcome', 'is', null);
    const data = check(await q.limit(5000), 'pendingNotices');
    return data.map((b) => ({ billId: b.id, title: b.title, introducedOn: b.introduced_on, decidedOn: b.decided_on, outcome: b.outcome }));
  }

  async markNotified(ids: string[], kind: 'new' | 'decided') {
    const col = kind === 'new' ? 'notified_new_at' : 'notified_decided_at';
    for (const part of chunks(ids, 200)) {
      check(await this.db.from('bills').update({ [col]: new Date().toISOString() }).in('id', part), 'markNotified');
    }
  }

  async tokensForNewBills(j: string) {
    const profiles = check(
      await this.db.from('profiles').select('id').eq('jurisdiction_id', j).eq('notify_new', true).limit(100000),
      'tokensForNewBills profiles',
    );
    return this.tokensFor(profiles.map((p) => p.id));
  }

  async tokensForDecided(billIds: string[]) {
    const out: { token: string; userId: string; billId: string }[] = [];
    for (const part of chunks(billIds, 200)) {
      const votes = check(
        await this.db.from('user_votes').select('user_id, bill_id').in('bill_id', part).eq('before_decision', true),
        'tokensForDecided votes',
      );
      const users = [...new Set(votes.map((v) => v.user_id))];
      const optedIn = new Set<string>();
      for (const u of chunks(users, 200)) {
        const p = check(await this.db.from('profiles').select('id').in('id', u).eq('notify_decided', true), 'tokensForDecided profiles');
        p.forEach((x) => optedIn.add(x.id));
      }
      const tokens = await this.tokensFor([...optedIn]);
      for (const v of votes) {
        for (const t of tokens) if (t.userId === v.user_id) out.push({ ...t, billId: v.bill_id });
      }
    }
    return out;
  }

  async deleteTokens(tokens: string[]) {
    if (tokens.length) check(await this.db.from('push_tokens').delete().in('token', tokens), 'deleteTokens');
  }

  private async tokensFor(userIds: string[]) {
    const out: { token: string; userId: string }[] = [];
    for (const part of chunks(userIds, 200)) {
      const rows = check(await this.db.from('push_tokens').select('token, user_id').in('user_id', part), 'tokensFor');
      rows.forEach((r) => out.push({ token: r.token, userId: r.user_id }));
    }
    return out;
  }
}
