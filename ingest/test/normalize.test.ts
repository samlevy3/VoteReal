import { describe, expect, it } from 'vitest';
import { isCeremonial, nameSlug, normalizeVote, shortTitle, toDate } from '../src/normalize.ts';

describe('normalize', () => {
  it('maps vote labels from Seattle, SF and DC', () => {
    expect(['In Favor', 'Aye', 'Yes', 'yea'].map(normalizeVote)).toEqual(['yes', 'yes', 'yes', 'yes']);
    expect(['Opposed', 'No', 'Nay'].map(normalizeVote)).toEqual(['no', 'no', 'no']);
    expect(['Absent', 'Excused', 'Abstain', 'Recused', 'Present', null].map(normalizeVote)).toEqual([
      'absent', 'excused', 'abstain', 'abstain', 'other', 'other',
    ]);
    expect(normalizeVote('Nothing')).toBe('other');
  });

  it('parses dates', () => {
    expect(toDate('2026-03-04T00:00:00')).toBe('2026-03-04');
    expect(toDate('Mar 4, 2026')).toBe('2026-03-04');
    expect(toDate('')).toBeNull();
  });

  it('slugs member names', () => {
    expect(nameSlug('Councilmember Brianne K. Nadeau')).toBe('brianne-k-nadeau');
    expect(nameSlug('Chairman Phil Mendelson')).toBe('phil-mendelson');
  });

  it('sentence-cases all-caps titles and trims long ones', () => {
    expect(shortTitle(null, 'AN ORDINANCE RELATING TO PARKS')).toBe('An ordinance relating to parks');
    expect(shortTitle('Pets in Housing Amendment Act of 2024', 'x')).toBe('Pets in Housing Amendment Act of 2024');
    const long = shortTitle(null, `An ordinance ${'amending things, '.repeat(20)}`);
    expect(long.length).toBeLessThanOrEqual(161);
    expect(long.endsWith('…')).toBe(true);
  });

  it('flags ceremonial items', () => {
    expect(isCeremonial('Resolution commending the Mariners')).toBe(true);
    expect(isCeremonial('Declaring December 3, 2026 as Seattle Sounders Day')).toBe(true);
    expect(isCeremonial('Ordinance amending the Planning Code to allow housing')).toBe(false);
  });
});

describe('New York vote labels', () => {
  it('maps them to ours', () => {
    expect(['Affirmative', 'Negative', 'Medical', 'Absent', 'Abstain'].map(normalizeVote)).toEqual(['yes', 'no', 'excused', 'absent', 'abstain']);
  });
});
