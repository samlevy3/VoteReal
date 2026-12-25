import { describe, expect, it } from 'vitest';
import { checkedStance, namedIn, recordExcerpt } from '../src/record.ts';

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

  it('skips a real DC-style contents page with dotted leaders and page numbers', () => {
    const dc = [
      'TABLE OF CONTENTS',
      'I. BACKGROUND AND NEED .......................................................... 2',
      'II. LEGISLATIVE CHRONOLOGY ...................................................... 5',
      'III. POSITION OF THE EXECUTIVE ..................................................................................... 6',
      'IV. ADVISORY NEIGHBORHOOD COMMISSION COMMENTS ..................................... 6',
      'V. SUMMARY OF PUBLIC TESTIMONY ........................................................................... 7',
      'VI. IMPACT ON EXISTING LAW ...................................................... 8',
      'I. BACKGROUND AND NEED ' + 'Context about the bill. '.repeat(40),
      'III. POSITION OF THE EXECUTIVE The Office of the Attorney General testified in support of the bill as introduced.',
      'IV. ADVISORY NEIGHBORHOOD COMMISSION COMMENTS The Committee received no comments.',
      'V. SUMMARY OF PUBLIC TESTIMONY The Committee held a public hearing. Ms. Ana Ruiz, Legal Aid DC, testified in support, citing delays in court. ' +
        'Mr. Tom Hale, DC Chamber of Commerce, testified in opposition, citing compliance costs. '.repeat(3),
      'VI. IMPACT ON EXISTING LAW Amends Title 16.',
    ].join('\n');
    const x = recordExcerpt(dc);
    expect(x.startsWith('POSITION OF THE EXECUTIVE The Office of the Attorney General')).toBe(true);
    expect(x).toContain('DC Chamber of Commerce, testified in opposition');
    expect(x).not.toContain('......');
    expect(x).not.toContain('Amends Title 16');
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

  it('only calls someone opposed when the report says so', () => {
    const r = [
      'Monica Hop, Policy Director, ACLU-DC, expressed concerns about Bill 26-\n208, noting long-term consequences. J.P. Szym, Commissioner, ANC 3D07, testified in opposition to Bill 26-208.',
      'Tom Glass, Director, D.C. Insurance Federation, testified in opposition to Bill 25-810, citing cost.',
      'See National Conference on Retirement, Understanding DROPs (describing a benefit provision) at 4.',
    ].join(' ');
    expect(checkedStance('oppose', 'Monica Hop', r, 'B26-0208')).toBe('mixed');
    expect(checkedStance('oppose', 'J.P. Szym', r, 'B26-0208')).toBe('oppose');
    expect(checkedStance('oppose', 'Tom Glass', r, 'B26-0057')).toBeNull(); // last session's bill
    expect(checkedStance('support', 'National Conference on Retirement', r, 'B26-0100')).toBeNull(); // a footnote
  });
});
