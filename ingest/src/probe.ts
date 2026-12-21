// Debug: fetch candidate public endpoints and print status plus a compact view of the response shape.
const key = process.env.DC_LIMS_API_KEY ?? '';
const L = 'https://lims.dccouncil.gov';
const urls: [string, Record<string, string>?][] = [
  ['https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Administrative_Other_Boundaries/MapServer/53/query?where=1%3D1&outFields=*&returnGeometry=false&f=json'],
  ['https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Administrative_Other_Boundaries/MapServer/53/query?where=1%3D1&outFields=WARD&f=geojson&maxAllowableOffset=0.0005&geometryPrecision=5'],
  ['https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Seattle_City_Council_Districts_including_Water/FeatureServer/1/query?where=1%3D1&outFields=*&returnGeometry=false&f=json'],
  ['https://gisdata.seattle.gov/server/rest/services/COS/COS_PlanningAndLandUse/MapServer/0/query?where=1%3D1&outFields=*&returnGeometry=false&f=json'],
  ['https://data.sfgov.org/resource/cqbw-m5m3.json?$limit=1'],
  ['https://data.sfgov.org/resource/hcgx-vtsb.json?$limit=1'],
  [`${L}/api/v2/PublicData/LegislationCategories`, { Authorization: key }],
  [`${L}/api/v2/PublicData/Members`, { Authorization: key }],
  [`${L}/api/v2/PublicData/CouncilMembers`, { Authorization: key }],
  [`${L}/api/v2/PublicData/LegislativeMeetings`, { Authorization: key }],
  [`${L}/api/v2/PublicData/Meetings`, { Authorization: key }],
  [`${L}/api/v2/PublicData/Hearings`, { Authorization: key }],
  [`${L}/api/v2/PublicData/UpcomingHearings`, { Authorization: key }],
  [`${L}/api/v2/PublicData/Agenda`, { Authorization: key }],
  [`${L}/api/swagger/v2/swagger.json`, { Authorization: key }],
  [`${L}/swagger/v2/swagger.json`, {}],
  [`${L}/api/swagger/docs/v2`, {}],
  ['https://dccouncil.gov/council/charles-allen/'],
  ['https://dccouncil.gov/councilmembers/'],
];

function shape(v: unknown, depth = 0): unknown {
  if (depth > 3) return '…';
  if (typeof v === 'string') return v.length > 120 ? `${v.slice(0, 120)}…` : v;
  if (Array.isArray(v)) return v.length ? [shape(v[0], depth + 1), `(${v.length} items)`] : [];
  if (v && typeof v === 'object') {
    const e = Object.entries(v).filter(([k]) => k !== 'geometry' && k !== 'rings' && k !== 'coordinates');
    return Object.fromEntries(e.slice(0, 40).map(([k, x]) => [k, shape(x, depth + 1)]));
  }
  return v;
}

for (const [u, headers] of urls) {
  try {
    const r = await fetch(u, { headers: { Accept: 'application/json, text/html', 'User-Agent': 'VoteReal probe (+https://github.com/samlevy3/VoteReal)', ...(headers ?? {}) } });
    const body = await r.text();
    console.log(`\n### ${r.status} ${r.headers.get('content-type')} ${body.length}B ${u.replace(key, '***')}`);
    if ((r.headers.get('content-type') ?? '').includes('json')) {
      try {
        const j = JSON.parse(body);
        if (j.paths) console.log('swagger paths:', Object.keys(j.paths).join('\n  '));
        else if (j.features) console.log(JSON.stringify(j.features.map((f: any) => f.attributes ?? f.properties), null, 0).slice(0, 2500));
        else console.log(JSON.stringify(shape(j), null, 1).slice(0, 2500));
      } catch { console.log(body.slice(0, 400)); }
    } else {
      const text = body.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
      const emails = [...new Set(body.match(/[\w.+-]+@dccouncil\.(gov|us)/g) ?? [])];
      const links = [...new Set(body.match(/https:\/\/dccouncil\.gov\/council\/[a-z0-9-]+\//g) ?? [])];
      console.log(`emails: ${emails.join(', ')}\ncouncil links: ${links.slice(0, 25).join(' ')}\ntext: ${text.slice(0, 600)}`);
    }
  } catch (e) {
    console.log(`\n### ERROR ${u}: ${(e as Error).message}`);
  }
}
