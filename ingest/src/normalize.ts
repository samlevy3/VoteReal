import type { CouncilVote } from './types.ts';

/** Map a source system's vote label to our vocabulary. */
export function normalizeVote(raw: string | null | undefined): CouncilVote {
  const v = (raw ?? '').trim().toLowerCase();
  if (/^(yes|yea|aye|in favor|favor|approve|affirmative)/.test(v)) return 'yes';
  if (/^(no|nay|opposed|oppose|against|negative)\b/.test(v)) return 'no';
  if (v.startsWith('absent')) return 'absent';
  if (/^(excused|medical|parental|maternity|paternity|bereavement|jury duty)/.test(v)) return 'excused';
  if (/^(abstain|recus)/.test(v)) return 'abstain';
  return 'other';
}

/** Stable identifier for a person known only by name (DC LIMS). */
export function nameSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(councilmember|chairman|chairperson|chair|at-large|at large|ward \d+)\b/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** "2026-03-04T00:00:00" | "Mar 4, 2026" -> "2026-03-04" */
export function toDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  if (iso) return iso[1]!;
  const d = new Date(`${raw} UTC`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * Official titles are often one long all-caps sentence ("AN ORDINANCE relating to ...").
 * Produce a readable short title for cards: sentence case, trimmed to a clause.
 */
export function shortTitle(name: string | null | undefined, official: string): string {
  const base = (name && name.trim().length > 3 ? name : official).replace(/\s+/g, ' ').trim();
  const lettersOnly = base.replace(/[^A-Za-z]/g, '');
  const mostlyCaps = lettersOnly.length > 0 && lettersOnly.replace(/[^A-Z]/g, '').length / lettersOnly.length > 0.6;
  let t = mostlyCaps
    ? base.charAt(0) + base.slice(1).toLowerCase()
    : // "AN ORDINANCE relating to ..." -> "An ordinance relating to ..."
      base.replace(/^(?:[A-Z]{2,}\b\s*)+/, (m) => m.charAt(0) + m.slice(1).toLowerCase());
  if (t.length > 160) {
    const cut = t.slice(0, 160);
    t = `${cut.slice(0, Math.max(cut.lastIndexOf(';'), cut.lastIndexOf(','), cut.lastIndexOf(' ')))}…`;
  }
  return t;
}

/** Ceremonial items (commendations, proclamations) aren't useful to vote on. */
export function isCeremonial(title: string): boolean {
  return /\b(commend\w*|honou?ring|recogni[sz]\w*|proclaim\w*|proclamation|congratulat\w*|in memory of|celebrat\w*)|\bdeclaring\b.{0,60}\b(day|week|month)\b/i.test(
    title,
  );
}

export async function sha1(value: unknown): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha1').update(JSON.stringify(value)).digest('hex');
}
