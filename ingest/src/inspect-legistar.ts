// Read-only: prints the raw labels a Legistar city uses, for writing its entry in cities.ts.
// Usage: LEGISTAR_TOKEN=... npm run inspect-legistar -- <client>
import { Http } from './http.ts';
import { LEGISTAR_USER_AGENT } from './legistar.ts';

const client = process.argv[2] ?? '';
if (!/^[a-z]+$/.test(client)) throw new Error('usage: inspect-legistar <client>');
const token = process.env.LEGISTAR_TOKEN?.trim();
const http = new Http({ userAgent: LEGISTAR_USER_AGENT });
type Row = Record<string, any>;
const get = async (path: string, params: Record<string, string> = {}) => {
  const qs = new URLSearchParams(params);
  if (token) qs.set('token', token);
  return (await http.json<Row[]>(`https://webapi.legistar.com/v1/${client}${path}?${qs}`)) ?? [];
};
const count = (rows: Row[], key: string) => {
  const m = new Map<string, number>();
  for (const r of rows) m.set(String(r[key]), (m.get(String(r[key])) ?? 0) + 1);
  return JSON.stringify(Object.fromEntries([...m].sort((a, b) => b[1] - a[1])));
};

const since = (days: number) => `datetime'${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19)}'`;
const recent = await get('/matters', { $filter: `MatterIntroDate ge ${since(365)}`, $orderby: 'MatterIntroDate desc', $top: '1000' });
console.log(`introduced in the last year: ${recent.length}${recent.length === 1000 ? '+' : ''}; newest ${recent[0]?.MatterIntroDate}`);
console.log('types:', count(recent, 'MatterTypeName'));
const passed = await get('/matters', { $filter: `MatterPassedDate ge ${since(120)}`, $orderby: 'MatterPassedDate desc', $top: '200' });
console.log(`passed in the last 120 days: ${passed.length}; types ${count(passed, 'MatterTypeName')}; statuses ${count(passed, 'MatterStatusName')}`);
const bills = passed.filter((m) => /introduction|ordinance|bill|resolution/i.test(m.MatterTypeName)).slice(0, 6);
for (const m of bills) {
  console.log(`\n${m.MatterFile} id=${m.MatterId} guid=${m.MatterGuid} type=${m.MatterTypeName} name=${String(m.MatterName).slice(0, 120)}`);
  const hist = await get(`/matters/${m.MatterId}/histories`);
  for (const h of hist) console.log(`  ${h.MatterHistoryActionDate?.slice(0, 10)} [${h.MatterHistoryActionBodyName}] ${h.MatterHistoryActionName} passed=${h.MatterHistoryPassedFlag} roll=${h.MatterHistoryRollCallFlag} id=${h.MatterHistoryId}`);
  for (const h of hist.filter((x) => x.MatterHistoryPassedFlag !== null).slice(-2)) {
    const votes = await get(`/eventitems/${h.MatterHistoryId}/votes`);
    console.log(`  votes on ${h.MatterHistoryId}: ${votes.length} ${count(votes, 'VoteValueName')}`);
  }
  const files = await get(`/matters/${m.MatterId}/attachments`);
  console.log('  attachments:', files.map((a) => a.MatterAttachmentName).slice(0, 12).join(' | '));
}
