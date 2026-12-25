// Hearing records: the parts of a committee report that say who supported or opposed a bill, and why.
// DC committee reports have numbered sections such as "POSITION OF THE EXECUTIVE", "COMMENTS OF ADVISORY
// NEIGHBORHOOD COMMISSIONS" and "SUMMARY OF TESTIMONY"; we send those to the AI, not the whole report.

export const MAX_RECORD_CHARS = 40_000;
const START = /(position of the (executive|mayor)|comments of (the )?advisory neighborhood|summary of (the )?testimony|public hearing|witness(es)? (list|testimony))/i;
const END = /(impact on existing law|fiscal impact|section[- ]by[- ]section|committee action|analysis of (the )?legislation)/i;

/**
 * The record sections of a report, or its beginning if the headings aren't found. A heading counts only if a
 * real section follows it: in a table of contents the next heading comes right after, so those are skipped.
 */
export function recordExcerpt(report: string, max = MAX_RECORD_CHARS): string {
  const text = report.replace(/[ \t]+/g, ' ');
  for (const m of text.matchAll(new RegExp(START.source, 'gi'))) {
    const p = m.index!;
    const from = p + m[0].length;
    const endRel = text.slice(from).search(END);
    const end = endRel >= 0 ? from + endRel : text.length;
    if (end - p >= 300) return text.slice(p, Math.min(end, p + max));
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
