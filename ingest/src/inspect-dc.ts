// Prints the raw LIMS detail record for DC bills (public data) and probes their documents.
// Usage: npm run inspect-dc -- B26-0259 [B26-0090 ...]
const key = process.env.DC_LIMS_API_KEY;
if (!key) throw new Error('DC_LIMS_API_KEY not set');
const BASE = 'https://lims.dccouncil.gov/api/v2/PublicData';

function shrink(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return v.length > 300 ? `${v.slice(0, 300)}…(${v.length} chars)` : v;
  if (Array.isArray(v)) return v.length > 4 ? [...v.slice(0, 4).map((x) => shrink(x, depth + 1)), `…(${v.length} items)`] : v.map((x) => shrink(x, depth + 1));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shrink(x, depth + 1)]));
  return v;
}

for (const id of process.argv.slice(2)) {
  const res = await fetch(`${BASE}/LegislationDetails/${encodeURIComponent(id)}`, { headers: { Authorization: key, Accept: 'application/json' } });
  const json = (await res.json()) as Record<string, unknown>;
  console.log(`\n===== ${id} (HTTP ${res.status}) keys: ${Object.keys(json).join(', ')}`);
  console.log(JSON.stringify(shrink(json), null, 1));
  const urls = new Set<string>();
  JSON.stringify(json).replace(/https?:\/\/[^"\s]+?\.(pdf|docx?)(\?[^"\s]*)?/gi, (m) => (urls.add(m), m));
  for (const u of [...urls].slice(0, 6)) {
    const r = await fetch(u, { headers: { 'User-Agent': 'VoteReal ingest (+https://github.com/samlevy3/VoteReal)' } });
    const buf = await r.arrayBuffer();
    console.log(`doc ${r.status} ${r.headers.get('content-type')} ${buf.byteLength}B ${u}`);
  }
}
