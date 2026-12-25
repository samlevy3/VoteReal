// AI enrichment: plain-language summaries and subject tags, generated once per bill version
// with Claude Haiku through the Message Batches API (half price; results arrive within minutes to hours).
import { checkedStance, MAX_RECORD_CHARS, namedIn } from './record.ts';
import { IMPACT_HINTS, IMPACT_IDS, IMPACT_WORDS, isImpact, isSubtopic, SUBTOPIC_IDS, SUBTOPICS, subtopicParent, type ImpactId, type SubtopicId } from './taxonomy.ts';
import { createHash } from 'node:crypto';

import { isSubject, SUBJECT_IDS, SUBJECTS, type SubjectId } from './subjects.ts';

export const AI_MODEL = 'claude-haiku-5-5';
/** Bump when the prompt or schema changes; every bill is regenerated on the next run. */
export const PROMPT_VERSION = 'v9';
/** Bump when only the hearing-record rules change. */
export const RECORD_VERSION = 'r2';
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
  /** Everyone on each side, including those not listed above. */
  totals: { support: number; oppose: number; mixed: number };
  /** How many of them were residents speaking for themselves. They're counted, never named. */
  residents: { support: number; oppose: number; mixed: number };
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
- Pick 0-3 impacts: groups whose own rights, costs, services, benefits or duties the bill changes. Most policy bills have
  1 or 2, so check the list for each one: a workers' compensation bill affects workers, Metro funding affects transit
  riders, parking ticket rules affect drivers, a child labor bill affects families and workers. For each group, copy a quote
  of 3 to 25 words from the title, official summary or bill text that mentions them. Leave out groups only touched
  indirectly (a general tax isn't "homeowners"; a ticket price cap isn't "low_income"; housing inside a stadium deal isn't
  "seniors"). Leave impacts empty for internal government matters and ceremonial items.
- Mark routine = true only for ceremonial or housekeeping items with little policy effect: naming or designating places,
  extending a deadline or property-disposition authority, confirming appointments, accepting grants, or technical corrections.
- tradeoffs: from the bill text only. "does" lists the main things the bill would achieve and for whom; "costs" lists the
  real burdens: money, taxes or fees, new duties, lost rights or options, and who bears them. Give the same number of
  items on each side, 1 to 3, each one short sentence. Leave out procedure and filler (effective dates, expiry dates,
  fiscal impact statements, notice formalities), and never comment on what the text leaves out. Don't list the same provision on both sides. Name no organizations or
  people, quote no one, predict nothing the text doesn't state, and never say whether the bill is a good idea. If there
  is no real burden to name, or the item is ceremonial or purely technical, return empty lists.
- record: only when a committee report excerpt is provided. List EVERY witness and commenter in the report, one entry each,
  copying names exactly. kind is "organization" for anyone speaking for a group, business or institution, "official" for
  neighborhood commissioners and government officials outside the executive, and "resident" for anyone speaking for
  themselves (often "public witness"). stance is what the report says they took on THIS bill: "mixed" for concerns
  without stated opposition or support only with changes, "unclear" if the report doesn't say or they spoke about a different bill. Leave personal
  details (health, family, finances) out of reasons. Give the executive's (Mayor's or agencies') position as the report
  states it, or not_stated; don't list executive witnesses again as witnesses.`;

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
        items: {
          type: 'object',
          properties: {
            group: { type: 'string', enum: IMPACT_IDS },
            quote: { type: 'string', description: 'Words copied exactly from the bill text or official summary that name this group.' },
          },
          required: ['group', 'quote'],
        },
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
          witnesses: { type: 'array', maxItems: 60, items: { $ref: '#/$defs/witness' } },
        },
        required: ['executive', 'witnesses'],
      },
      confidence: { type: 'string', enum: ['high', 'low'] },
    },
    required: ['one_liner', 'bullets', 'who_it_affects', 'yes_means', 'no_means', 'subjects', 'subtopics', 'impacts', 'routine', 'tradeoffs', 'confidence'],
    $defs: {
      witness: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['organization', 'official', 'resident'] },
          name: { type: 'string', description: "The person's name as written, without title." },
          organization: { type: 'string', description: 'The organization or office, as written. Empty for residents.' },
          stance: { type: 'string', enum: ['support', 'oppose', 'mixed', 'unclear'] },
          reason: { type: 'string', description: 'Their main reason, at most 20 words, from the report.' },
        },
        required: ['kind', 'name', 'stance', 'reason'],
      },
    },
  },
} as const;

/** Same tool, but the hearing record can't be skipped when there is one. */
const TOOL_WITH_RECORD = {
  ...TOOL,
  input_schema: { ...TOOL.input_schema, required: [...TOOL.input_schema.required, 'record'] },
};

/** Enough official text to summarize without guessing. */
export function hasEnoughText(c: EnrichCandidate): boolean {
  return (c.officialSummary?.length ?? 0) >= 80 || (c.text?.length ?? 0) >= 400;
}

/** What a quote may come from: not the hearing record, where witnesses mention anyone. */
const headlineOf = (c: EnrichCandidate) => [c.title, c.officialTitle, c.officialSummary].filter(Boolean).join('\n');
const officialText = (c: EnrichCandidate) => [c.title, c.officialTitle, c.officialSummary, c.text].filter(Boolean).join('\n');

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
  // Bills with a hearing record carry their own version, so changing its rules doesn't redo every summary.
  const version = c.recordText ? `${PROMPT_VERSION}|${RECORD_VERSION}` : PROMPT_VERSION;
  return createHash('sha1').update(`${version}|${model}|${inputFor(c)}`).digest('hex');
}

export function buildRequest(c: EnrichCandidate, model = AI_MODEL) {
  return {
    custom_id: c.id,
    params: {
      model,
      max_tokens: c.recordText ? 8000 : 1800,
      system: SYSTEM,
      tools: [c.recordText ? TOOL_WITH_RECORD : TOOL],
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
export function parseAiOutput(content: unknown[], recordText: string | null = null, fileNumber = '', sourceText = '', headline = '', onReject?: (why: string) => void): AiResult | null {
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
  const impacts = parseImpacts(i.impacts, sourceText, headline, onReject);
  return {
    summary,
    subjects,
    subtopics,
    impacts,
    routine: typeof i.routine === 'boolean' ? i.routine : null,
    tradeoffs: confident ? parseTradeoffs(i.tradeoffs) : null,
    record: recordText ? parseRecord(i.record, recordText, fileNumber) : null,
  };
}

const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * A group is tagged only with evidence in the official text: the title or official summary names it, or the quote
 * is really there and names it. `headline` is the title and summary; `source` is everything.
 */
export function parseImpacts(v: unknown, source: string, headline = '', onReject?: (why: string) => void): ImpactId[] {
  const text = squash(source); // no spaces or hyphens, so PDF line breaks don't matter
  const out = new Set<ImpactId>();
  for (const x of Array.isArray(v) ? v : []) {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    if (typeof o.group !== 'string' || !isImpact(o.group)) continue;
    const words = IMPACT_WORDS[o.group];
    const quote = typeof o.quote === 'string' ? o.quote : '';
    const real = squash(quote).length >= 10 && text.includes(squash(quote));
    if (words.test(`${headline} `) || (real && words.test(`${quote} `))) out.add(o.group);
    else onReject?.(`${o.group}: ${real ? "quote doesn't name them" : 'quote not in the text'}: "${quote.slice(0, 90)}"`);
  }
  return [...out].slice(0, 3);
}

/** Points about paperwork rather than the policy. */
const FILLER =
  /\bexpires?\b|\btakes? effect\b|left blank|225 days|90 days after|(text|bill|act)( itself)? (does not|doesn't|states no)|not (quantified|addressed)/i;
const isFiller = (t: string) => FILLER.test(t) || (/fiscal impact statement|budget director/i.test(t) && !t.includes('$'));

/** Balanced by construction: filler is dropped, then both sides are cut to the shorter one. Empty means none. */
export function parseTradeoffs(v: unknown): AiTradeoffs | null {
  const t = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x : []).map((s) => sentence(s, 220)).filter((s): s is string => !!s && !isFiller(s)).slice(0, 3);
  const does = list(t.does);
  const costs = list(t.costs);
  const n = Math.min(does.length, costs.length);
  return n ? { does: does.slice(0, n), costs: costs.slice(0, n) } : null;
}

/**
 * Turn the witness list into the public record. Anyone the report doesn't name is dropped, counting is done here
 * rather than by the model, organizations and officials are named, and residents are only counted.
 */
export function parseRecord(v: unknown, report: string, fileNumber = ''): AiRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const sides = ['support', 'oppose', 'mixed'] as const;
  type Side = (typeof sides)[number];
  const record: AiRecord = {
    executive: { stance: 'not_stated', summary: null },
    support: [], oppose: [], mixed: [],
    totals: { support: 0, oppose: 0, mixed: 0 },
    residents: { support: 0, oppose: 0, mixed: 0 },
  };

  const seen = new Set<string>();
  for (const w of Array.isArray(r.witnesses) ? r.witnesses : []) {
    const o = (w && typeof w === 'object' ? w : {}) as Record<string, unknown>;
    const name = sentence(o.name, 120);
    const org = sentence(o.organization, 120)?.replace(/^(?:dc|(?:[a-z]+ )?director|president|ceo|chair)\s*,\s*/i, '') || null;
    const reason = sentence(o.reason, 220);
    const claimed = sides.find((s) => s === o.stance) as Side | undefined;
    const id = name ?? org;
    const side = claimed && id ? checkedStance(claimed, id, report, fileNumber) : null;
    if (!side || !id || !reason || !namedIn(id, report) || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    record.totals[side]++;
    // Named only when speaking for an organization or office that the report also names.
    const label = o.kind !== 'resident' && org && namedIn(org, report) ? org : null;
    if (!label) record.residents[side]++;
    else if (record[side].length < 6 && !record[side].some((p) => p.who.toLowerCase() === label.toLowerCase())) {
      record[side].push({ who: label, reason });
    }
  }

  const e = (r.executive && typeof r.executive === 'object' ? r.executive : {}) as Record<string, unknown>;
  const stances: Stance[] = ['support', 'oppose', 'mixed', 'neutral', 'not_stated'];
  const stance = stances.find((x) => x === e.stance) ?? 'not_stated';
  record.executive = { stance, summary: stance === 'not_stated' ? null : sentence(e.summary, 260) };

  const anyone = sides.some((x) => record.totals[x] > 0);
  return anyone || stance !== 'not_stated' ? record : null;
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
      // The official text, to check quotes and names against (results may be collected on a later run).
      const sources = new Map((await o.store.enrichCandidates()).map((c) => [c.id, c]));
      let ok = 0, bad = 0;
      for await (const r of o.client.results(b.id)) {
        const hash = expected.get(r.custom_id);
        if (!hash) continue;
        const src = sources.get(r.custom_id);
        const parsed =
          r.result.type === 'succeeded' && r.result.message ? parseAiOutput(r.result.message.content, src?.recordText, src?.fileNumber, src ? officialText(src) : '', src ? headlineOf(src) : '', (why) => log(`tag dropped, ${src?.fileNumber} ${why}`)) : null;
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
