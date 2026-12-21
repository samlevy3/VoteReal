// Tallies DC action names that carry a vote, across recent bills (public data). Debug only.
const key = process.env.DC_LIMS_API_KEY!;
const BASE = 'https://lims.dccouncil.gov/api/v2/PublicData';
const n = Number(process.argv[2] ?? 80);
const list = (await (await fetch(`${BASE}/BulkData/1/26`, { method: 'POST', headers: { Authorization: key, Accept: 'application/json' } })).json()) as { legislationNumber: string }[];
const tally = new Map<string, number>();
const committeeTally = new Map<string, number>();
const perBillLast = new Map<string, number>();
let withSummary = 0, withCommittee = 0, checked = 0;
for (const leg of list.slice(-n)) {
  const d = (await (await fetch(`${BASE}/LegislationDetails/${leg.legislationNumber}`, { headers: { Authorization: key, Accept: 'application/json' } })).json()) as any;
  checked++;
  if (d.additionalInformation) withSummary++;
  if (d.committeesReferredTo?.length) withCommittee++;
  for (const c of [...(d.committeesReferredTo ?? []), ...((d.committeeReReferral ?? []).flatMap((r: any) => r.committeeName ?? []))]) committeeTally.set(c, (committeeTally.get(c) ?? 0) + 1);
  const voted = (d.actions ?? []).filter((a: any) => a.voteDetails?.voteResult);
  for (const a of voted) {
    const k = `${a.action.trim()} | ${a.voteDetails.voteType} | ${a.voteDetails.voteResult}`;
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  const last = voted.at(-1);
  if (last) perBillLast.set(last.action.trim().replace(/\(.*\)/, '(…)'), (perBillLast.get(last.action.trim().replace(/\(.*\)/, '(…)')) ?? 0) + 1);
  await new Promise((r) => setTimeout(r, 150));
}
console.log(`checked ${checked}; with BILL SUMMARY: ${withSummary}; with committee: ${withCommittee}`);
console.log('\n--- voted action | voteType | result : count');
for (const [k, v] of [...tally].sort((a, b) => b[1] - a[1])) console.log(`${v}\t${k}`);
console.log('\n--- last voted action per bill');
for (const [k, v] of [...perBillLast].sort((a, b) => b[1] - a[1])) console.log(`${v}\t${k}`);
console.log('\n--- committees');
for (const [k, v] of [...committeeTally].sort((a, b) => b[1] - a[1])) console.log(`${v}\t${k}`);
