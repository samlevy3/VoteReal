import { describe, expect, it } from 'vitest';

import { billPreview, homePreview, metaTags, withPreview, type PreviewBill } from '../src/preview.ts';

const SITE = 'https://votereal.heysamlevy.com';
const bill = (over: Partial<PreviewBill> = {}): PreviewBill => ({
  id: 'b1',
  file_number: 'B26-0057',
  title: 'Motor Vehicle Insurance Modernization Act of 2025',
  outcome: null,
  next_vote_on: '2027-01-06',
  ai_summary: { one_liner: 'Raises mandatory minimum auto insurance limits.' },
  ai_hidden: false,
  official_summary: 'As introduced, Bill 26-57 would increase minimums.',
  jurisdictions: { body_name: 'DC Council' },
  ...over,
});

describe('bill previews', () => {
  it('uses the AI one-liner and invites a vote before the council', () => {
    const p = billPreview(bill(), SITE);
    expect(p.title).toBe('Motor Vehicle Insurance Modernization Act of 2025 (B26-0057)');
    expect(p.description).toBe('Raises mandatory minimum auto insurance limits. Vote before the DC Council does (Jan 6).');
    expect(p.url).toBe(`${SITE}/bill/b1`);
  });

  it('never reveals the outcome of a decided bill', () => {
    for (const outcome of ['passed', 'failed']) {
      const p = billPreview(bill({ outcome, next_vote_on: null }), SITE);
      expect(p.description).toBe('Raises mandatory minimum auto insurance limits. Vote on it, then see how the DC Council voted.');
      expect(`${p.title} ${p.description}`).not.toMatch(/passed|failed|rejected|approved/i);
    }
  });

  it('falls back to the official summary when the AI one is hidden or missing, then to the title', () => {
    expect(billPreview(bill({ ai_hidden: true }), SITE).description).toMatch(/^As introduced, Bill 26-57/);
    expect(billPreview(bill({ ai_summary: null, official_summary: null }), SITE).description).toMatch(/^Motor Vehicle Insurance/);
  });

  it('trims long text at a word boundary', () => {
    const p = billPreview(bill({ ai_summary: { one_liner: 'word '.repeat(80) } }), SITE);
    expect(p.description.split(' Vote before')[0]!.length).toBeLessThanOrEqual(200);
    expect(p.description).toContain('word… Vote before');
  });
});

describe('tags', () => {
  it('escapes text and points the image at the site', () => {
    const tags = metaTags({ title: 'A "quote" & <tag>', description: 'd', url: `${SITE}/bill/b1` }, SITE);
    expect(tags).toContain('content="A &quot;quote&quot; &amp; &lt;tag&gt;"');
    expect(tags).toContain(`<meta property="og:image" content="${SITE}/og.png">`);
    expect(tags).toContain(`<link rel="canonical" href="${SITE}/bill/b1">`);
  });

  it('replaces the shell title and adds tags to the head', () => {
    const html = withPreview('<html><head><title>Open Seat</title></head><body></body></html>', homePreview(SITE), SITE);
    expect(html).toContain('<title>Open Seat: vote on your city council’s bills</title>');
    expect(html.indexOf('og:title')).toBeLessThan(html.indexOf('</head>'));
    expect(html.match(/<title>/g)).toHaveLength(1);
  });
});
