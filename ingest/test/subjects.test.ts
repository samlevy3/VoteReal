import { describe, expect, it } from 'vitest';
import { isSubject, SUBJECT_IDS, tagByRules } from '../src/subjects.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('subjects', () => {
  it('matches the ids seeded in the database migration', () => {
    const sql = readFileSync(join(import.meta.dirname, '../../supabase/migrations/20261221194402_subjects_and_summaries.sql'), 'utf8');
    const seeded = [...sql.matchAll(/\('([a-z_]+)',\s*'[^']+',\s*\d+\)/g)].map((m) => m[1]);
    expect(seeded).toEqual(SUBJECT_IDS);
  });

  it('tags from committees, ignoring uninformative ones', () => {
    expect(tagByRules({ committees: ['Committee of the Whole', 'Housing'], title: 'Some Act of 2026', officialTitle: 'Some Act of 2026' })).toEqual(['housing']);
    expect(tagByRules({ committees: ['Transportation and the Environment'], title: 'Neighborhood Management Authority Act', officialTitle: '' })).toEqual(
      expect.arrayContaining(['transportation', 'environment']),
    );
  });

  it('tags from keywords in titles and official summaries', () => {
    expect(
      tagByRules({
        committees: ['Retained by the Council'],
        title: 'Tenant Opportunity to Purchase Amendment Act of 2026',
        officialTitle: '',
        officialSummary: 'Would change how tenants are offered the chance to buy their rental housing before a sale.',
      })[0],
    ).toBe('housing');
    expect(tagByRules({ committees: [], title: 'An ordinance relating to sidewalk repair and bike lanes', officialTitle: '' })).toContain('transportation');
  });

  it('returns at most three valid subjects, and none for empty input', () => {
    const many = tagByRules({
      committees: ['Health', 'Housing', 'Transportation', 'Labor and Workforce'],
      title: 'housing transit health worker school police budget',
      officialTitle: '',
    });
    expect(many.length).toBeLessThanOrEqual(3);
    expect(many.every(isSubject)).toBe(true);
    expect(tagByRules({ committees: [], title: 'Miscellaneous Act', officialTitle: '' })).toEqual([]);
  });
});
