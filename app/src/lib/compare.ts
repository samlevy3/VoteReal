import type { HistoryItem } from './data';
import type { Alignment } from './types';

/**
 * How someone compares with the council, from votes where the council split. Nearly every bill that gets a
 * vote passes, most of them unanimously, so counting all votes mostly measures how often a person says yes.
 */
export const MIN_SPLIT = 3;

export interface Score {
  agreed: number;
  total: number;
}

const isSplit = (i: HistoryItem) => !!i.bills.outcome && !!i.bills.contested && i.bills.yes_count !== i.bills.no_count;

/** Whether you were on the side more members took. Null when the council didn't split. */
export function withMajority(i: HistoryItem): boolean | null {
  if (!isSplit(i)) return null;
  return i.vote === (i.bills.yes_count ?? 0) > (i.bills.no_count ?? 0);
}

/** Whether your representative voted like you. Null when they didn't vote yes or no. */
export function withRep(i: HistoryItem, repVotes: Map<string, string>): boolean | null {
  const v = repVotes.get(i.bill_id);
  return v === 'yes' || v === 'no' ? (v === 'yes') === i.vote : null;
}

const score = (results: (boolean | null)[]): Score => {
  const counted = results.filter((r) => r !== null);
  return { agreed: counted.filter(Boolean).length, total: counted.length };
};

export const majorityScore = (items: HistoryItem[]) => score(items.map(withMajority));

export interface TopicScore {
  subject: string;
  majority: Score;
  rep: Score;
}

/** Split votes by topic, most votes first. Topics with too few to mean anything are left out. */
export function byTopic(items: HistoryItem[], repVotes: Map<string, string>): TopicScore[] {
  const groups = new Map<string, HistoryItem[]>();
  for (const i of items.filter(isSplit)) for (const s of new Set(i.bills.subjects ?? [])) groups.set(s, [...(groups.get(s) ?? []), i]);
  return [...groups]
    .map(([subject, list]) => ({ subject, majority: majorityScore(list), rep: score(list.map((i) => withRep(i, repVotes))) }))
    .filter((t) => t.majority.total >= MIN_SPLIT)
    .sort((a, b) => b.majority.total - a.majority.total || a.subject.localeCompare(b.subject));
}

export interface Extreme {
  /** Everyone tied at this end. */
  members: Alignment[];
  score: Score;
}

/** Members who vote most and least like you on split votes. Null until enough are shared, or if all are equal. */
export function extremes(rows: Alignment[]): { closest: Extreme; furthest: Extreme } | null {
  const rate = (m: Alignment) => m.contested_agreed / m.contested_compared;
  const list = rows.filter((m) => m.active && m.contested_compared >= MIN_SPLIT).sort((a, b) => rate(b) - rate(a) || b.contested_compared - a.contested_compared || a.name.localeCompare(b.name));
  const first = list[0];
  const last = list.at(-1);
  if (!first || !last || rate(first) === rate(last)) return null;
  const end = (m: Alignment): Extreme => {
    const members = list.filter((x) => rate(x) === rate(m));
    return { members, score: { agreed: members[0]!.contested_agreed, total: members[0]!.contested_compared } };
  };
  return { closest: end(first), furthest: end(last) };
}

export type QuickFilter = 'all' | 'rep' | 'split' | 'minority';

export function matchesQuick(i: HistoryItem, f: QuickFilter, repVotes: Map<string, string>): boolean {
  if (f === 'rep') return withRep(i, repVotes) === false;
  if (f === 'split') return isSplit(i);
  if (f === 'minority') return withMajority(i) === false;
  return true;
}

/** Every word has to appear somewhere in the bill's number, title or summary. */
export function matchesSearch(i: HistoryItem, query: string): boolean {
  const b = i.bills;
  const text = [b.file_number, b.title, b.official_title, b.ai_hidden ? '' : b.ai_summary?.one_liner].join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}
