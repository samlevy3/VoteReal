import { describe, expect, it } from 'vitest';
import { cleanStatus, cleanSummary, councilPeriod, dcLimsAdapter, pickFinalAction } from '../src/dclims.ts';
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

describe('dc lims: real detail shape', () => {
  const roll = (result: string, votes: [string, string][]) => ({
    voteType: 'Roll Call', voteResult: result, votes: votes.map(([councilMember, vote]) => ({ councilMember, vote })),
  });
  const realDetails = {
    subCategory: 'Permanent Bill',
    introductionDate: '2025-05-22T00:00:00',
    introducers: [{ memberName: 'Mendelson, Phil' }],
    coIntroducers: null,
    coSponsors: null,
    committeesReferredTo: ['Business and Economic Development'],
    committeeReReferral: [{ committeeName: ['Committee of the Whole'] }],
    status: 'Under Council Review',
    legislationDocument: 'https://lims.dccouncil.gov/downloads/LIMS/57779/Introduction/B26-0259-Introduction.pdf?Id=212149',
    additionalInformation: 'BILL SUMMARY - As introduced, Bill 26-259 would create a new medical cannabis retailer craft preparation endorsement.',
    committeeMarkup: [{ committeePrint: 'https://lims.dccouncil.gov/downloads/LIMS/57779/Committee_Print/B26-0259-Committee_Print2.pdf', committeeReport: null }],
    actions: [
      { action: 'First Reading ', actionDate: '2026-12-01T00:00:00', attachmentType: 'Engrossment', attachment: 'https://lims.dccouncil.gov/x/Engrossment1.pdf', voteDetails: roll('Approved', [['Anita Bonds', 'Yes']]) },
      { action: 'Final Reading', actionDate: '2026-12-16T00:00:00', attachmentType: 'Enrollment', attachment: 'https://lims.dccouncil.gov/x/Enrollment1.pdf', voteDetails: roll('Approved', [['Anita Bonds', 'Yes'], ['Charles Allen', 'No']]) },
      // An amendment vote recorded after the final reading on the same day must not be taken as the bill's vote.
      { action: 'Amendment (Nadeau)', actionDate: '2026-12-16T00:00:00', attachmentType: '', attachment: null, voteDetails: roll('Passed', [['Anita Bonds', 'No'], ['Charles Allen', 'Yes']]) },
    ],
  };
  const listing = [{
    legislationNumber: 'B26-0259', title: 'Medical Cannabis Omnibus Amendment Act of 2026', lawNumber: null,
    legislationHistory: [{ actionDate: 'Dec 16, 2026', actionDescription: 'Final Reading, CC ', downloadURL: null }],
  }];

  it('takes the final reading, not a later amendment vote', async () => {
    const a = dcLimsAdapter({ apiKey: 'k', now: () => new Date('2026-12-21') }, new Http({ fetch: fakeFetch([['/BulkData/1/26', listing], ['/LegislationDetails/B26-0259', realDetails]]), minIntervalMs: 0 }));
    await a.listBills(new Date('2026-11-01'));
    const b = await a.bill('B26-0259');
    expect(b?.votes.map((v) => v.vote)).toEqual(['yes', 'no']);
    expect(b).toMatchObject({
      outcome: 'passed',
      decidedOn: '2026-12-16',
      introducedOn: '2025-05-22',
      billType: 'Permanent Bill',
      status: 'Final Reading',
      sponsors: ['Phil Mendelson'],
      committees: ['Business and Economic Development', 'Committee of the Whole'],
      officialSummary: {
        text: 'As introduced, Bill 26-259 would create a new medical cannabis retailer craft preparation endorsement.',
        label: 'Council bill summary',
        url: 'https://lims.dccouncil.gov/Legislation/B26-0259',
      },
    });
    // Latest text version first.
    expect(b?.textDocs?.map((d) => d.url)).toEqual([
      'https://lims.dccouncil.gov/x/Enrollment1.pdf',
      'https://lims.dccouncil.gov/x/Engrossment1.pdf',
      'https://lims.dccouncil.gov/downloads/LIMS/57779/Committee_Print/B26-0259-Committee_Print2.pdf',
    ]);
  });

  it('does not decide a bill on a first reading or amendment alone', () => {
    expect(pickFinalAction(realDetails.actions.filter((a) => a.action !== 'Final Reading'), 'Permanent Bill')).toBeUndefined();
  });

  it('accepts a single unlabeled vote for emergency bills', () => {
    const one = [{ action: 'Approved', actionDate: '2026-12-01T00:00:00', attachment: null, voteDetails: roll('Approved', [['A', 'Yes']]) }];
    expect(pickFinalAction(one, 'Emergency Bill')?.action).toBe('Approved');
    expect(pickFinalAction(one, 'Permanent Bill')).toBeUndefined();
  });

  it('cleans the council summary prefix', () => {
    expect(cleanSummary('BILL SUMMARY - As introduced, Bill 26-90 would create a Neighborhood Management Authority.')).toBe(
      'As introduced, Bill 26-90 would create a Neighborhood Management Authority.',
    );
    expect(cleanSummary(null)).toBeNull();
  });
});

describe('dc lims: upcoming votes', () => {
  it('flags bills that passed first reading but not final reading', async () => {
    const { stageOf } = await import('../src/dclims.ts');
    const first = [{ action: 'First Reading', actionDate: '2026-12-01T00:00:00', attachment: null, voteDetails: { voteResult: 'Approved', votes: [] } }];
    expect(stageOf(first, false, false)?.label).toMatch(/final vote expected/);
    expect(stageOf(first, true, false)).toBeNull();
    expect(stageOf([], false, false)).toBeNull();
  });

  it('finds bill numbers in agenda text in canonical form', async () => {
    const { billNumbersIn } = await import('../src/dclims.ts');
    expect(billNumbersIn('Final reading: B26-0412, B 26-12 and B26-0412 again; PR26-0099 is a resolution')).toEqual(['B26-0412', 'B26-0012']);
  });

  it('reads upcoming agendas and ignores past ones', async () => {
    const agendas = [
      { legislationNumber: 'AG26-0040', title: 'FORTIETH LEGISLATIVE MEETING', introductionDate: 'Jan 06, 2027', lawNumber: null, legislationHistory: [{ actionDate: 'Jan 06, 2027', actionDescription: null, downloadURL: 'https://x/ag40.pdf' }] },
      { legislationNumber: 'AG26-0036', title: 'OLD', introductionDate: 'Sep 22, 2026', lawNumber: null, legislationHistory: [{ actionDate: 'Sep 22, 2026', actionDescription: null, downloadURL: 'https://x/ag36.pdf' }] },
    ];
    const extracted: string[] = [];
    const a = dcLimsAdapter(
      { apiKey: 'k', now: () => new Date('2026-12-21'), extract: async (u) => (extracted.push(u), { text: 'Final reading on B26-0259 and B26-0090' }) },
      new Http({ fetch: fakeFetch([['/BulkData/26/26', agendas]]), minIntervalMs: 0 }),
    );
    const entries = await a.agenda!(new Date('2026-12-21T12:00:00Z'));
    expect(extracted).toEqual(['https://x/ag40.pdf']);
    expect(entries.map((e) => [e.externalId, e.date])).toEqual([['B26-0259', '2027-01-06'], ['B26-0090', '2027-01-06']]);
    expect(entries[0]!.label).toBe('On the Jan 6 legislative meeting agenda');
  });
});
