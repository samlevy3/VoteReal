// End-of-run report: is anyone using this, and are there AI summary reports to review?
// Printed to the log and, on GitHub Actions, to the run's summary page.
import { appendFileSync } from 'node:fs';

interface StatsStore {
  weeklyActivity(weeks?: number): Promise<{ week: string; active_voters: number; new_voters: number; returning_voters: number; votes: number }[]>;
  openReports(): Promise<{ jurisdiction_id: string; file_number: string; title: string; reason: string; note: string | null; ai_hidden: boolean; about_current_summary: boolean | null }[]>;
}

export function formatStats(
  weeks: Awaited<ReturnType<StatsStore['weeklyActivity']>>,
  reports: Awaited<ReturnType<StatsStore['openReports']>>,
): string {
  const lines = ['## Activity', ''];
  if (!weeks.length) lines.push('No votes in the last 8 weeks.');
  else {
    lines.push('| Week of | Active voters | New | Came back | Votes |', '|---|---|---|---|---|');
    for (const w of weeks) lines.push(`| ${w.week} | ${w.active_voters} | ${w.new_voters} | ${w.returning_voters} | ${w.votes} |`);
  }
  lines.push('', `## AI summary reports to review (${reports.length}${reports.length === 50 ? '+' : ''})`, '');
  if (!reports.length) lines.push('None.');
  else {
    lines.push('| City | Bill | Reason | Note | Summary hidden |', '|---|---|---|---|---|');
    for (const r of reports) {
      const note = (r.note ?? '').replace(/[|\n]/g, ' ').slice(0, 120);
      const stale = r.about_current_summary === false ? ' (summary since regenerated)' : '';
      lines.push(`| ${r.jurisdiction_id} | ${r.file_number} ${r.title.slice(0, 60).replace(/\|/g, ' ')} | ${r.reason}${stale} | ${note} | ${r.ai_hidden ? 'yes' : ''} |`);
    }
    lines.push('', 'Resolve in Supabase: set `resolved_at` on the row in `summary_reports`.');
  }
  return lines.join('\n');
}

export async function reportStats(store: StatsStore, log = console.log) {
  const [weeks, reports] = await Promise.all([store.weeklyActivity(8), store.openReports()]);
  const md = formatStats(weeks, reports);
  const now = weeks[0];
  log(`[stats] this week: ${now?.active_voters ?? 0} voters (${now?.returning_voters ?? 0} came back), ${now?.votes ?? 0} votes; ${reports.length} open summary reports`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
}
