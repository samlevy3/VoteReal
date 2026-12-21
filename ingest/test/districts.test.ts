import { describe, expect, it } from 'vitest';
import { assignSeats, districtsFromGeoJson, matchMember, type DistrictConfig } from '../src/districts.ts';
import { contains, simplify, type Geometry } from '../src/geo.ts';
import { isRoutine } from '../src/routine.ts';
import { CITIES } from '../src/cities.ts';

const square = (x: number, y: number, s = 0.01): Geometry => ({
  type: 'Polygon',
  coordinates: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]],
});

const dcCfg: DistrictConfig = {
  url: 'https://x', idField: 'WARD', idPrefix: 'ward', label: (id) => `Ward ${id}`,
  repNameField: 'REP_NAME', repEmailField: 'REP_EMAIL', repUrlField: 'WEB_URL',
};

const fc = {
  features: [
    { properties: { WARD: 8, REP_NAME: 'Trayon White, Sr.', REP_EMAIL: 'twhite@dccouncil.us', WEB_URL: 'https://w8' }, geometry: square(-77, 38.83) },
    { properties: { WARD: 6, REP_NAME: 'Charles Allen', REP_EMAIL: 'callen@dccouncil.us' }, geometry: square(-77.01, 38.88) },
    { properties: { WARD: 1, REP_NAME: 'Brianne K. Nadeau' }, geometry: square(-77.04, 38.92) },
    { properties: { WARD: null }, geometry: square(0, 0) },
  ],
};

const members = [
  { id: 'm1', name: 'Trayon White, Sr.', email: null, phone: null, website: null },
  { id: 'm2', name: 'Charles Allen', email: 'allen@official.gov', phone: null, website: null },
  { id: 'm3', name: 'Brianne K. Nadeau', email: null, phone: null, website: null },
  { id: 'm4', name: 'Phil Mendelson', email: null, phone: null, website: null },
  { id: 'm5', name: 'Robert C. White, Jr.', email: null, phone: null, website: null },
];

describe('districts', () => {
  it('reads districts from GeoJSON with stable ids and representatives', () => {
    const rows = districtsFromGeoJson(dcCfg, fc as never);
    expect(rows.map((r) => [r.id, r.name, r.rep_name])).toEqual([
      ['ward-1', 'Ward 1', 'Brianne K. Nadeau'],
      ['ward-6', 'Ward 6', 'Charles Allen'],
      ['ward-8', 'Ward 8', 'Trayon White, Sr.'],
    ]);
  });

  it('matches representative names despite suffixes and middle initials', () => {
    expect(matchMember('Trayon White, Sr.', members)?.id).toBe('m1');
    expect(matchMember('Trayon White', members)?.id).toBe('m1');
    expect(matchMember('Brianne Nadeau', members)?.id).toBe('m3');
    expect(matchMember('Someone Else', members)).toBeUndefined();
  });

  it('assigns district seats, makes everyone else at-large, and keeps source contact info first', () => {
    const rows = districtsFromGeoJson(dcCfg, fc as never);
    const { updates, unmatchedDistricts } = assignSeats(dcCfg, rows, members.filter((m) => m.id !== 'm5'));
    const by = Object.fromEntries(updates.map((u) => [u.id, u]));
    expect(by.m1).toMatchObject({ seat: 'district', district_id: 'ward-8', email: 'twhite@dccouncil.us', website: 'https://w8' });
    expect(by.m2).toMatchObject({ seat: 'district', district_id: 'ward-6', email: 'allen@official.gov' });
    expect(by.m4).toMatchObject({ seat: 'at_large', district_id: null });
    expect(unmatchedDistricts).toEqual([]);
  });

  it('uses a configured member list when the layer has no names (Seattle)', () => {
    const cfg: DistrictConfig = { url: 'x', idField: 'C_DISTRICT', idPrefix: 'district', label: (id) => `District ${id}`, memberDistricts: { 'Rob Saka': '1' } };
    const rows = districtsFromGeoJson(cfg, { features: [{ properties: { C_DISTRICT: 1 }, geometry: square(0, 0) }, { properties: { C_DISTRICT: 2 }, geometry: square(1, 1) }] } as never);
    const { updates, unmatchedDistricts } = assignSeats(cfg, rows, [{ id: 's1', name: 'Rob Saka', email: null, phone: null, website: null }]);
    expect(updates[0]).toMatchObject({ seat: 'district', district_id: 'district-1' });
    expect(unmatchedDistricts).toEqual(['district-2']);
  });

  it('finds the district containing a point, and simplification keeps shapes usable', () => {
    const g = simplify(square(-77.01, 38.88));
    expect(contains(g, [-77.005, 38.885])).toBe(true);
    expect(contains(g, [-76.9, 38.885])).toBe(false);
    const donut: Geometry = { type: 'Polygon', coordinates: [square(0, 0, 10).coordinates[0] as never, square(4, 4, 2).coordinates[0] as never] } as never;
    expect(contains(donut, [5, 5])).toBe(false);
    expect(contains(donut, [1, 1])).toBe(true);
  });
});

describe('routine rule', () => {
  it('flags ceremonial and housekeeping items, not policy', () => {
    expect(isRoutine('Dolores Tucker Way Designation Act of 2026')).toBe(true);
    expect(isRoutine('St. Elizabeths East Parcel 13 Extension of Disposition Authority Amendment Act')).toBe(true);
    expect(isRoutine('Confirmation of the appointment of Jane Doe to the Board')).toBe(true);
    expect(isRoutine('Tenant Opportunity to Purchase Amendment Act of 2026')).toBe(false);
    expect(isRoutine('Commendation for the Giants', [/\bcommendation\b/i])).toBe(true);
  });
});

describe('city config', () => {
  it('every city is complete and ids are unique', () => {
    expect(new Set(CITIES.map((c) => c.id)).size).toBe(CITIES.length);
    for (const c of CITIES) {
      expect(c.name && c.bodyName && c.memberNoun && c.sourceUrl).toBeTruthy();
      if (c.districts) {
        expect(c.districts.url).toMatch(/^https:\/\//);
        // Either the layer names representatives, or there is a mapping (possibly still empty, which the source check warns about).
        expect(Boolean(c.districts.repNameField) || c.districts.memberDistricts !== undefined).toBe(true);
      }
    }
  });
});
