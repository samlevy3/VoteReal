import { describe, expect, it } from 'vitest';
import { Http } from '../src/http.ts';
import { legistarAdapter, pickFinalAction } from '../src/legistar.ts';
import { fakeFetch } from './helpers.ts';

const http = (routes: [string | RegExp, unknown][], calls?: string[]) => new Http({ fetch: fakeFetch(routes, calls), minIntervalMs: 0 });

const seattle = {
  client: 'seattle',
  bodyName: 'City Council',
  matterTypes: ['Council Bill (CB)', 'Resolution (Res)'],
  typeLabels: { 'Council Bill (CB)': 'Council Bill' },
};

const matter = {
  MatterId: 16001,
  MatterGuid: 'ABC-123',
  MatterFile: 'CB 120999',
  MatterName: null,
  MatterTitle: 'AN ORDINANCE relating to sidewalk repair; amending Section 15.72 of the Seattle Municipal Code.',
  MatterTypeName: 'Council Bill (CB)',
  MatterStatusName: 'Passed',
  MatterIntroDate: '2026-10-06T00:00:00',
  MatterLastModifiedUtc: '2026-12-02T18:00:00.123',
};

const histories = [
  { MatterHistoryId: 1, MatterHistoryActionDate: '2026-11-12T00:00:00', MatterHistoryActionName: 'pass', MatterHistoryActionBodyName: 'Transportation Committee', MatterHistoryPassedFlag: 1, MatterHistoryRollCallFlag: 1 },
  { MatterHistoryId: 2, MatterHistoryActionDate: '2026-12-01T00:00:00', MatterHistoryActionName: 'passed', MatterHistoryActionBodyName: 'City Council', MatterHistoryPassedFlag: 1, MatterHistoryRollCallFlag: 1 },
  { MatterHistoryId: 3, MatterHistoryActionDate: '2026-12-04T00:00:00', MatterHistoryActionName: 'Signed', MatterHistoryActionBodyName: 'Mayor', MatterHistoryPassedFlag: null, MatterHistoryRollCallFlag: 0 },
];

const routes: [string | RegExp, unknown][] = [
  ['/bodies', [{ BodyId: 138, BodyName: 'City Council' }]],
  ['/officerecords', [
    { OfficeRecordPersonId: 501, OfficeRecordFullName: 'Alex Rivera', OfficeRecordTitle: 'Council President', OfficeRecordEmail: null },
    { OfficeRecordPersonId: 502, OfficeRecordFullName: 'Bo Chen', OfficeRecordTitle: 'Councilmember', OfficeRecordEmail: 'bo@seattle.gov' },
  ]],
  ['/persons/501', { PersonId: 501, PersonFullName: 'Alex Rivera', PersonEmail: 'alex@seattle.gov', PersonWWW: 'https://seattle.gov/council/rivera' }],
  ['/persons/502', { PersonId: 502, PersonFullName: 'Bo Chen', PersonEmail: null, PersonWWW: null }],
  ['/matters/16001/histories', histories],
  ['/matters/16001/sponsors', [{ MatterSponsorName: 'Bo Chen', MatterSponsorSequence: 1 }, { MatterSponsorName: 'Alex Rivera', MatterSponsorSequence: 0 }]],
  ['/matters/16001/attachments', [{ MatterAttachmentName: 'Summary and Fiscal Note', MatterAttachmentHyperlink: 'https://legistar2.granicus.com/seattle/x.pdf' }]],
  ['/eventitems/2/votes', [
    { VotePersonId: 501, VotePersonName: 'Alex Rivera', VoteValueName: 'In Favor' },
    { VotePersonId: 502, VotePersonName: 'Bo Chen', VoteValueName: 'Opposed' },
    { VotePersonId: 503, VotePersonName: 'Cy Patel', VoteValueName: 'Excused' },
  ]],
  ['/matters/16001', matter],
  [/\/matters\?/, [
    matter,
    { ...matter, MatterId: 16002, MatterTitle: 'A RESOLUTION recognizing Hispanic Heritage Month.' },
  ]],
];

describe('legistar adapter', () => {
  it('reads the current roster with contact details', async () => {
    const a = legistarAdapter(seattle, http(routes));
    expect(await a.members()).toEqual([
      { externalId: '501', name: 'Alex Rivera', title: 'Council President', email: 'alex@seattle.gov', website: 'https://seattle.gov/council/rivera', active: true },
      { externalId: '502', name: 'Bo Chen', title: 'Councilmember', email: 'bo@seattle.gov', website: null, active: true },
    ]);
  });

  it('lists matters with an OData filter and drops ceremonial items', async () => {
    const calls: string[] = [];
    const a = legistarAdapter(seattle, http(routes, calls));
    const l = await a.listBills(new Date('2026-12-01T00:00:00Z'));
    expect(l).toEqual([{ externalId: '16001', hash: '2026-12-02T18:00:00.123|Passed' }]);
    expect(calls[0]).toContain("MatterLastModifiedUtc ge datetime'2026-12-01T00:00:00' and (MatterTypeName eq 'Council Bill (CB)' or MatterTypeName eq 'Resolution (Res)')");
  });

  it('builds a decided bill from the final full-council roll call', async () => {
    const b = await legistarAdapter(seattle, http(routes)).bill('16001');
    expect(b).toMatchObject({
      fileNumber: 'CB 120999',
      billType: 'Council Bill',
      outcome: 'passed',
      decidedOn: '2026-12-01',
      introducedOn: '2026-10-06',
      sourceUrl: 'https://seattle.legistar.com/LegislationDetail.aspx?ID=16001&GUID=ABC-123',
      sponsors: ['Alex Rivera', 'Bo Chen'],
      documents: [{ label: 'Summary and Fiscal Note', url: 'https://legistar2.granicus.com/seattle/x.pdf' }],
      votes: [
        { memberExternalId: '501', memberName: 'Alex Rivera', vote: 'yes' },
        { memberExternalId: '502', memberName: 'Bo Chen', vote: 'no' },
        { memberExternalId: '503', memberName: 'Cy Patel', vote: 'excused' },
      ],
    });
    expect(b!.title.startsWith('An ordinance relating to sidewalk repair')).toBe(true);
  });

  it('treats a bill with only committee action as upcoming', async () => {
    const b = await legistarAdapter(seattle, http([
      ['/matters/16001/histories', [histories[0]]],
      ['/matters/16001/', []],
      ['/matters/16001', { ...matter, MatterStatusName: 'In Committee' }],
    ])).bill('16001');
    expect(b).toMatchObject({ outcome: null, decidedOn: null, votes: [], dead: false });
  });

  it('marks withdrawn bills as dead', async () => {
    const b = await legistarAdapter(seattle, http([
      ['/matters/16001/', []],
      ['/matters/16001', { ...matter, MatterStatusName: 'Withdrawn' }],
    ])).bill('16001');
    expect(b?.dead).toBe(true);
  });
});

describe('pickFinalAction', () => {
  const h = (id: number, date: string, name: string, body: string, passed: number | null) => ({
    MatterHistoryId: id, MatterHistoryActionDate: date, MatterHistoryActionName: name,
    MatterHistoryActionBodyName: body, MatterHistoryPassedFlag: passed, MatterHistoryRollCallFlag: 1,
  });

  it('skips San Francisco first readings and picks final passage', () => {
    const sf = [
      h(10, '2026-11-04', 'PASSED ON FIRST READING', 'Board of Supervisors', 1),
      h(11, '2026-11-18', 'FINALLY PASSED', 'Board of Supervisors', 1),
    ];
    expect(pickFinalAction(sf, 'Board of Supervisors')?.MatterHistoryId).toBe(11);
    expect(pickFinalAction(sf.slice(0, 1), 'Board of Supervisors')).toBeNull();
  });

  it('records failures', () => {
    const r = pickFinalAction([h(20, '2026-11-04', 'FAILED', 'Board of Supervisors', 0)], 'Board of Supervisors');
    expect(r?.MatterHistoryPassedFlag).toBe(0);
  });

  it('ignores amendments and committee votes', () => {
    expect(pickFinalAction([
      h(30, '2026-11-04', 'amended', 'City Council', 1),
      h(31, '2026-11-04', 'pass', 'Finance Committee', 1),
    ], 'City Council')).toBeNull();
  });
});

describe('Legistar requests', () => {
  it('send the name Granicus requires', async () => {
    const real = globalThis.fetch;
    let sent = '';
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      sent = new Headers(init?.headers).get('user-agent') ?? '';
      return new Response('[]');
    }) as typeof fetch;
    try {
      await legistarAdapter(seattle).listBills(new Date());
    } finally {
      globalThis.fetch = real;
    }
    expect(sent).toBe('GovMeetingsLegistarAPI');
  });
});

describe('what live Seattle and New York data taught us', () => {
  const act = (name: string, passed = 1) => [{ MatterHistoryId: 9, MatterHistoryActionDate: '2026-12-15T00:00:00', MatterHistoryActionName: name, MatterHistoryActionBodyName: 'City Council', MatterHistoryPassedFlag: passed, MatterHistoryRollCallFlag: 0 }];
  it('counts passage as amended as final, but not an amendment', () => {
    for (const n of ['passed as amended', 'adopted as amended', 'Approved by Council', 'Approved, by Council']) expect(pickFinalAction(act(n), 'City Council')).not.toBeNull();
    for (const n of ['amended', 'amendment adopted', 'Disapproved by Council']) expect(pickFinalAction(act(n), 'City Council')).toBeNull();
  });

  it('skips unheard bills and single-lot items, and people who do not vote', async () => {
    const m = (MatterId: number, MatterStatusName: string, MatterName: string) => ({ ...matter, MatterId, MatterStatusName, MatterName });
    const a = legistarAdapter(
      { ...seattle, skipStatuses: /^committee$/i, skipTitles: /^(LU|M) \d+\b/, nonVotingTitles: /public advocate/i },
      http([
        ['/matters', [m(1, 'Committee', 'A'), m(2, 'Laid Over in Committee', 'B'), m(3, 'Adopted', 'LU 169 - Block 1, Lot 2')]],
        ['/bodies', [{ BodyId: 1, BodyName: 'City Council' }]],
        ['/officerecords', [
          { OfficeRecordPersonId: 1, OfficeRecordFullName: 'Ann  Lee ', OfficeRecordTitle: 'Mayor' },
          { OfficeRecordPersonId: 2, OfficeRecordFullName: 'Bo Ray', OfficeRecordTitle: 'Public Advocate' },
        ]],
        [/persons/, null],
      ]),
    );
    expect((await a.listBills(new Date())).map((b) => b.externalId)).toEqual(['2']);
    expect((await a.members())?.map((x) => [x.name, x.title])).toEqual([['Ann Lee', null]]);
  });
});
