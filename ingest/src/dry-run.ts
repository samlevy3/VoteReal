// Read-only check against the live sources: fetches bills and roll calls, writes nothing.
// Usage: npm run dry-run -- [city ...] [--days=30] [--limit=15]
import { CITIES } from './cities.ts';
import { extractDocument } from './documents.ts';
import { prepare } from './pipeline.ts';
import { assignSeats, fetchDistricts } from './districts.ts';
import { Http, SourceBlockedError } from './http.ts';

const args = process.argv.slice(2);
const opt = (name: string, dflt: number) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? dflt);
const days = opt('days', 30);
const limit = opt('limit', 15);
const wanted = args.filter((a) => !a.startsWith('--'));

let failures = 0;
let succeeded = 0;
const blocked: string[] = [];
for (const city of CITIES.filter((c) => wanted.length === 0 || wanted.includes(c.id))) {
  if (city.paused && !wanted.includes(city.id)) {
    console.log(`\n=== ${city.name}: paused (${city.paused})`);
    continue;
  }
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

    if (city.districts) {
      try {
        const rows = await fetchDistricts(city.districts, new Http());
        const members = (roster ?? []).map((m) => ({ id: m.externalId, name: m.name, email: null, phone: null, website: null }));
        const { updates, unmatchedDistricts } = assignSeats(city.districts, rows, members);
        const citywide = updates.filter((u) => u.seat === 'at_large').map((u) => members.find((m) => m.id === u.id)!.name);
        console.log(`districts: ${rows.length} loaded` + (roster
          ? `; ${rows.length - unmatchedDistricts.length} matched to a member; citywide: ${citywide.join(', ') || 'none'}` +
            (unmatchedDistricts.length ? `; WARNING no member for ${unmatchedDistricts.join(', ')}` : '')
          : `; ${rows.filter((r) => r.rep_name).length} name their representative`));
      } catch (e) {
        failures++;
        console.log(`districts FAILED: ${(e as Error).message}`);
      }
    } else {
      console.log('districts: none (all members treated as citywide)');
    }
    if (adapter.agenda) {
      const agenda = await adapter.agenda(new Date()).catch((e) => (console.log(`agenda FAILED: ${(e as Error).message}`), []));
      console.log(`agenda: ${agenda.length} items on upcoming meetings${agenda.length ? ` (e.g. ${agenda.slice(0, 3).map((a) => `${a.externalId} ${a.date}`).join(', ')})` : ''}`);
    }

    const since = new Date(Date.now() - days * 86_400_000);
    const listings = await adapter.listBills(since);
    console.log(`listed ${listings.length} bills changed in the last ${days} days; fetching ${Math.min(limit, listings.length)}`);

    let docs = 0;
    let decided = 0, upcoming = 0, dead = 0, withVotes = 0, unmatchedVoters = 0;
    const voteValues = new Map<string, number>();
    const rosterIds = new Set(roster?.map((m) => m.externalId) ?? []);
    for (const l of listings.slice(0, limit)) {
      const b = await adapter.bill(l.externalId);
      if (!b) {
        console.log(`  ${l.externalId}: not found`);
        continue;
      }
      if (docs < 3 && (b.summaryDoc || b.textDocs?.length)) {
        docs++;
        const { extras, text } = await prepare(b, (u, o) => extractDocument(u, o), (m) => console.log(m), city.routinePatterns, city.versionPatterns);
        console.log(`    documents: summary ${extras.officialSummary?.text.length ?? 0} chars, bill text ${text?.text.length ?? 0} chars; page ${b.sourceUrl}`);
      }
      if (b.nextVote) console.log(`    next vote: ${b.nextVote.label}`);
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
    succeeded++;
  } catch (err) {
    if (err instanceof SourceBlockedError) {
      blocked.push(city.id);
      console.log(`::warning title=${city.id} source blocked::${err.message}`);
    } else {
      failures++;
      console.log(`FAILED: ${(err as Error).message}`);
    }
  }
}
if (blocked.length) console.log(`blocked sources (not counted as failures): ${blocked.join(', ')}`);
// Fail on real errors, or when no city could be read at all.
process.exit(failures || !succeeded ? 1 : 0);
