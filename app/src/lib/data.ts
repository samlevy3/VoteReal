import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { supabase } from './supabase';
import type { Alignment, Bill, CouncilVoteRow, Subject, UserVote } from './types';

const BILL_COLUMNS =
  'id, jurisdiction_id, file_number, title, official_title, bill_type, status, introduced_on, decided_on, outcome, source_url, documents, sponsors, ' +
  'subjects, official_summary, official_summary_label, official_summary_url, ai_summary';

/** How far back decided bills stay in the voting feed. */
const DECIDED_WINDOW_DAYS = 120;

function unwrap<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

/**
 * Bills the user hasn't voted on yet: upcoming first (newest introduced), then recently decided.
 */
export async function fetchFeed(jurisdictionId: string, subject: string | null = null): Promise<Bill[]> {
  const since = new Date(Date.now() - DECIDED_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const base = () => {
    const q = supabase.from('bills').select(BILL_COLUMNS).eq('jurisdiction_id', jurisdictionId).eq('withdrawn', false);
    return subject ? q.contains('subjects', [subject]) : q;
  };
  const [upcoming, decided, mine] = await Promise.all([
    base().is('outcome', null).order('introduced_on', { ascending: false, nullsFirst: false }).limit(100).then(unwrap<Bill[]>),
    base().not('outcome', 'is', null).gte('decided_on', since).order('decided_on', { ascending: false }).limit(100).then(unwrap<Bill[]>),
    supabase.from('user_votes').select('bill_id').then(unwrap<{ bill_id: string }[]>),
  ]);
  const voted = new Set(mine.map((v) => v.bill_id));
  return [...upcoming, ...decided].filter((b) => !voted.has(b.id));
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

export async function fetchAlignment(jurisdictionId: string): Promise<Alignment[]> {
  const rows = await supabase.rpc('my_alignment', { p_jurisdiction: jurisdictionId }).then(unwrap<Alignment[]>);
  return rows.map((r) => ({ ...r, agreed: Number(r.agreed), compared: Number(r.compared) }));
}

/**
 * Update an existing vote (allowed only while the bill is undecided) or record a new one.
 * Not an upsert: users may only update the `vote` column, and an upsert rewrites every column.
 */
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
