import { describe, expect, it } from 'vitest';
import { cleanStatus, councilPeriod, dcLimsAdapter } from '../src/dclims.ts';
import { Http } from '../src/http.ts';
import { fakeFetch } from './helpers.ts';

const listing = [
  {
    legislationNumber: 'B26-0412',
    title: 'Safer Streets Amendment Act of 2026',
    lawNumber: null,
    legislationHistory: [
      { actionDate: 'Sep 15, 2026', actionDescription: 'B26-0412 Introduced by Councilmember Nadeau', downloadURL: 'downloads/LIMS/1/Introduction/B26-0412-Introduction.pdf' },
      { actionDate: 'Dec 2, 2026', actionDescription: 'Approved on Final Reading', downloadURL: null },
    ],
  },
  {
    legislationNumber: 'B26-0100',
    title: 'Old Bill Act of 2025',
    lawNumber: null,
    legislationHistory: [{ actionDate: 'Feb 1, 2025', actionDescription: 'Introduced', downloadURL: null }],
  },
  {
    legislationNumber: 'B26-0500',
    title: 'Tenant Help Amendment Act of 2026',
    lawNumber: null,
    legislationHistory: [{ actionDate: 'Nov 30, 2026', actionDescription: 'Introduced', downloadURL: null }],
  },
];

const details = {
  introducers: [{ memberName: 'Brianne K. Nadeau' }],
  coIntroducers: [{ memberName: 'Charles Allen' }],
  coSponsors: null,
  actions: [
    { action: 'Approved on First Reading', actionDate: '2026-11-18T00:00:00', attachment: null, voteDetails: { voteResult: 'Approved', votes: [{ councilMember: 'Charles Allen', vote: 'Yes' }] } },
    {
      action: 'Approved on Final Reading', actionDate: '2026-12-02T00:00:00', attachment: null,
      voteDetails: {
        voteResult: 'Approved',
        votes: [
          { councilMember: 'Charles Allen', vote: 'Yes' },
          { councilMember: 'Brianne K. Nadeau', vote: 'Yes' },
          { councilMember: 'Robert C. White, Jr.', vote: 'No' },
          { councilMember: 'Janeese Lewis George', vote: 'Absent' },
          { councilMember: 'Kenyan R. McDuffie', vote: 'Recused' },
        ],
      },
    },
  ],
};

describe('dc lims adapter', () => {
  it('cleans status text copied from the LIMS page', () => {
    expect(cleanStatus('Public Hearing on B26-0090 View Public Hearing Record')).toBe('Public Hearing on B26-0090');
    expect(cleanStatus('Final Reading, CC ')).toBe('Final Reading');
    expect(cleanStatus('Returned from Mayor')).toBe('Returned from Mayor');
  });

  it('computes council periods', () => {
    expect(councilPeriod(new Date('2026-12-21'))).toBe(26);
    expect(councilPeriod(new Date('2027-01-02'))).toBe(27);
  });

  it('lists bills from bulk data with the API key, filtered by recent activity', async () => {
    const calls: string[] = [];
    let auth = '';
    const base = fakeFetch([['/BulkData/1/26', listing]], calls);
    const f = (async (u: any, init?: RequestInit) => {
      auth = (init?.headers as Record<string, string>).Authorization ?? '';
      return base(u, init);
    }) as typeof fetch;
    const a = dcLimsAdapter({ apiKey: 'k123', now: () => new Date('2026-12-21') }, new Http({ fetch: f, minIntervalMs: 0 }));
    const l = await a.listBills(new Date('2026-11-01'));
    expect(l.map((x) => x.externalId)).toEqual(['B26-0412', 'B26-0500']);
    expect(calls).toEqual(['POST https://lims.dccouncil.gov/api/v2/PublicData/BulkData/1/26']);
    expect(auth).toBe('k123');
    expect(await a.members()).toBeNull();
  });

  it('uses the final-reading roll call, not the first reading', async () => {
    const a = dcLimsAdapter(
      { apiKey: 'k', now: () => new Date('2026-12-21') },
      new Http({ fetch: fakeFetch([['/BulkData/1/26', listing], ['/LegislationDetails/B26-0412', details]]), minIntervalMs: 0 }),
    );
    await a.listBills(new Date('2026-11-01'));
    const b = await a.bill('B26-0412');
    expect(b).toMatchObject({
      title: 'Safer Streets Amendment Act of 2026',
      outcome: 'passed',
      decidedOn: '2026-12-02',
      introducedOn: '2026-09-15',
      sourceUrl: 'https://lims.dccouncil.gov/Legislation/B26-0412',
      sponsors: ['Brianne K. Nadeau', 'Charles Allen'],
      documents: [{ label: 'B26-0412 Introduced by Councilmember Nadeau', url: 'https://lims.dccouncil.gov/downloads/LIMS/1/Introduction/B26-0412-Introduction.pdf' }],
    });
    expect(b!.votes.map((v) => [v.memberExternalId, v.vote])).toEqual([
      ['charles-allen', 'yes'],
      ['brianne-k-nadeau', 'yes'],
      ['robert-c-white-jr', 'no'],
      ['janeese-lewis-george', 'absent'],
      ['kenyan-r-mcduffie', 'abstain'],
    ]);
  });

  it('treats a bill without a final vote as upcoming', async () => {
    const a = dcLimsAdapter(
      { apiKey: 'k', now: () => new Date('2026-12-21') },
      new Http({ fetch: fakeFetch([['/BulkData/1/26', listing], ['/LegislationDetails/B26-0500', { introducers: [], actions: [] }]]), minIntervalMs: 0 }),
    );
    await a.listBills(new Date('2026-11-01'));
    expect(await a.bill('B26-0500')).toMatchObject({ outcome: null, decidedOn: null, votes: [], dead: false });
  });
});
