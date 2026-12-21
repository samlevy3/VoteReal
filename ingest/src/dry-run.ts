// Read-only check against the live sources: fetches bills and roll calls, writes nothing.
// Usage: npm run dry-run -- [city ...] [--days=30] [--limit=15]
import { CITIES } from './cities.ts';

const args = process.argv.slice(2);
const opt = (name: string, dflt: number) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? dflt);
const days = opt('days', 30);
const limit = opt('limit', 15);
const wanted = args.filter((a) => !a.startsWith('--'));

let failures = 0;
for (const city of CITIES.filter((c) => wanted.length === 0 || wanted.includes(c.id))) {
  const missing = (city.requires ?? []).filter((v) => !process.env[v]);
  if (missing.length) {
    console.log(`\n=== ${city.name}: skipped (missing ${missing.join(', ')})`);
    continue;
  }
  console.log(`\n=== ${city.name}`);
  try {
    const adapter = city.adapter();
    const roster = await adapter.members();
    console.log(roster ? `roster (${roster.length}): ${roster.map((m) => `${m.name}${m.title ? ` [${m.title}]` : ''}`).join('; ')}` : 'roster: derived from roll calls');

    const since = new Date(Date.now() - days * 86_400_000);
    const listings = await adapter.listBills(since);
    console.log(`listed ${listings.length} bills changed in the last ${days} days; fetching ${Math.min(limit, listings.length)}`);

    let decided = 0, upcoming = 0, dead = 0, withVotes = 0, unmatchedVoters = 0;
    const voteValues = new Map<string, number>();
    const rosterIds = new Set(roster?.map((m) => m.externalId) ?? []);
    for (const l of listings.slice(0, limit)) {
      const b = await adapter.bill(l.externalId);
      if (!b) {
        console.log(`  ${l.externalId}: not found`);
        continue;
      }
      if (b.dead) dead++;
      else if (b.outcome) decided++;
      else upcoming++;
      if (b.votes.length) withVotes++;
      for (const v of b.votes) {
        voteValues.set(v.vote, (voteValues.get(v.vote) ?? 0) + 1);
        if (roster && !rosterIds.has(v.memberExternalId)) unmatchedVoters++;
      }
      const tally = b.votes.length
        ? ` votes: ${b.votes.filter((v) => v.vote === 'yes').length}y/${b.votes.filter((v) => v.vote === 'no').length}n/${b.votes.filter((v) => v.vote !== 'yes' && v.vote !== 'no').length}o`
        : '';
      console.log(
        `  ${b.fileNumber.padEnd(12)} ${(b.outcome ?? (b.dead ? 'dead' : 'upcoming')).padEnd(8)} ${b.decidedOn ?? b.introducedOn ?? ''}${tally}  status="${b.status ?? ''}"\n` +
          `               ${b.title.slice(0, 110)}`,
      );
    }
    console.log(
      `summary: ${decided} decided (${withVotes} with roll calls), ${upcoming} upcoming, ${dead} dead; ` +
        `vote values ${JSON.stringify(Object.fromEntries(voteValues))}` +
        (roster ? `; votes by people not on current roster: ${unmatchedVoters}` : ''),
    );
  } catch (err) {
    failures++;
    console.log(`FAILED: ${(err as Error).message}`);
  }
}
process.exit(failures ? 1 : 0);
