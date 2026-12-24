import { describe, expect, it } from 'vitest';
import {
  buildRequest, hasEnoughText, inputHash, parseAiOutput, runEnrichment,
  type BatchClient, type EnrichCandidate, type EnrichStore, type PendingBatch,
} from '../src/enrich.ts';

const cand = (id: string, over: Partial<EnrichCandidate> = {}): EnrichCandidate => ({
  id, jurisdictionName: 'Washington, DC', bodyName: 'Council of the District of Columbia', fileNumber: `B26-${id}`,
  billType: 'Permanent Bill', title: `Bill ${id} Act`, officialTitle: `Bill ${id} Act`, committees: ['Housing'],
  officialSummary: 'As introduced, this bill would require landlords to give tenants 90 days notice before a rent increase above 5 percent.',
  text: null, aiInputHash: null, ...over,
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
    expect(parseAiOutput(toolUse({ ...good, confidence: 'low' }))).toEqual({ summary: null, subjects: ['housing'], subtopics: [], impacts: [], routine: false });
  });

  it('keeps subtopics only under chosen subjects, and only known impacts', () => {
    const r = parseAiOutput(
      toolUse({ ...good, subtopics: ['rent_tenants', 'transit', 'made_up'], impacts: ['renters', 'seniors', 'aliens', 'renters', 'drivers', 'workers'] }),
    );
    expect(r?.subtopics).toEqual(['rent_tenants']); // transit's subject (transportation) wasn't chosen
    expect(r?.impacts).toEqual(['renters', 'seniors', 'drivers']); // unknown and duplicate dropped, capped at 3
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
