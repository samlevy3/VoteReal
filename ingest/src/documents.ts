// Downloads an official document (PDF or DOCX) and extracts plain text, with size limits.
import type { Fetch } from './http.ts';

/**
 * The User-Agent Granicus requires on every Legistar Web API request since December 2026
 * (from the NYC Council's API key email). Any other name gets a 403.
 */
export const LEGISTAR_USER_AGENT = 'GovMeetingsLegistarAPI';

const MAX_BYTES = 12 * 1024 * 1024; // skip huge scans and hearing records
const MAX_PAGES = 40;

export interface Extracted {
  text: string;
  pages?: number;
}

/** Attachments the Legistar API links to sit on Granicus's servers, which want the name it gives API users. */
const agentFor = (url: string) =>
  /(^|\.)(granicus|legistar\d*)\.com$/i.test(new URL(url).hostname) ? LEGISTAR_USER_AGENT : 'VoteReal ingest (+https://github.com/samlevy3/VoteReal)';

export async function extractDocument(url: string, opts: { fetch?: Fetch; maxChars?: number } = {}): Promise<Extracted | null> {
  const f = opts.fetch ?? fetch;
  const res = await f(url, { headers: { 'User-Agent': agentFor(url) } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`); // callers log it and carry on without the document
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > MAX_BYTES) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_BYTES) return null;

  const type = (res.headers.get('content-type') ?? '').toLowerCase();
  let text: string;
  let pages: number | undefined;
  if (type.includes('pdf') || /\.pdf(\?|$)/i.test(url) || isPdf(buf)) {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(buf);
    const n = Math.min(pdf.numPages, MAX_PAGES);
    const out = await extractText(pdf, { mergePages: true, pages: Array.from({ length: n }, (_, i) => i + 1) });
    text = out.text;
    pages = pdf.numPages;
  } else if (type.includes('wordprocessingml') || /\.docx(\?|$)/i.test(url)) {
    const mammoth = await import('mammoth');
    text = (await mammoth.extractRawText({ buffer: Buffer.from(buf) })).value;
  } else if (type.startsWith('text/')) {
    text = new TextDecoder().decode(buf);
  } else {
    return null;
  }
  return { text: clean(text).slice(0, opts.maxChars ?? 60_000), pages };
}

const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF

/** Collapse whitespace, drop page-number lines and repeated line-number gutters. */
export function clean(t: string): string {
  return t
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/^\s*\d{1,3}\s+(?=\S)/, '').trim())
    .filter((l) => l && !/^(page )?\d{1,4}( of \d+)?$/i.test(l))
    .join('\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Turn an extracted summary document into a short display excerpt. */
export function excerpt(t: string, max = 1200): string {
  const s = t.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return `${cut.slice(0, end > max * 0.6 ? end + 1 : max)}…`;
}
