import { describe, expect, it } from 'vitest';
import { formatStats } from '../src/stats.ts';

describe('run summary', () => {
  it('tabulates activity and open reports', () => {
    const md = formatStats(
      [{ week: '2026-12-21', active_voters: 12, new_voters: 5, returning_voters: 7, votes: 140 }],
      [{ jurisdiction_id: 'dc', file_number: 'B26-0001', title: 'A | B', reason: 'inaccurate', note: 'wrong\ndate', ai_hidden: true, about_current_summary: true }],
    );
    expect(md).toContain('| 2026-12-21 | 12 | 5 | 7 | 140 |');
    expect(md).toContain('| dc | B26-0001 A   B | inaccurate | wrong date | yes |');
  });

  it('says so when there is nothing yet', () => {
    const md = formatStats([], []);
    expect(md).toContain('No votes in the last 8 weeks.');
    expect(md).toContain('None.');
  });
});
