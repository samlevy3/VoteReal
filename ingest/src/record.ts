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
