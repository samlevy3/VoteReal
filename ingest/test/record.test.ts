import { describe, expect, it } from 'vitest';
import { namedIn, recordExcerpt } from '../src/record.ts';

const report = [
  'COMMITTEE REPORT',
  'TABLE OF CONTENTS I. Background II. Position of the Executive III. Summary of Testimony IV. Impact on Existing Law',
  'I. BACKGROUND AND NEED ' + 'The bill updates insurance minimums. '.repeat(60),
  'II. POSITION OF THE EXECUTIVE The Department of Insurance, Securities and Banking testified in support with amendments.',
  'III. SUMMARY OF TESTIMONY ' + 'Jane Doe, DC Trial Lawyers Association, testified in support. The American Property Casualty Insurance Association opposed the bill, citing premiums. '.repeat(12),
  'IV. IMPACT ON EXISTING LAW The bill amends D.C. Code § 31-2406.',
].join('\n');

describe('hearing record', () => {
  it('excerpts the position and testimony sections, skipping the table of contents', () => {
    const x = recordExcerpt(report);
    expect(x.startsWith('POSITION OF THE EXECUTIVE')).toBe(true);
    expect(x).toContain('American Property Casualty Insurance Association opposed');
    expect(x).not.toContain('amends D.C. Code');
    expect(x).not.toContain('BACKGROUND AND NEED');
  });

  it('falls back to the start of the report when there are no record headings', () => {
    expect(recordExcerpt('Plain memo with no headings.', 10)).toBe('Plain memo');
  });

  it('accepts names written in the report and rejects invented ones', () => {
    expect(namedIn('DC Trial Lawyers Association', report)).toBe(true);
    expect(namedIn('Jane Doe', report)).toBe(true);
    expect(namedIn('American Property Casualty Insurance Association (APCIA)', report)).toBe(true);
    expect(namedIn('Department of Insurance, Securities and Banking', report)).toBe(true);
    expect(namedIn('AAA Mid-Atlantic', report)).toBe(false);
    expect(namedIn('Insurance Association of the District', report)).toBe(false);
    expect(namedIn('', report)).toBe(false);
  });
});
