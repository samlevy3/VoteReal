// Every city is defined here. Adding a city = one entry (see README, "Adding a city").
// The ingest job syncs these settings into the database (jurisdictions, districts), so no
// schema change is needed for a new city.
import { DC_VERSIONS, type VersionPattern } from './families.ts';
import { dcLimsAdapter } from './dclims.ts';
import type { DistrictConfig } from './districts.ts';
import { Http } from './http.ts';
import { legistarAdapter } from './legistar.ts';
import type { SourceAdapter } from './types.ts';

export interface City {
  /** Stable id, used in URLs and the database. */
  id: string;
  name: string;
  /** Full legislative body, e.g. "City Council". */
  bodyName: string;
  /** What one member is called, e.g. "Councilmember", "Supervisor". */
  memberNoun: string;
  /** Where people can browse the official record. */
  sourceUrl: string;
  /** General contact page for the body (used when a member has no email or site). */
  contactUrl?: string;
  sortOrder: number;
  /** IANA time zone; alerts wait for daytime there (see quiet.ts). */
  timeZone: string;
  /** 'legistar' | 'dc_lims' | ... informational. */
  source: string;
  adapter: () => SourceAdapter;
  /** Why the daily run skips this city for now. The source check can still be run on it by name. */
  paused?: string;
  /** Env vars this city needs; the city is skipped (with a warning) if any are missing. */
  requires?: string[];
  /** Council district boundaries (omit for a body elected entirely citywide). */
  districts?: DistrictConfig;
  /** Extra title patterns that mark routine items in this city. */
  routinePatterns?: RegExp[];
  /** Title patterns for versions of the same policy filed as separate bills (see families.ts). */
  versionPatterns?: VersionPattern[];
}

const arcgisGeoJson = (layerUrl: string, outFields: string) =>
  `${layerUrl}/query?where=1%3D1&outFields=${encodeURIComponent(outFields)}&outSR=4326&f=geojson&geometryPrecision=5`;

/** "Int 0943-2026" -> intro.nyc/0943-2026, "Res 0735-2026" -> intro.nyc/res-0735-2026. */
export const nycBillUrl = (file: string) => {
  const m = /^(Int|Res) (\d+-\d{4})/.exec(file);
  return m ? `https://intro.nyc/${m[1] === 'Res' ? 'res-' : ''}${m[2]}` : 'https://legistar.council.nyc.gov/Legislation.aspx';
};

export const CITIES: City[] = [
  {
    id: 'seattle',
    name: 'Seattle',
    timeZone: 'America/Los_Angeles',
    bodyName: 'City Council',
    memberNoun: 'Councilmember',
    source: 'legistar',
    sourceUrl: 'https://seattle.legistar.com',
    contactUrl: 'https://www.seattle.gov/council/meet-the-council',
    sortOrder: 1,
    adapter: () =>
      legistarAdapter(
        {
          client: 'seattle',
          bodyName: 'City Council',
          // Seattle relabels a council bill as an ordinance once it passes.
          matterTypes: ['Council Bill (CB)', 'Ordinance (Ord)', 'Resolution (Res)'],
          typeLabels: { 'Council Bill (CB)': 'Council Bill', 'Ordinance (Ord)': 'Council Bill', 'Resolution (Res)': 'Resolution' },
          summaryDocPattern: /summary (and|&) fiscal note/i,
          summaryLabel: 'Council staff summary',
          textInApi: true,
          // Attachments named like this are exhibits and memos, not the bill.
          textDocPattern: /^$/,
        },
      ),
    // The weekly bill-paying ordinance.
    routinePatterns: [/appropriating money to pay certain (audited )?claims/i],
    districts: {
      url: arcgisGeoJson(
        'https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/Seattle_City_Council_Districts_including_Water/FeatureServer/1',
        'C_DISTRICT',
      ),
      idField: 'C_DISTRICT',
      idPrefix: 'district',
      label: (id) => `District ${id}`,
      // Seattle's layer has no member names, so update this when seats change (the source check and
      // the daily run both warn about districts with no member). Positions 8 and 9 are citywide.
      memberDistricts: {
        'Rob Saka': '1', 'Eddie Lin': '2', 'Joy Hollingsworth': '3', 'Maritza Rivera': '4',
        'Nilu Jenks': '5', 'Dan Strauss': '6', 'Robert Kettle': '7',
      },
    },
  },
  {
    id: 'dc',
    name: 'Washington, DC',
    timeZone: 'America/New_York',
    bodyName: 'Council of the District of Columbia',
    memberNoun: 'Councilmember',
    source: 'dc_lims',
    sourceUrl: 'https://lims.dccouncil.gov',
    contactUrl: 'https://dccouncil.gov/councilmembers/',
    sortOrder: 2,
    versionPatterns: DC_VERSIONS,
    requires: ['DC_LIMS_API_KEY'],
    adapter: () => dcLimsAdapter({ apiKey: process.env.DC_LIMS_API_KEY! }, new Http({ minIntervalMs: 300 })),
    districts: {
      url: arcgisGeoJson(
        'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Administrative_Other_Boundaries/MapServer/53',
        'WARD,REP_NAME,REP_EMAIL,REP_PHONE,WEB_URL',
      ),
      idField: 'WARD',
      idPrefix: 'ward',
      label: (id) => `Ward ${id}`,
      repNameField: 'REP_NAME',
      repEmailField: 'REP_EMAIL',
      repPhoneField: 'REP_PHONE',
      repUrlField: 'WEB_URL',
    },
  },
  {
    id: 'sf',
    paused: "San Francisco's Legistar API answers but has no current bills (checked 2026-12-26); it needs another source",
    name: 'San Francisco',
    timeZone: 'America/Los_Angeles',
    bodyName: 'Board of Supervisors',
    memberNoun: 'Supervisor',
    source: 'legistar',
    sourceUrl: 'https://sfgov.legistar.com',
    contactUrl: 'https://sfbos.org/supervisors',
    sortOrder: 3,
    adapter: () =>
      legistarAdapter(
        {
          client: 'sfgov',
          bodyName: 'Board of Supervisors',
          matterTypes: ['Ordinance', 'Resolution'],
          summaryDocPattern: /legislative digest/i,
          summaryLabel: 'City Attorney legislative digest',
          textDocPattern: /leg ver|ordinance|resolution/i,
        },
      ),
    districts: {
      url: 'https://data.sfgov.org/resource/hcgx-vtsb.geojson',
      idField: 'sup_dist',
      idPrefix: 'district',
      label: (id) => `District ${id}`,
      repNameField: 'sup_name',
    },
    routinePatterns: [/\bcommendation\b|\bcertificate of honor\b/i],
  },
  {
    id: 'nyc',
    name: 'New York City',
    timeZone: 'America/New_York',
    bodyName: 'City Council',
    memberNoun: 'Council Member',
    source: 'legistar',
    sourceUrl: 'https://legistar.council.nyc.gov',
    contactUrl: 'https://council.nyc.gov/districts/',
    sortOrder: 4,
    // Free key from https://council.nyc.gov/legislation/api/
    requires: ['NYC_LEGISTAR_TOKEN'],
    adapter: () =>
      legistarAdapter(
        {
          client: 'nyc',
          token: process.env.NYC_LEGISTAR_TOKEN!.trim(),
          bodyName: 'City Council',
          matterTypes: ['Introduction', 'Resolution'],
          typeLabels: { Introduction: 'Bill' },
          summaryDocPattern: /^summary of (proposed )?(int|res)/i,
          summaryLabel: 'Council staff summary',
          // New York's public site uses different ids from its API; intro.nyc forwards to the official page.
          billUrl: nycBillUrl,
          textDocPattern: /^(proposed )?(int|res)\b(?!.*fiscal)/i,
          // The Public Advocate sits with the council but doesn't vote on bills.
          nonVotingTitles: /public advocate/i,
          // Members file well over a thousand bills a year. 'Committee' means referred and never heard.
          // "LU 169 - ... Block 2785, Lot 20" and "M 110 - <nominee>": single-lot land use items and appointments.
          skipTitles: /^(LU|M) \d+\b/,
          skipStatuses: /^(committee|introduced)$/i,
        },
      ),
    districts: {
      url: arcgisGeoJson(
        'https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/arcgis/rest/services/NYC_City_Council_Districts/FeatureServer/0',
        'CounDist',
      ),
      idField: 'CounDist',
      idPrefix: 'district',
      label: (id) => `District ${id}`,
      // From https://council.nyc.gov/districts/ (the map layer has no names). Update when seats change.
      memberDistricts: {
        'Christopher Marte': '1', 'Harvey Epstein': '2', 'Carl Wilson': '3', 'Virginia Maloney': '4',
        'Julie Menin': '5', 'Gale A. Brewer': '6', 'Shaun Abreu': '7', 'Elsie Encarnacion': '8',
        'Yusef Salaam': '9', 'Carmen De La Rosa': '10', 'Eric Dinowitz': '11', 'Kevin C. Riley': '12',
        'Shirley Aldebol': '13', 'Pierina Ana Sanchez': '14', 'Oswald Feliz': '15', 'Althea Stevens': '16',
        'Justin Sanchez': '17', 'Amanda Farías': '18', 'Vickie Paladino': '19', 'Sandra Ung': '20',
        'Shanel Thomas-Henry': '21', 'Tiffany Cabán': '22', 'Linda Lee': '23', 'James F. Gennaro': '24',
        'Shekar Krishnan': '25', 'Julie Won': '26', 'Nantasha Williams': '27', 'Ty Hankerson': '28',
        'Lynn Schulman': '29', 'Phil Wong': '30', 'Selvena N. Brooks-Powers': '31', 'Joann Ariola': '32',
        'Lincoln Restler': '33', 'Jennifer Gutiérrez': '34', 'Crystal Hudson': '35', 'Chi Ossé': '36',
        'Sandy Nurse': '37', 'Alexa Avilés': '38', 'Shahana Hanif': '39', 'Rita C. Joseph': '40',
        'Darlene Mealy': '41', 'Chris Banks': '42', 'Susan Zhuang': '43', 'Simcha Felder': '44',
        'Farah N. Louis': '45', 'Mercedes Narcisse': '46', 'Kayla Santosuosso': '47', 'Inna Vernikov': '48',
        'Kamillah M. Hanks': '49', 'David Carr': '50', 'Frank Morano': '51',
      },
    },
  },
];
