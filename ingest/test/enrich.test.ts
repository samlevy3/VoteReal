import { describe, expect, it } from 'vitest';
import {
  buildRequest, hasEnoughText, inputFor, inputHash, parseAiOutput, parseImpacts, parseRecord, parseTradeoffs, runEnrichment,
  type BatchClient, type EnrichCandidate, type EnrichStore, type PendingBatch,
} from '../src/enrich.ts';

const cand = (id: string, over: Partial<EnrichCandidate> = {}): EnrichCandidate => ({
  id, jurisdictionName: 'Washington, DC', bodyName: 'Council of the District of Columbia', fileNumber: `B26-${id}`,
  billType: 'Permanent Bill', title: `Bill ${id} Act`, officialTitle: `Bill ${id} Act`, committees: ['Housing'],
  officialSummary: 'As introduced, this bill would require landlords to give tenants 90 days notice before a rent increase above 5 percent.',
  text: null, recordText: null, aiInputHash: null, ...over,
});

const toolUse = (input: Record<string, unknown>) => [{ type: 'tool_use', name: 'record_bill_summary', input }];
const good = {
  one_liner: 'Requires 90 days notice before large rent increases.',
  bullets: ['Landlords must give 90 days notice.', 'Applies to increases above 5 percent.'],
  who_it_affects: 'Renters and landlords in DC.',
  yes_means: 'Tenants get more notice of big rent increases.',
  no_means: 'Current notice rules stay in place.',
  subjects: ['housing', 'not_a_subject'],
  routine: false,
  confidence: 'high',
};

describe('AI output parsing', () => {
  it('keeps valid fields and drops unknown subjects', () => {
    const r = parseAiOutput(toolUse(good));
    expect(r?.subjects).toEqual(['housing']);
    expect(r?.summary?.bullets).toHaveLength(2);
  });

  it('drops the summary when the model reports low confidence but keeps tags', () => {
    expect(parseAiOutput(toolUse({ ...good, confidence: 'low' }))).toEqual({ summary: null, subjects: ['housing'], subtopics: [], impacts: [], routine: false, tradeoffs: null, record: null });
  });

  it('keeps subtopics only under chosen subjects', () => {
    const r = parseAiOutput(
      toolUse({ ...good, subtopics: ['rent_tenants', 'transit', 'made_up'] }),
    );
    expect(r?.subtopics).toEqual(['rent_tenants']); // transit's subject (transportation) wasn't chosen
  });

  it('rejects missing or malformed output', () => {
    expect(parseAiOutput([{ type: 'text', text: 'hi' }])).toBeNull();
    expect(parseAiOutput(toolUse({ subjects: [], confidence: 'high' }))).toBeNull();
  });

  it('reads the routine flag, leaving it unset when missing', () => {
    expect(parseAiOutput(toolUse({ ...good, routine: true }))?.routine).toBe(true);
    const { routine: _r, ...noRoutine } = good;
    expect(parseAiOutput(toolUse(noRoutine))?.routine).toBeNull();
  });

  it('truncates overly long fields', () => {
    const r = parseAiOutput(toolUse({ ...good, one_liner: 'word '.repeat(200) }));
    expect(r!.summary!.one_liner.length).toBeLessThanOrEqual(320);
  });
});

describe('AI requests', () => {
  it('needs official text before summarizing', () => {
    expect(hasEnoughText(cand('1'))).toBe(true);
    expect(hasEnoughText(cand('2', { officialSummary: null, text: 'short' }))).toBe(false);
  });

  it('builds a forced tool call on Haiku with the official text', () => {
    const r = buildRequest(cand('1', { text: 'SECTION 1. ' + 'x'.repeat(500) }));
    expect(r.custom_id).toBe('1');
    expect(r.params.model).toBe('claude-haiku-5-5');
    expect(r.params.tool_choice).toEqual({ type: 'tool', name: 'record_bill_summary' });
    expect(JSON.stringify(r.params.messages)).toContain('Official summary published by the city');
  });

  it('changes the hash when the input changes', () => {
    expect(inputHash(cand('1'))).not.toEqual(inputHash(cand('1', { officialSummary: 'Different summary text '.repeat(10) })));
  });
});

class FakeStore implements EnrichStore {
  batches: (PendingBatch & { status: string })[] = [];
  saved = new Map<string, unknown>();
  constructor(public cands: EnrichCandidate[]) {}
  async pendingBatches() { return this.batches.filter((b) => b.status === 'submitted'); }
  async recordBatch(id: string, billIds: string[], inputHashes: string[]) { this.batches.push({ id, billIds, inputHashes, status: 'submitted' }); }
  async finishBatch(id: string, status: string) { this.batches.find((b) => b.id === id)!.status = status; }
  async enrichCandidates() { return this.cands; }
  async saveAi(id: string, r: { inputHash: string }) {
    this.saved.set(id, r);
    const c = this.cands.find((x) => x.id === id);
    if (c) c.aiInputHash = r.inputHash;
  }
}

function fakeClient(endAfterPolls = 0): BatchClient & { created: string[][] } {
  let polls = 0;
  const reqs = new Map<string, string[]>();
  const created: string[][] = [];
  return {
    created,
    async create(requests) {
      const id = `batch_${created.length + 1}`;
      created.push(requests.map((r) => r.custom_id));
      reqs.set(id, requests.map((r) => r.custom_id));
      return id;
    },
    async status() { return polls++ >= endAfterPolls ? 'ended' : 'in_progress'; },
    async *results(id) {
      for (const cid of reqs.get(id) ?? []) {
        yield cid === 'bad'
          ? { custom_id: cid, result: { type: 'errored' } }
          : { custom_id: cid, result: { type: 'succeeded', message: { content: toolUse(good) } } };
      }
    },
  };
}

describe('runEnrichment', () => {
  it('submits only bills with enough text, waits, and saves results', async () => {
    const store = new FakeStore([cand('1'), cand('2', { officialSummary: null }), cand('bad')]);
    const client = fakeClient(0);
    const r = await runEnrichment({ store, client, waitMs: 1000, pollMs: 1, log: () => {} });
    expect(client.created).toEqual([['1', 'bad']]);
    expect(r).toMatchObject({ submitted: 2, saved: 1, collected: 1 });
    expect([...store.saved.keys()]).toEqual(['1']);
  });

  it('does not resubmit unchanged bills, and picks up unfinished batches on a later run', async () => {
    const store = new FakeStore([cand('1')]);
    const client = fakeClient(5); // still running after the wait
    const first = await runEnrichment({ store, client, waitMs: 0, log: () => {} });
    expect(first).toMatchObject({ submitted: 1, saved: 0 });

    const second = await runEnrichment({ store, client, waitMs: 0, log: () => {} }); // batch still in flight: no resubmit
    expect(second.submitted).toBe(0);
    expect(client.created).toHaveLength(1);

    for (let i = 0; i < 5; i++) await client.status('x'); // let it finish
    const third = await runEnrichment({ store, client, waitMs: 0, log: () => {} });
    expect(third).toMatchObject({ collected: 1, saved: 1, submitted: 0 });
    expect((await runEnrichment({ store, client, waitMs: 0, log: () => {} })).submitted).toBe(0);
  });
});

describe('impacts', () => {
  const text = 'A landlord shall give each ten-\nant 90 days notice. A 3% tax applies to individuals with income above $400,000.';
  it('needs a real quote that names the group', () => {
    const t = (group: string, quote: string) => parseImpacts([{ group, quote }], text);
    expect(t('renters', 'give each tenant 90 days notice')).toEqual(['renters']); // survives a line-break hyphen
    expect(t('low_income', 'individuals with income above $400,000')).toEqual([]); // real quote, wrong group
    expect(t('low_income', 'helps low-income residents pay rent')).toEqual([]); // made-up quote
    expect(t('aliens', 'give each tenant 90 days notice')).toEqual([]);
    expect(parseImpacts(['renters'], text)).toEqual([]);
    expect(parseImpacts([{ group: 'renters', quote: 'rental vehicles' }], 'Rental vehicles are taxed.', 'Car Sharing Rental Vehicle Sales Tax Act')).toEqual([]);
    // The title naming the group is evidence enough, even if the quote is loose.
    expect(parseImpacts([{ group: 'workers', quote: 'injured people' }], text, "Workers' Compensation Amendment Act")).toEqual(['workers']);
    expect(parseImpacts([{ group: 'homeowners', quote: 'investment income' }], text, 'Wealth Proceeds Tax Amendment Act')).toEqual([]);
  });
});

describe('for and against', () => {
  const report =
    'POSITION OF THE EXECUTIVE The Department of Housing and Community Development testified in support. ' +
    'SUMMARY OF TESTIMONY The DC Tenants Union supported the bill. The Apartment and Office Building Association of Metropolitan Washington opposed it.';

  it('keeps tradeoffs balanced by trimming the longer side', () => {
    expect(parseTradeoffs({ does: ['A', 'B', 'C'], costs: ['X', 'Y'] })).toEqual({ does: ['A', 'B'], costs: ['X', 'Y'] });
    expect(parseTradeoffs({ does: ['A'], costs: [] })).toBeNull();
    expect(parseTradeoffs(undefined)).toBeNull();
    // Filler goes, then the sides are evened up; a real dollar figure stays.
    expect(parseTradeoffs({ does: ['A', 'B'], costs: ['The authority expires after 225 days.', 'Costs $1 million, per the fiscal impact statement.'] }))
      .toEqual({ does: ['A'], costs: ['Costs $1 million, per the fiscal impact statement.'] });
  });

  const w = (kind: string, name: string, organization: string, stance: string, reason = 'A reason.') => ({ kind, name, organization, stance, reason });
  const long = report + ' Ana Ruiz, DC Tenants Union, testified in support. Bo Lee, public witness, testified in support. Cy Day, public witness, opposed it. Dee Fox, Apartment and Office Building Association of Metropolitan Washington, testified in opposition.';

  it('names organizations, only counts residents, and drops anyone the report does not name', () => {
    const r = parseRecord(
      {
        executive: { stance: 'support', summary: 'The housing department supported the bill.' },
        witnesses: [
          w('organization', 'Ana Ruiz', 'DC Tenants Union', 'support'),
          w('organization', 'Ana Ruiz', 'DC Tenants Union', 'support'), // duplicate
          w('resident', 'Bo Lee', '', 'support'),
          w('organization', 'Zed Quill', 'Greater Housing Coalition', 'support'), // invented
          w('organization', 'Dee Fox', 'Apartment and Office Building Association of Metropolitan Washington', 'oppose'),
          w('resident', 'Cy Day', '', 'unclear'),
        ],
      },
      long,
    )!;
    expect(r.support.map((p) => p.who)).toEqual(['DC Tenants Union']);
    expect(r.oppose).toHaveLength(1);
    expect(r.totals).toEqual({ support: 2, oppose: 1, mixed: 0 });
    expect(r.residents).toEqual({ support: 1, oppose: 0, mixed: 0 });
    expect(JSON.stringify(r)).not.toMatch(/Bo Lee|Ana Ruiz|Cy Day/);
  });

  it('counts everyone even when only six are listed', () => {
    const orgs = Array.from({ length: 9 }, (_, i) => `Group${i}x`);
    const text = orgs.map((o, i) => `Person${i}x, ${o}, testified in support.`).join(' ');
    const r = parseRecord({ executive: { stance: 'not_stated' }, witnesses: orgs.map((o, i) => w('organization', `Person${i}x`, o, 'support')) }, text)!;
    expect(r.support).toHaveLength(6);
    expect(r.totals.support).toBe(9);
  });

  it('requires a record when there is a report, and never invents one without', () => {
    const tool = (c: EnrichCandidate) => (buildRequest(c).params.tools[0] as { input_schema: { required: readonly string[] } }).input_schema.required;
    expect(tool(cand('1'))).not.toContain('record');
    expect(tool(cand('1', { recordText: report }))).toContain('record');
    const content = [{ type: 'tool_use', name: 'record_bill_summary', input: { ...goodInput(), record: { executive: { stance: 'support' }, witnesses: [] } } }];
    expect(parseAiOutput(content, null)?.record).toBeNull();
    expect(parseAiOutput(content, report)?.record?.executive.stance).toBe('support');
    expect(parseRecord({ executive: { stance: 'not_stated' }, witnesses: [w('organization', 'Nobody Real', 'Invented Group', 'support')] }, report)).toBeNull();
  });

  it('shows no tradeoffs when the model was unsure about the bill', () => {
    const content = [{ type: 'tool_use', name: 'record_bill_summary', input: { ...goodInput(), confidence: 'low' } }];
    expect(parseAiOutput(content)?.tradeoffs).toBeNull();
  });

  it('sends the hearing record to the model and re-summarizes when it changes', () => {
    const base = cand('9', { text: 'Bill text. '.repeat(50) });
    const withRecord = { ...base, recordText: report };
    expect(inputFor(withRecord)).toContain('Committee report excerpt (the official hearing record):');
    expect(inputHash(withRecord)).not.toBe(inputHash(base));
  });
});

function goodInput() {
  return {
    one_liner: 'Requires notice before rent increases.',
    bullets: ['Landlords must give 90 days notice.'],
    who_it_affects: 'Tenants and landlords.',
    yes_means: 'Notice becomes required.',
    no_means: 'Current notice rules stay.',
    subjects: ['housing'],
    subtopics: ['rent_tenants'],
    impacts: [{ group: 'renters', quote: 'give tenants 90 days notice' }],
    routine: false,
    tradeoffs: { does: ['Gives renters more warning.'], costs: ['Adds a step for landlords.'] },
    confidence: 'high',
  };
}
