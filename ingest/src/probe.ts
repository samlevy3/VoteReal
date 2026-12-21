// Debug: inspect DC LIMS "Agenda" category (id 26) to see if upcoming meeting agendas list bills.
const key = process.env.DC_LIMS_API_KEY ?? '';
const L = 'https://lims.dccouncil.gov/api/v2/PublicData';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const get = async (u: string, method = 'GET') => {
  await sleep(600);
  const r = await fetch(u, { method, headers: { Authorization: key, Accept: 'application/json' } });
  const t = await r.text();
  return { status: r.status, text: t, json: (() => { try { return JSON.parse(t); } catch { return null; } })() };
};
const cats = await get(`${L}/LegislationCategories`);
console.log('categories:', JSON.stringify(cats.json));
const agendas = await get(`${L}/BulkData/26/26`, 'POST');
console.log(`agenda bulk: ${agendas.status} ${Array.isArray(agendas.json) ? agendas.json.length : agendas.text.slice(0, 200)}`);
if (Array.isArray(agendas.json)) {
  const recent = agendas.json.slice(-4);
  for (const a of recent) console.log(JSON.stringify(a).slice(0, 1500));
  for (const a of recent.slice(-2)) {
    const d = await get(`${L}/LegislationDetails/${a.legislationNumber}`);
    console.log(`\n--- details ${a.legislationNumber}: ${d.status}`);
    console.log(JSON.stringify(d.json, (k, v) => (typeof v === 'string' && v.length > 300 ? v.slice(0, 300) + '…' : v)).slice(0, 4000));
  }
}
