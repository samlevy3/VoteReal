import { describe, expect, it } from 'vitest';
import { clean, excerpt, extractDocument } from '../src/documents.ts';

describe('documents', () => {
  it('cleans page numbers and line-number gutters', () => {
    expect(clean('1  AN ACT\n2  To amend\n\nPage 3 of 9\n12\nSec. 2.  Definitions')).toBe('AN ACT\nTo amend\nSec. 2. Definitions');
  });

  it('makes short excerpts ending on a sentence', () => {
    const t = `${'This is a sentence. '.repeat(100)}`;
    const e = excerpt(t, 300);
    expect(e.length).toBeLessThanOrEqual(301);
    expect(e.endsWith('.…') || e.endsWith('…')).toBe(true);
  });

  it('extracts text from a real PDF and skips oversized files', async () => {
    const pdf = minimalPdf('Tenant notice before rent increase');
    const f = (async () => new Response(pdf as unknown as BodyInit, { headers: { 'content-type': 'application/pdf' } })) as typeof fetch;
    expect((await extractDocument('https://x/a.pdf', { fetch: f }))?.text).toContain('Tenant notice before rent increase');
    const big = (async () => new Response('x', { headers: { 'content-type': 'application/pdf', 'content-length': String(50e6) } })) as typeof fetch;
    expect(await extractDocument('https://x/b.pdf', { fetch: big })).toBeNull();
  });
});

/** Builds a tiny valid one-page PDF with a line of text. */
function minimalPdf(text: string): Uint8Array {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

describe('document requests', () => {
  it('use the Granicus name only on Granicus servers', async () => {
    const sent: string[] = [];
    const f = (async (_u: unknown, i?: RequestInit) => {
      sent.push(new Headers(i?.headers).get('user-agent') ?? '');
      return new Response('hello', { headers: { 'content-type': 'text/plain' } });
    }) as typeof fetch;
    for (const u of ['https://legistar2.granicus.com/a.txt', 'https://nyc.legistar1.com/a.txt', 'https://lims.dccouncil.gov/a.txt', 'https://notgranicus.com/a.txt']) await extractDocument(u, { fetch: f });
    expect(sent.map((s) => s === 'GovMeetingsLegistarAPI')).toEqual([true, true, false, false]);
  });
});
