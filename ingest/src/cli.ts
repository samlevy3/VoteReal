// Usage: npm run ingest -- [city ...] [--no-notify] [--no-ai] [--backfill-days=120] [--ai-wait-minutes=10]
// Env: SUPABASE_URL, SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY), DC_LIMS_API_KEY,
//      ANTHROPIC_API_KEY (optional: AI summaries), EXPO_ACCESS_TOKEN (optional)
import { CITIES } from './cities.ts';
import { SourceBlockedError } from './http.ts';
import { anthropicBatchClient, runEnrichment } from './enrich.ts';
import { notifyByImpact } from './impact-notices.ts';
import { runJurisdiction } from './pipeline.ts';
import { reportStats } from './stats.ts';
import { sendPush } from './push.ts';
import { SupabaseStore } from './store.ts';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')).map((a) => a.split('=')[0]));
const wanted = args.filter((a) => !a.startsWith('--'));
const backfill = Number(args.find((a) => a.startsWith('--backfill-days='))?.split('=')[1] ?? 120);
const aiWait = Number(args.find((a) => a.startsWith('--ai-wait-minutes='))?.split('=')[1] ?? 10);

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY.');
  process.exit(2);
}

const store = new SupabaseStore(url, key);
const unknown = wanted.filter((w) => !CITIES.some((c) => c.id === w));
if (unknown.length) {
  console.error(`Unknown city: ${unknown.join(', ')}. Options: ${CITIES.map((c) => c.id).join(', ')}`);
  process.exit(2);
}

let failures = 0;
let succeeded = 0;
const blocked: string[] = [];
for (const city of CITIES.filter((c) => wanted.length === 0 || wanted.includes(c.id))) {
  const missing = (city.requires ?? []).filter((v) => !process.env[v]);
  if (missing.length) {
    console.warn(`[${city.id}] skipped: missing ${missing.join(', ')}`);
    continue;
  }
  try {
    await runJurisdiction({
      jurisdiction: city.id,
      cityName: city.name,
      memberNoun: city.memberNoun.toLowerCase(),
      meta: {
        id: city.id, name: city.name, body_name: city.bodyName, member_noun: city.memberNoun, source: city.source,
        source_url: city.sourceUrl, contact_url: city.contactUrl ?? null, sort_order: city.sortOrder,
      },
      districts: city.districts,
      routinePatterns: city.routinePatterns,
      versionPatterns: city.versionPatterns,
      adapter: city.adapter(),
      store,
      backfillDays: backfill,
      notify: !flags.has('--no-notify'),
      push: (m) => sendPush(m, { accessToken: process.env.EXPO_ACCESS_TOKEN }),
    });
    succeeded++;
  } catch (err) {
    if (err instanceof SourceBlockedError) {
      blocked.push(city.id);
      console.log(`::warning title=${city.name} source blocked::${err.message}. Skipping ${city.name}; contact the publisher for API access.`);
    } else {
      failures++;
      console.error(`[${city.id}] FAILED: ${(err as Error).message}`);
    }
  }
}
const anthropicKey = process.env.ANTHROPIC_API_KEY;
if (flags.has('--no-ai')) {
  console.log('[ai] skipped (--no-ai)');
} else if (!anthropicKey) {
  console.log('[ai] skipped: ANTHROPIC_API_KEY not set (bills keep their official summaries and rule-based tags)');
} else {
  try {
    await runEnrichment({ store, client: await anthropicBatchClient(anthropicKey), waitMs: aiWait * 60_000 });
  } catch (err) {
    failures++;
    console.error(`[ai] FAILED: ${(err as Error).message}`);
  }
}

// After AI tagging: alerts for people who follow particular groups. Never fails the run.
await notifyByImpact({
  store,
  push: (m) => sendPush(m, { accessToken: process.env.EXPO_ACCESS_TOKEN }),
  notify: !flags.has('--no-notify'),
}).catch((err) => console.log(`[impacts] skipped: ${(err as Error).message}`));

await reportStats(store).catch((err) => console.log(`[stats] skipped: ${(err as Error).message}`));

if (blocked.length) console.log(`blocked sources (not counted as failures): ${blocked.join(', ')}`);
// Fail on real errors, or when no city could be read at all.
process.exit(failures || !succeeded ? 1 : 0);
