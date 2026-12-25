// AI enrichment: plain-language summaries and subject tags, generated once per bill version
// with Claude Haiku through the Message Batches API (half price; results arrive within minutes to hours).
import { MAX_RECORD_CHARS, namedIn } from './record.ts';
import { IMPACT_HINTS, IMPACT_IDS, isImpact, isSubtopic, SUBTOPIC_IDS, SUBTOPICS, subtopicParent, type ImpactId, type SubtopicId } from './taxonomy.ts';
import { createHash } from 'node:crypto';

import { isSubject, SUBJECT_IDS, SUBJECTS, type SubjectId } from './subjects.ts';

export const AI_MODEL = 'claude-haiku-5-5';
/** Bump when the prompt or schema changes; every bill is regenerated on the next run. */
export const PROMPT_VERSION = 'v6';
const MAX_TEXT_CHARS = 40_000; // ~10k tokens of bill text, well under the 100k price threshold
const MAX_PER_BATCH = 1_000;

export interface AiSummary {
  one_liner: string;
  bullets: string[];
  who_it_affects: string;
  yes_means: string;
  no_means: string;
}

export type Stance = 'support' | 'oppose' | 'mixed' | 'neutral' | 'not_stated';

/** Who stood where in the official hearing record. Names are verified against the report text. */
export interface AiRecord {
  executive: { stance: Stance; summary: string | null };
  support: { who: string; reason: string }[];
  oppose: { who: string; reason: string }[];
  mixed: { who: string; reason: string }[];
}

/** What the bill would do vs. what it would cost or limit, from the bill text. Same length on both sides. */
export interface AiTradeoffs {
  does: string[];
  costs: string[];
}

export type AiResult = {
  summary: AiSummary | null;
  subjects: SubjectId[];
  subtopics: SubtopicId[];
  impacts: ImpactId[];
  routine: boolean | null;
  record: AiRecord | null;
  tradeoffs: AiTradeoffs | null;
};

export interface EnrichCandidate {
  id: string;
  jurisdictionName: string;
  bodyName: string;
  fileNumber: string;
  billType: string;
  title: string;
  officialTitle: string;
  committees: string[];
  officialSummary: string | null;
  text: string | null;
  /** Hearing record excerpt (committee report), if the bill has one. */
  recordText: string | null;
  aiInputHash: string | null;
}

export interface PendingBatch {
  id: string;
  billIds: string[];
  inputHashes: string[];
}

export interface EnrichStore {
  pendingBatches(): Promise<PendingBatch[]>;
  recordBatch(id: string, billIds: string[], inputHashes: string[], model: string): Promise<void>;
  finishBatch(id: string, status: 'done' | 'failed', error?: string): Promise<void>;
  enrichCandidates(): Promise<EnrichCandidate[]>;
  saveAi(billId: string, r: AiResult & { model: string; inputHash: string }): Promise<void>;
  /** Hearing record texts, to check names in results collected on a later run. */
  recordTexts(billIds: string[]): Promise<Map<string, string>>;
}

/** The slice of the Anthropic batch API we use; easy to fake in tests. */
export interface BatchClient {
  create(requests: { custom_id: string; params: Record<string, unknown> }[]): Promise<string>;
  status(id: string): Promise<'in_progress' | 'canceling' | 'ended'>;
  results(id: string): AsyncIterable<{ custom_id: string; result: { type: string; message?: { content: unknown[] } } }>;
}

const TOOL_NAME = 'record_bill_summary';

const SYSTEM = `You write neutral, plain-language explainers of local legislation for a civic app.
Rules:
- Use only the official text provided. Never add facts, numbers, motives, supporters, opponents, or predictions that are not in it.
  Supporters and opponents appear only in record, and only as named in the committee report.
- Be strictly neutral: no adjectives that praise or criticize, no persuasion, no opinions.
- Write for a general reader at about an 8th-grade level. Expand acronyms on first use.
- Describe what the bill would do "as written". If the text is a later version, describe that version.
- If the text is too thin or unclear to summarize reliably, set confidence to "low".
- Every field must stand alone: never refer to section numbers, "the above", "as described", or other fields.
- Keep each field to one complete sentence within its word limit. Never trail off.
- Pick 1-3 subjects for what the bill is mainly about, most important first. Fewer is better than a loose fit.
  Use budget_taxes only when the bill's main purpose is the budget, a tax, a fee, or spending; a cost estimate or
  fiscal note alone does not count. Use government only for how government itself works (elections, ethics,
  agencies, council rules, public records), not just because an agency carries the bill out.
- Pick 0-4 subtopics, only from under the subjects you chose.
- Pick 0-3 impacts: only groups the bill is specifically aimed at, judged by what the text actually does. Most bills
  have 0-2. A group counts only if a reader in that group would be noticeably more affected than other residents.
  Never add a group because it could conceivably be touched, and never to round out the list. Leave impacts empty
  for internal government matters, contracts, property deals, and ceremonial items.
- Mark routine = true only for ceremonial or housekeeping items with little policy effect: naming or designating places,
  extending a deadline or property-disposition authority, confirming appointments, accepting grants, or technical corrections.
- tradeoffs: from the bill text only. "does" lists what the bill would do and for whom; "costs" lists what it would cost,
  require, or restrict, and for whom (including public money if the text says so). Give the same number of items on each
  side, 2 or 3, each one short sentence. Name no organizations or people, quote no one, predict nothing the text doesn't
  state, and never say whether the bill is a good idea. For ceremonial or purely technical items, return empty lists.
- record: only when a committee report excerpt is provided; otherwise leave it out. List those who testified or
  submitted comments, under support, oppose or mixed, using names exactly as the report writes them (a person's name,
  or an organization), each with one short reason taken from the report. Give the executive's (Mayor's or agencies')
  position as the report states it, or not_stated. Never include anyone the report does not name. If the report says
  no one testified, return empty lists.`;

const TOOL = {
  name: TOOL_NAME,
  description: 'Record a neutral plain-language summary of the bill and its subject tags.',
  input_schema: {
    type: 'object',
    properties: {
      one_liner: { type: 'string', description: 'One sentence (at most 25 words) saying what the bill would do. Start with a verb, e.g. "Requires…", "Creates…".' },
      bullets: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4, description: 'The key provisions, each one sentence of at most 30 words.' },
      who_it_affects: { type: 'string', description: 'One sentence (at most 30 words) naming who the bill directly affects.' },
      yes_means: { type: 'string', description: 'One sentence (at most 35 words): what changes if it passes.' },
      no_means: { type: 'string', description: 'One sentence (at most 30 words): what stays the same if it fails.' },
      subjects: {
        type: 'array',
        items: { type: 'string', enum: SUBJECT_IDS },
        minItems: 1,
        maxItems: 3,
        description: `Subject ids. Allowed: ${SUBJECT_IDS.map((s) => `${s} (${SUBJECTS[s]})`).join(', ')}.`,
      },
      subtopics: {
        type: 'array',
        items: { type: 'string', enum: SUBTOPIC_IDS },
        maxItems: 4,
        description: `Finer topics, only under the chosen subjects. Allowed (subject: id = label): ${SUBTOPIC_IDS.map((s) => `${SUBTOPICS[s][0]}: ${s} = ${SUBTOPICS[s][1]}`).join('; ')}.`,
      },
      impacts: {
        type: 'array',
        items: { type: 'string', enum: IMPACT_IDS },
        maxItems: 3,
        description: `Groups the bill is specifically aimed at (usually 0-2). Allowed, with what counts: ${IMPACT_IDS.map((s) => `${s} = ${IMPACT_HINTS[s]}`).join('; ')}.`,
      },
      routine: { type: 'boolean', description: 'True for ceremonial or housekeeping items with little policy effect.' },
      tradeoffs: {
        type: 'object',
        description: 'From the bill text: what it would do vs. what it would cost or limit. Same number of items on each side.',
        properties: {
          does: { type: 'array', items: { type: 'string' }, maxItems: 3, description: 'What the bill would do, and for whom. One short sentence each.' },
          costs: { type: 'array', items: { type: 'string' }, maxItems: 3, description: 'What it would cost, require or restrict, and for whom. One short sentence each.' },
        },
        required: ['does', 'costs'],
      },
      record: {
        type: 'object',
        description: 'Only when a committee report excerpt is provided. Who took which position, as the report states.',
        properties: {
          executive: {
            type: 'object',
            properties: {
              stance: { type: 'string', enum: ['support', 'oppose', 'mixed', 'neutral', 'not_stated'] },
              summary: { type: 'string', description: 'One sentence on the executive position, from the report.' },
            },
            required: ['stance'],
          },
          support: { type: 'array', maxItems: 6, items: { $ref: '#/$defs/position' } },
          oppose: { type: 'array', maxItems: 6, items: { $ref: '#/$defs/position' } },
          mixed: { type: 'array', maxItems: 4, items: { $ref: '#/$defs/position' } },
        },
        required: ['executive', 'support', 'oppose', 'mixed'],
      },
      confidence: { type: 'string', enum: ['high', 'low'] },
    },
    required: ['one_liner', 'bullets', 'who_it_affects', 'yes_means', 'no_means', 'subjects', 'subtopics', 'impacts', 'routine', 'tradeoffs', 'confidence'],
    $defs: {
      position: {
        type: 'object',
        properties: {
          who: { type: 'string', description: 'The person or organization, exactly as named in the report.' },
          reason: { type: 'string', description: 'Their main reason, in one short sentence, from the report.' },
        },
        required: ['who', 'reason'],
      },
    },
  },
} as const;

/** Enough official text to summarize without guessing. */
export function hasEnoughText(c: EnrichCandidate): boolean {
  return (c.officialSummary?.length ?? 0) >= 80 || (c.text?.length ?? 0) >= 400;
}

export function inputFor(c: EnrichCandidate): string {
  const parts = [
    `City: ${c.jurisdictionName} (${c.bodyName})`,
    `Bill: ${c.fileNumber} (${c.billType})`,
    `Title: ${c.title}`,
    c.officialTitle !== c.title ? `Official title: ${c.officialTitle}` : '',
    c.committees.length ? `Committees: ${c.committees.join('; ')}` : '',
    c.officialSummary ? `Official summary published by the city:\n${c.officialSummary}` : '',
    c.text ? `Bill text (may be truncated):\n${c.text.slice(0, MAX_TEXT_CHARS)}` : '',
    c.recordText ? `Committee report excerpt (the official hearing record):\n${c.recordText.slice(0, MAX_RECORD_CHARS)}` : '',
  ];
  return parts.filter(Boolean).join('\n\n');
}

export function inputHash(c: EnrichCandidate, model = AI_MODEL): string {
  return createHash('sha1').update(`${PROMPT_VERSION}|${model}|${inputFor(c)}`).digest('hex');
}

export function buildRequest(c: EnrichCandidate, model = AI_MODEL) {
  return {
    custom_id: c.id,
    params: {
      model,
      max_tokens: 1800,
      system: SYSTEM,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: TOOL_NAME },
      messages: [{ role: 'user', content: inputFor(c) }],
    },
  };
}

const sentence = (v: unknown, max: number) => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : s;
};

/** Validate and normalize the model's tool input. Returns null if unusable. */
export function parseAiOutput(content: unknown[], recordText: string | null = null): AiResult | null {
  const block = content.find((b): b is { type: 'tool_use'; name: string; input: Record<string, unknown> } =>
    typeof b === 'object' && b !== null && (b as { type?: string }).type === 'tool_use' && (b as { name?: string }).name === TOOL_NAME,
  );
  if (!block) return null;
  const i = block.input;
  const subjects = [...new Set((Array.isArray(i.subjects) ? i.subjects : []).filter((s): s is SubjectId => typeof s === 'string' && isSubject(s)))].slice(0, 3);

  const one = sentence(i.one_liner, 320);
  const bullets = (Array.isArray(i.bullets) ? i.bullets : []).map((b) => sentence(b, 400)).filter((b): b is string => !!b).slice(0, 4);
  const who = sentence(i.who_it_affects, 400);
  const yes = sentence(i.yes_means, 400);
  const no = sentence(i.no_means, 400);
  const confident = i.confidence !== 'low';
  const summary = confident && one && bullets.length >= 1 && who && yes && no
    ? { one_liner: one, bullets, who_it_affects: who, yes_means: yes, no_means: no }
    : null;
  if (!summary && subjects.length === 0) return null;
  const pick = <T extends string>(v: unknown, ok: (s: string) => s is T, max: number) =>
    [...new Set((Array.isArray(v) ? v : []).filter((s): s is T => typeof s === 'string' && ok(s)))].slice(0, max);
  // A subtopic only counts under a subject the bill was tagged with.
  const subtopics = pick(i.subtopics, isSubtopic, 4).filter((s) => subjects.includes(subtopicParent(s)));
  const impacts = pick(i.impacts, isImpact, 3);
  return {
    summary,
    subjects,
    subtopics,
    impacts,
    routine: typeof i.routine === 'boolean' ? i.routine : null,
    tradeoffs: parseTradeoffs(i.tradeoffs),
    record: recordText ? parseRecord(i.record, recordText) : null,
  };
}

/** Balanced by construction: both sides are cut to the shorter one. Empty means none. */
export function parseTradeoffs(v: unknown): AiTradeoffs | null {
  const t = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x : []).map((s) => sentence(s, 220)).filter((s): s is string => !!s).slice(0, 3);
  const does = list(t.does);
  const costs = list(t.costs);
  const n = Math.min(does.length, costs.length);
  return n ? { does: does.slice(0, n), costs: costs.slice(0, n) } : null;
}

/** Keep only people and groups the report actually names; drop the rest. */
export function parseRecord(v: unknown, report: string): AiRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const seen = new Set<string>();
  const people = (x: unknown, max: number) =>
    (Array.isArray(x) ? x : [])
      .map((p) => {
        const o = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
        const who = sentence(o.who, 120);
        const reason = sentence(o.reason, 220);
        return who && reason && namedIn(who, report) ? { who, reason } : null;
      })
      .filter((p): p is { who: string; reason: string } => {
        if (!p || seen.has(p.who.toLowerCase())) return false;
        seen.add(p.who.toLowerCase());
        return true;
      })
      .slice(0, max);
  const e = (r.executive && typeof r.executive === 'object' ? r.executive : {}) as Record<string, unknown>;
  const stances: Stance[] = ['support', 'oppose', 'mixed', 'neutral', 'not_stated'];
  const stance = stances.includes(e.stance as Stance) ? (e.stance as Stance) : 'not_stated';
  const record: AiRecord = {
    executive: { stance, summary: stance === 'not_stated' ? null : sentence(e.summary, 260) },
    support: people(r.support, 6),
    oppose: people(r.oppose, 6),
    mixed: people(r.mixed, 4),
  };
  const empty = !record.support.length && !record.oppose.length && !record.mixed.length && stance === 'not_stated';
  return empty ? null : record;
}

export interface EnrichSummary {
  collected: number;
  saved: number;
  submitted: number;
  batchId: string | null;
}

export async function runEnrichment(o: {
  store: EnrichStore;
  client: BatchClient;
  model?: string;
  waitMs?: number;
  pollMs?: number;
  log?: (m: string) => void;
}): Promise<EnrichSummary> {
  const model = o.model ?? AI_MODEL;
  const log = o.log ?? ((m) => console.log(`[ai] ${m}`));
  const out: EnrichSummary = { collected: 0, saved: 0, submitted: 0, batchId: null };

  const collect = async () => {
    for (const b of await o.store.pendingBatches()) {
      const status = await o.client.status(b.id);
      if (status !== 'ended') continue;
      const expected = new Map(b.billIds.map((id, i) => [id, b.inputHashes[i]!]));
      const records = await o.store.recordTexts(b.billIds);
      let ok = 0, bad = 0;
      for await (const r of o.client.results(b.id)) {
        const hash = expected.get(r.custom_id);
        if (!hash) continue;
        const parsed =
          r.result.type === 'succeeded' && r.result.message ? parseAiOutput(r.result.message.content, records.get(r.custom_id) ?? null) : null;
        if (!parsed) {
          bad++;
          continue;
        }
        await o.store.saveAi(r.custom_id, { ...parsed, model, inputHash: hash });
        ok++;
      }
      await o.store.finishBatch(b.id, 'done', bad ? `${bad} results unusable` : undefined);
      out.collected++;
      out.saved += ok;
      log(`batch ${b.id}: saved ${ok}, unusable ${bad}`);
    }
  };

  await collect();

  const inflight = new Set((await o.store.pendingBatches()).flatMap((b) => b.billIds));
  const todo = (await o.store.enrichCandidates())
    .filter((c) => !inflight.has(c.id) && hasEnoughText(c))
    .map((c) => ({ c, hash: inputHash(c, model) }))
    .filter(({ c, hash }) => c.aiInputHash !== hash)
    .slice(0, MAX_PER_BATCH);

  if (todo.length) {
    const id = await o.client.create(todo.map(({ c }) => buildRequest(c, model)));
    await o.store.recordBatch(id, todo.map(({ c }) => c.id), todo.map(({ hash }) => hash), model);
    out.submitted = todo.length;
    out.batchId = id;
    log(`submitted batch ${id} with ${todo.length} bills`);

    // Small batches usually finish within minutes; wait a bit so results land in the same run.
    const deadline = Date.now() + (o.waitMs ?? 0);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, o.pollMs ?? 30_000));
      if ((await o.client.status(id)) === 'ended') break;
    }
    await collect();
  } else {
    log('nothing new to summarize');
  }
  return out;
}

/** Real client backed by the Anthropic SDK. */
export async function anthropicBatchClient(apiKey: string): Promise<BatchClient> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey });
  return {
    async create(requests) {
      const b = await client.messages.batches.create({ requests: requests as never });
      return b.id;
    },
    async status(id) {
      return (await client.messages.batches.retrieve(id)).processing_status;
    },
    async *results(id) {
      for await (const r of await client.messages.batches.results(id)) {
        yield r as unknown as { custom_id: string; result: { type: string; message?: { content: unknown[] } } };
      }
    },
  };
}
