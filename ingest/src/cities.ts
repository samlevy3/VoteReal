import { dcLimsAdapter } from './dclims.ts';
import { Http } from './http.ts';
import { legistarAdapter } from './legistar.ts';
import type { SourceAdapter } from './types.ts';

export interface City {
  id: string; // matches public.jurisdictions.id
  name: string;
  adapter: () => SourceAdapter;
  /** Env vars this city needs; the city is skipped (with a warning) if any are missing. */
  requires?: string[];
}

export const CITIES: City[] = [
  {
    id: 'seattle',
    name: 'Seattle',
    adapter: () =>
      legistarAdapter(
        {
          client: 'seattle',
          bodyName: 'City Council',
          matterTypes: ['Council Bill (CB)', 'Resolution (Res)'],
          typeLabels: { 'Council Bill (CB)': 'Council Bill', 'Resolution (Res)': 'Resolution' },
          summaryDocPattern: /summary (and|&) fiscal note/i,
          summaryLabel: 'Council staff summary',
          textDocPattern: /^(cb|res|ord)\b|ordinance|resolution|legislation/i,
        },
        new Http(),
      ),
  },
  {
    id: 'sf',
    name: 'San Francisco',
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
        new Http(),
      ),
  },
  {
    id: 'dc',
    name: 'DC',
    requires: ['DC_LIMS_API_KEY'],
    adapter: () => dcLimsAdapter({ apiKey: process.env.DC_LIMS_API_KEY! }, new Http({ minIntervalMs: 250 })),
  },
];
