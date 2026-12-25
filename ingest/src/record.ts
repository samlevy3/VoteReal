// Hearing records: the parts of a committee report that say who supported or opposed a bill, and why.
// DC committee reports have numbered sections such as "POSITION OF THE EXECUTIVE", "COMMENTS OF ADVISORY
// NEIGHBORHOOD COMMISSIONS" and "SUMMARY OF TESTIMONY"; we send those to the AI, not the whole report.

export const MAX_RECORD_CHARS = 40_000;
// Section headings only; phrases like "public hearing" also appear in the background and the timeline.
const START =
  /(position of the (executive|mayor|administration)|executive(’s|'s)? position|(comments|recommendations) (of|from) (the )?advisory neighborhood|advisory neighborhood commission comments|summary of (the )?(public |witness )?testimony|witness list)/i;
const END = /(impact on existing law|fiscal impact|section[- ]by[- ]section|committee action|analysis of (the )?legislation)/i;

/**
 * The record sections of a report, or its beginning if the headings aren't found. A heading counts only if a
 * real section follows it: in a table of contents the next heading comes right after, so those are skipped.
 */
export function recordExcerpt(report: string, max = MAX_RECORD_CHARS): string {
  // Drop table-of-contents entries ("POSITION OF THE EXECUTIVE ........ 6"): dotted leaders and a page number.
  const text = report.replace(/[ \t]+/g, ' ').replace(/[^\n.]{0,160}?(?:\. ?){4,}\s*\d{1,3}\b/g, ' ');
  for (const m of text.matchAll(new RegExp(START.source, 'gi'))) {
    const p = m.index!;
    const from = p + m[0].length;
    const endRel = text.slice(from).search(END);
    const end = endRel >= 0 ? from + endRel : text.length;
    // Count real words, not dots or spaces, so leftover contents fragments don't pass as a section.
    if (text.slice(p, end).replace(/[^A-Za-z]/g, '').length >= 250) return text.slice(p, Math.min(end, p + max)).trim();
  }
  return text.slice(0, max);
}

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Was this person or group actually named in the report? Guards against the AI inventing witnesses.
 * Accepts the name as written, or (for abbreviations and reordered names) all of its main words.
 */
export function namedIn(who: string, report: string): boolean {
  const text = ` ${norm(report)} `;
  const base = norm(who.replace(/\([^)]*\)/g, ' '));
  if (!base) return false;
  if (text.includes(` ${base} `)) return true;
  const words = base.split(' ').filter((w) => w.length >= 3 && !['the', 'and', 'for', 'inc'].includes(w));
  return words.length > 0 && words.every((w) => text.includes(` ${w} `));
}

/** What the report says about someone right after each mention of their name. */
function passages(who: string, report: string): string[] {
  const text = report.replace(/\s+/g, ' ').replace(/(\d{2})- (\d)/g, '$1-$2');
  const out: string[] = [];
  const lower = text.toLowerCase();
  const key = who.replace(/\s+/g, ' ').toLowerCase();
  for (let at = lower.indexOf(key); at >= 0 && key; at = lower.indexOf(key, at + key.length)) {
    const after = text.slice(at + key.length, at + key.length + 450);
    const [first = '', second = ''] = after.split(/(?<=[a-z0-9)”"]{2}\.)\s+(?=[A-Z])/);
    // The next sentence counts only if it's still about them; otherwise it's the next witness.
    out.push(/^(he|she|they|the (witness|organization|association|group)|mr|ms|mrs|dr)\b/i.test(second) ? `${first} ${second}` : first);
  }
  return out;
}

const billNumbers = (s: string) => [...s.matchAll(/\b(?:B|Bill )\s?(\d{2})-0*(\d{1,4})\b/gi)].map((m) => `${m[1]}-${Number(m[2])}`);

/**
 * What the report's own words support, whatever the AI said:
 * - null when the testimony is about another bill (often last session's version), or the name is only a citation;
 * - "mixed" instead of "oppose" when the report says concerns, not opposition.
 */
export function checkedStance(
  stance: 'support' | 'oppose' | 'mixed',
  who: string,
  report: string,
  fileNumber: string,
): 'support' | 'oppose' | 'mixed' | null {
  const found = passages(who, report);
  if (!found.length) return stance === 'oppose' ? 'mixed' : stance; // name written differently: don't claim opposition
  const spoke = found.filter((p) => /testif|testimony|witness|comment|submitted|statement|resolution|support|oppos|concern|stated|urged|recommend|wrote|letter/i.test(p));
  if (!spoke.length) return null;
  const mine = billNumbers(fileNumber)[0];
  if (mine) {
    const about = spoke.map(billNumbers).filter((n) => n.length);
    if (about.length && !about.some((n) => n.includes(mine))) return null;
  }
  if (stance === 'oppose' && !spoke.some((p) => /oppos|against (the|this) (bill|legislation|measure)|object(s|ed)? to|not (move|pass|advance|adopt|support)|reject/i.test(p))) return 'mixed';
  return stance;
}
