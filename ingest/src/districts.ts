// Council districts: load boundaries from a city's open-data GeoJSON, then work out which member
// represents which district. Members without a district become at-large (citywide) seats.
import { simplify, type Geometry } from './geo.ts';
import type { Http } from './http.ts';
import { nameSlug } from './normalize.ts';

export interface DistrictConfig {
  /** GeoJSON FeatureCollection in WGS84 (ArcGIS: add f=geojson&outSR=4326; Socrata: .geojson). */
  url: string;
  /** Property holding the district number/code. */
  idField: string;
  /** Prefix for stable ids: 'ward' -> 'ward-1'. */
  idPrefix: string;
  /** Display name, e.g. (id) => `Ward ${id}`. */
  label: (id: string) => string;
  /** Properties carrying the representative, when the layer has them. */
  repNameField?: string;
  repEmailField?: string;
  repPhoneField?: string;
  repUrlField?: string;
  /** Fallback when the layer has no representative names: member name -> district code. */
  memberDistricts?: Record<string, string>;
}

export interface DistrictRow {
  id: string;
  name: string;
  geometry: Geometry;
  rep_name: string | null;
  rep_email: string | null;
  rep_phone: string | null;
  rep_url: string | null;
}

interface Feature {
  properties: Record<string, unknown> | null;
  geometry: Geometry | null;
}

const str = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v).trim());

export function districtsFromGeoJson(cfg: DistrictConfig, fc: { features?: Feature[] }): DistrictRow[] {
  const rows: DistrictRow[] = [];
  for (const f of fc.features ?? []) {
    const p = f.properties ?? {};
    const code = str(p[cfg.idField]);
    if (!code || !f.geometry || (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon')) continue;
    const clean = code.replace(/^0+(?=\d)/, '');
    rows.push({
      id: `${cfg.idPrefix}-${clean.toLowerCase()}`,
      name: cfg.label(clean),
      geometry: simplify(f.geometry),
      rep_name: cfg.repNameField ? str(p[cfg.repNameField]) : null,
      rep_email: cfg.repEmailField ? str(p[cfg.repEmailField]) : null,
      rep_phone: cfg.repPhoneField ? str(p[cfg.repPhoneField]) : null,
      rep_url: cfg.repUrlField ? str(p[cfg.repUrlField]) : null,
    });
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

export async function fetchDistricts(cfg: DistrictConfig, http: Http): Promise<DistrictRow[]> {
  const fc = await http.json<{ features?: Feature[] }>(cfg.url);
  return districtsFromGeoJson(cfg, fc ?? {});
}

export interface MemberLite {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  website: string | null;
}

export interface SeatUpdate {
  id: string;
  district_id: string | null;
  seat: 'district' | 'at_large';
  email: string | null;
  phone: string | null;
  website: string | null;
}

const SUFFIX = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
const tokens = (n: string) => nameSlug(n).split('-').filter((t) => t && !SUFFIX.has(t) && t.length > 1);
const firstLast = (n: string) => {
  const t = tokens(n);
  return t.length ? `${t[0]}-${t.at(-1)}` : '';
};

/** Find the member a district's representative name refers to. */
export function matchMember(repName: string, members: MemberLite[]): MemberLite | undefined {
  const full = nameSlug(repName);
  const exact = members.find((m) => nameSlug(m.name) === full);
  if (exact) return exact;
  const fl = firstLast(repName);
  const byFirstLast = members.filter((m) => firstLast(m.name) === fl);
  if (byFirstLast.length === 1) return byFirstLast[0];
  const last = tokens(repName).at(-1);
  const byLast = members.filter((m) => tokens(m.name).at(-1) === last);
  return byLast.length === 1 ? byLast[0] : undefined;
}

/**
 * Assign each active member a district seat or an at-large seat.
 * Contact details from the district layer only fill gaps in what the source already gave us.
 */
export function assignSeats(
  cfg: DistrictConfig,
  districts: DistrictRow[],
  members: MemberLite[],
): { updates: SeatUpdate[]; unmatchedDistricts: string[] } {
  const byMember = new Map<string, DistrictRow>();
  const unmatched: string[] = [];

  for (const d of districts) {
    const fallback = Object.entries(cfg.memberDistricts ?? {}).find(
      ([, code]) => `${cfg.idPrefix}-${code.replace(/^0+(?=\d)/, '').toLowerCase()}` === d.id,
    )?.[0];
    const name = d.rep_name ?? fallback;
    const m = name ? matchMember(name, members) : undefined;
    if (m) byMember.set(m.id, d);
    else unmatched.push(d.id);
  }

  const updates = members.map((m): SeatUpdate => {
    const d = byMember.get(m.id);
    return {
      id: m.id,
      district_id: d?.id ?? null,
      seat: d ? 'district' : 'at_large',
      email: m.email ?? d?.rep_email ?? null,
      phone: m.phone ?? d?.rep_phone ?? null,
      website: m.website ?? d?.rep_url ?? null,
    };
  });
  return { updates, unmatchedDistricts: unmatched };
}
