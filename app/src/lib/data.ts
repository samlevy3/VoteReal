import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { supabase } from './supabase';
import type { Alignment, Bill, Community, CouncilVoteRow, District, ImpactArea, Member, Subject, Subtopic, UserVote } from './types';

const BILL_COLUMNS =
  'id, jurisdiction_id, file_number, title, official_title, bill_type, status, introduced_on, decided_on, outcome, source_url, documents, sponsors, ' +
  'subjects, official_summary, official_summary_label, official_summary_url, ai_summary, ' +
  'contested, yes_count, no_count, routine, next_vote_on, next_vote_label, family_key, version_rank, impacts, subtopics, ai_hidden, ai_record, ai_tradeoffs';

function unwrap<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

export interface FeedOptions {
  subjects?: string[];
  subtopics?: string[];
  impacts?: string[];
  contestedOnly?: boolean;
  includeRoutine?: boolean;
}

/**
 * Bills the user hasn't voted on yet, ranked by the database: votes coming up, close votes,
 * then everything else; routine items hidden unless asked for.
 */
export async function fetchFeed(jurisdictionId: string, o: FeedOptions = {}): Promise<Bill[]> {
  return supabase
    .rpc('bill_feed', {
      p_jurisdiction: jurisdictionId,
      p_subjects: o.subjects?.length ? o.subjects : null,
      p_subtopics: o.subtopics?.length ? o.subtopics : null,
      p_impacts: o.impacts?.length ? o.impacts : null,
      p_contested_only: !!o.contestedOnly,
      p_include_routine: !!o.includeRoutine,
    })
    .select(BILL_COLUMNS)
    .then(unwrap<Bill[]>);
}

export interface BillDetail {
  bill: Bill;
  councilVotes: CouncilVoteRow[];
  myVote: UserVote | null;
}

export async function fetchBill(id: string): Promise<BillDetail> {
  const [bill, councilVotes, mine] = await Promise.all([
    supabase.from('bills').select(BILL_COLUMNS).eq('id', id).single().then(unwrap<Bill>),
    supabase.from('council_votes').select('vote, members(id, name, title, email, website, active)').eq('bill_id', id)
      .then(unwrap<CouncilVoteRow[]>),
    supabase.from('user_votes').select('bill_id, vote, before_decision, created_at').eq('bill_id', id).maybeSingle()
      .then(unwrap<UserVote | null>),
  ]);
  councilVotes.sort((a, b) => a.members.name.localeCompare(b.members.name));
  return { bill, councilVotes, myVote: mine };
}

/** Other bills carrying the same policy (DC emergency / temporary / permanent versions). */
export async function fetchVersions(bill: Bill): Promise<Bill[]> {
  if (!bill.family_key) return [];
  return supabase
    .from('bills')
    .select(BILL_COLUMNS)
    .eq('jurisdiction_id', bill.jurisdiction_id)
    .eq('family_key', bill.family_key)
    .neq('id', bill.id)
    .order('version_rank')
    .then(unwrap<Bill[]>);
}

export interface HistoryItem extends UserVote {
  bills: Bill;
}

export async function fetchHistory(jurisdictionId: string): Promise<HistoryItem[]> {
  return supabase
    .from('user_votes')
    .select(`bill_id, vote, before_decision, created_at, bills!inner(${BILL_COLUMNS})`)
    .eq('bills.jurisdiction_id', jurisdictionId)
    .order('created_at', { ascending: false })
    .limit(500)
    .then(unwrap<HistoryItem[]>);
}

/** One member's vote on each of these bills, by bill id. */
export async function fetchMemberVotes(memberId: string, billIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < billIds.length; i += 100) {
    const rows = await supabase
      .from('council_votes')
      .select('bill_id, vote')
      .eq('member_id', memberId)
      .in('bill_id', billIds.slice(i, i + 100))
      .then(unwrap<{ bill_id: string; vote: string }[]>);
    for (const r of rows) out.set(r.bill_id, r.vote);
  }
  return out;
}

let subjectsCache: Promise<Subject[]> | null = null;
/** The fixed subject list (cached for the session). */
export function fetchSubjects(): Promise<Subject[]> {
  if (!subjectsCache) {
    const p = (async () => unwrap<Subject[]>(await supabase.from('subjects').select('id, label, sort_order').order('sort_order')))();
    subjectsCache = p;
    p.catch(() => {
      subjectsCache = null;
    });
  }
  return subjectsCache;
}

/** Small lookup tables, loaded once per session. */
const lookups = new Map<string, Promise<unknown[]>>();
function lookup<T>(table: string, columns: string): Promise<T[]> {
  let p = lookups.get(table);
  if (!p) {
    p = (async () => unwrap<unknown[]>(await supabase.from(table).select(columns).order('sort_order')))();
    lookups.set(table, p);
    p.catch(() => lookups.delete(table));
  }
  return p as Promise<T[]>;
}
export const fetchImpacts = () => lookup<ImpactArea>('impact_areas', 'id, label, sort_order');
export const fetchSubtopics = () => lookup<Subtopic>('subtopics', 'id, subject_id, label, sort_order');

export async function fetchAlignment(jurisdictionId: string): Promise<Alignment[]> {
  const rows = await supabase.rpc('my_alignment', { p_jurisdiction: jurisdictionId }).then(unwrap<Alignment[]>);
  return rows.map((r) => ({
    ...r,
    agreed: Number(r.agreed),
    compared: Number(r.compared),
    contested_agreed: Number(r.contested_agreed),
    contested_compared: Number(r.contested_compared),
  }));
}

/**
 * Update an existing vote (allowed only while the bill is undecided) or record a new one.
 * Not an upsert: users may only update the `vote` column, and an upsert rewrites every column.
 */
const districtCache = new Map<string, Promise<District[]>>();
export function fetchDistricts(jurisdictionId: string): Promise<District[]> {
  if (!districtCache.has(jurisdictionId)) {
    const p = (async () =>
      unwrap<District[]>(await supabase.from('districts').select('id, name, geometry, rep_name').eq('jurisdiction_id', jurisdictionId).order('id')))();
    districtCache.set(jurisdictionId, p);
    p.catch(() => districtCache.delete(jurisdictionId));
  }
  return districtCache.get(jurisdictionId)!;
}

/** Current members with their seats and contact details. */
export async function fetchMembers(jurisdictionId: string): Promise<Member[]> {
  return supabase
    .from('members')
    .select('id, name, title, email, website, phone, active, district_id, seat')
    .eq('jurisdiction_id', jurisdictionId)
    .eq('active', true)
    .order('name')
    .then(unwrap<Member[]>);
}

/** The signed-in user's representatives: their district member plus at-large members. */
export function myReps(members: Member[], districtId: string | null | undefined): Member[] {
  const mine = districtId ? members.filter((m) => m.district_id === districtId) : [];
  const atLarge = members.filter((m) => m.seat === 'at_large' || !m.seat);
  return [...mine, ...atLarge];
}

/** Aggregate Open Seat votes (only returned for bills with at least 25 voters). */
export async function fetchCommunity(billIds: string[]): Promise<Map<string, Community>> {
  if (!billIds.length) return new Map();
  const rows = await supabase
    .rpc('vote_tallies', { p_bill_ids: billIds.slice(0, 200) })
    .then(unwrap<{ bill_id: string; total: number; yes: number | null; no: number | null }[]>);
  const num = (n: number | null) => (n === null ? null : Number(n));
  return new Map(rows.map((r) => [r.bill_id, { total: Number(r.total), yes: num(r.yes), no: num(r.no) }]));
}

export type ReportReason = 'inaccurate' | 'missing' | 'tags' | 'unclear' | 'other';

/** Flag a problem with a bill's AI summary. Reporting the same summary twice counts as done. */
export async function reportSummary(billId: string, reason: ReportReason, note: string): Promise<void> {
  const { error } = await supabase.from('summary_reports').insert({ bill_id: billId, reason, note: note.trim() || null });
  if (error && error.code !== '23505') throw new Error(error.message);
}

export interface MemberDetail {
  member: Member;
  bySubject: { subject: string; agreed: number; compared: number; contested_agreed: number; contested_compared: number }[];
  shared: { bill: Pick<Bill, 'id' | 'title' | 'file_number' | 'decided_on' | 'outcome' | 'contested'>; memberVote: string; myVote: boolean }[];
}

export async function fetchMemberDetail(memberId: string): Promise<MemberDetail> {
  const [member, bySubject, mine] = await Promise.all([
    supabase.from('members').select('id, name, title, email, website, phone, active, district_id, seat').eq('id', memberId).single().then(unwrap<Member>),
    supabase.rpc('my_alignment_by_subject', { p_member: memberId }).then(unwrap<MemberDetail['bySubject']>),
    supabase.from('user_votes').select('bill_id, vote').then(unwrap<{ bill_id: string; vote: boolean }[]>),
  ]);
  const myVotes = new Map(mine.map((v) => [v.bill_id, v.vote]));
  const ids = [...myVotes.keys()];
  const rows = ids.length
    ? await supabase
        .from('council_votes')
        .select('vote, bills!inner(id, title, file_number, decided_on, outcome, contested)')
        .eq('member_id', memberId)
        .in('bill_id', ids.slice(0, 500))
        .then(unwrap<{ vote: string; bills: MemberDetail['shared'][number]['bill'] }[]>)
    : [];
  const shared = rows
    .map((r) => ({ bill: r.bills, memberVote: r.vote, myVote: myVotes.get(r.bills.id)! }))
    .sort((a, b) => (b.bill.decided_on ?? '').localeCompare(a.bill.decided_on ?? ''));
  return {
    member,
    bySubject: bySubject.map((r) => ({ ...r, agreed: +r.agreed, compared: +r.compared, contested_agreed: +r.contested_agreed, contested_compared: +r.contested_compared })),
    shared,
  };
}

/** For the welcome screen: a recent bill the council split on, the closest vote first. Never says how it came out. */
export async function fetchSampleBill(): Promise<Bill | null> {
  const rows = await supabase
    .from('bills')
    .select(BILL_COLUMNS)
    .eq('contested', true)
    .eq('routine', false)
    .eq('ai_hidden', false)
    .not('outcome', 'is', null)
    .not('ai_summary', 'is', null)
    .order('decided_on', { ascending: false })
    .limit(12)
    .then(unwrap<Bill[]>);
  return [...rows].sort((a, b) => Math.abs(a.yes_count - a.no_count) - Math.abs(b.yes_count - b.no_count))[0] ?? null;
}

export async function castVote(billId: string, vote: boolean) {
  const updated = await supabase.from('user_votes').update({ vote }).eq('bill_id', billId).select('bill_id');
  if (updated.error) throw new Error(updated.error.message);
  if (updated.data.length) return;
  const { error } = await supabase.from('user_votes').insert({ bill_id: billId, vote });
  if (error) {
    throw new Error(error.code === '23505' ? 'This bill has been decided, so your vote is locked.' : error.message);
  }
}

export async function withdrawVote(billId: string) {
  const { error } = await supabase.from('user_votes').delete().eq('bill_id', billId);
  if (error) throw new Error(error.message);
}

/** Load data; reload when `key` changes or the screen regains focus. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const run = useCallback(
    async (isRefresh = false) => {
      const mine = ++seq.current;
      if (isRefresh) setRefreshing(true);
      try {
        const result = await loadRef.current();
        if (mine === seq.current) {
          setData(result);
          setError(null);
        }
      } catch (e) {
        if (mine === seq.current) setError((e as Error).message);
      } finally {
        if (mine === seq.current) setRefreshing(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  useFocusEffect(
    useCallback(() => {
      run();
    }, [run]),
  );

  return { data, error, refreshing, reload: () => run(true), setData };
}
