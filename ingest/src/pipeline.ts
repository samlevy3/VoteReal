import { assignSeats, fetchDistricts, type DistrictConfig, type DistrictRow } from './districts.ts';
import { excerpt, extractDocument, type Extracted } from './documents.ts';
import { Http } from './http.ts';
import { sendPush, type PushMessage, type PushResult } from './push.ts';
import { familyOf, type VersionPattern } from './families.ts';
import { recordExcerpt } from './record.ts';
import { isRoutine } from './routine.ts';
import type { BillExtras, JurisdictionMeta, Store } from './store.ts';
import { tagByRules } from './subjects.ts';
import { isQuiet } from './quiet.ts';
import type { NormalizedBill, SourceAdapter } from './types.ts';

/** Bump to force every bill to be re-fetched and re-processed on the next run. */
export const PIPELINE_VERSION = 'p6';

export interface RunOptions {
  jurisdiction: string;
  cityName: string;
  adapter: SourceAdapter;
  store: Store;
  now?: Date;
  /** How far back to look on the first run. */
  backfillDays?: number;
  /** Send push notifications (otherwise pending notices are only marked as handled). */
  notify?: boolean;
  /** The city's time zone: alerts due at night there wait for the next run. */
  timeZone?: string;
  /** Only alert about new bills introduced within this many days (avoids backfill spam). */
  freshDays?: number;
  push?: (messages: PushMessage[]) => Promise<PushResult>;
  log?: (msg: string) => void;
  /** Downloads and extracts official documents; set to null to skip (tests, dry runs). */
  extract?: ((url: string, o?: { maxChars?: number }) => Promise<Extracted | null>) | null;
  /** City settings synced into the jurisdictions table. */
  meta?: JurisdictionMeta;
  /** Council district boundaries; omit for bodies elected entirely citywide. */
  districts?: DistrictConfig;
  /** Override how district boundaries are loaded (tests). */
  loadDistricts?: (cfg: DistrictConfig) => Promise<DistrictRow[]>;
  routinePatterns?: RegExp[];
  versionPatterns?: VersionPattern[];
  /** e.g. "councilmember", "supervisor" (used in notifications). */
  memberNoun?: string;
}

export interface RunSummary {
  jurisdiction: string;
  listed: number;
  changed: number;
  upserted: number;
  failed: number;
  pushes: number;
}

const DAY = 86_400_000;

export async function runJurisdiction(o: RunOptions): Promise<RunSummary> {
  const now = o.now ?? new Date();
  const log = o.log ?? ((m) => console.log(`[${o.jurisdiction}] ${m}`));
  const summary: RunSummary = { jurisdiction: o.jurisdiction, listed: 0, changed: 0, upserted: 0, failed: 0, pushes: 0 };

  try {
    if (o.meta) await o.store.syncJurisdiction(o.meta);
    const last = await o.store.lastSuccessfulRun(o.jurisdiction);
    const stored = await o.store.storedBills(o.jurisdiction);
    // After a pipeline change, look back over the whole backfill window so every bill is re-processed.
    const outdated = [...stored.values()].some((b) => !b.hash?.startsWith(`${PIPELINE_VERSION}|`));
    const backfillFrom = new Date(now.getTime() - (o.backfillDays ?? 120) * DAY);
    const longAgo = new Date(now.getTime() - 365 * DAY).toISOString().slice(0, 10);
    // Overlap by a day so nothing slips between runs.
    const since = last && !outdated ? new Date(last.getTime() - DAY) : backfillFrom;
    log(`fetching changes since ${since.toISOString().slice(0, 10)}${outdated ? ' (pipeline updated: full refresh)' : ''}`);

    const roster = await o.adapter.members();
    if (roster) {
      await o.store.syncRoster(o.jurisdiction, roster);
      log(`roster: ${roster.length} members`);
    }

    const listings = await o.adapter.listBills(since);
    const versioned = listings.map((l) => ({ ...l, hash: `${PIPELINE_VERSION}|${l.hash}` }));
    const changed = versioned.filter((l) => stored.get(l.externalId)?.hash !== l.hash);
    summary.listed = listings.length;
    summary.changed = changed.length;
    log(`${listings.length} bills listed, ${changed.length} new or changed`);

    // For sources without a roster, the newest roll call tells us who sits on the body now.
    let latestRollCall: { date: string; ids: string[] } | null = null;

    for (const l of changed) {
      try {
        const bill = await o.adapter.bill(l.externalId);
        if (!bill) continue;
        // Don't add bills that died before we ever saw them.
        if (bill.dead && !stored.has(l.externalId)) continue;
        // Cities still edit records of bills decided long ago, often by a different council. Don't add those.
        if (bill.decidedOn && bill.decidedOn < longAgo && !stored.has(l.externalId)) continue;
        const memberIds = await o.store.ensureMembers(
          o.jurisdiction,
          bill.votes.map((v) => ({ externalId: v.memberExternalId, name: v.memberName })),
          false, // active flags are set from the newest roll call below (or from the roster)
        );
        const { extras, text, record } = await prepare(bill, o.extract === undefined ? (u, x) => extractDocument(u, x) : o.extract, log, o.routinePatterns, o.versionPatterns);
        const billId = await o.store.upsertBill(o.jurisdiction, bill, l.hash, extras);
        if (text || record) await o.store.saveBillText(billId, text?.text ?? '', text?.source ?? null, record);
        await o.store.replaceVotes(
          billId,
          bill.votes.flatMap((v) => {
            const memberId = memberIds.get(v.memberExternalId);
            return memberId ? [{ memberId, vote: v.vote }] : [];
          }),
        );
        if (bill.outcome && bill.decidedOn && bill.votes.length && (!latestRollCall || bill.decidedOn > latestRollCall.date)) {
          latestRollCall = { date: bill.decidedOn, ids: bill.votes.map((v) => v.memberExternalId) };
        }
        summary.upserted++;
      } catch (err) {
        summary.failed++;
        log(`bill ${l.externalId} failed: ${(err as Error).message}`);
      }
    }

    const newestKnown = roster === null ? await o.store.latestRollCallDate(o.jurisdiction) : null;
    if (roster === null && latestRollCall && (!newestKnown || latestRollCall.date >= newestKnown)) {
      await o.store.setActiveMembers(o.jurisdiction, latestRollCall.ids);
      log(`current members (from ${latestRollCall.date} roll call): ${latestRollCall.ids.length}`);
    }

    await syncSeats(o, log);

    if (o.adapter.agenda) {
      try {
        const entries = await o.adapter.agenda(now);
        const matched = await o.store.applyAgenda(o.jurisdiction, entries);
        log(`agenda: ${entries.length} upcoming items, ${matched} matched bills`);
      } catch (err) {
        log(`agenda skipped: ${(err as Error).message}`);
      }
    }

    summary.pushes = await handleNotices(o, now, log);

    const ok = summary.failed <= Math.max(3, summary.changed * 0.2);
    await o.store.recordRun(o.jurisdiction, now, {
      ok,
      billsUpserted: summary.upserted,
      error: ok ? undefined : `${summary.failed} of ${summary.changed} bills failed`,
    });
    if (!ok) throw new Error(`${summary.failed} of ${summary.changed} bills failed`);
    log(`done: ${summary.upserted} upserted, ${summary.failed} failed, ${summary.pushes} pushes`);
    return summary;
  } catch (err) {
    await o.store
      .recordRun(o.jurisdiction, now, { ok: false, billsUpserted: summary.upserted, error: (err as Error).message })
      .catch(() => {});
    throw err;
  }
}

/**
 * Official summary (from the source, or extracted from the city's summary document),
 * free rule-based subject tags, and bill text for the AI step.
 */
export async function prepare(
  bill: NormalizedBill,
  extract: ((url: string, o?: { maxChars?: number }) => Promise<Extracted | null>) | null,
  log: (m: string) => void,
  routinePatterns: RegExp[] = [],
  versionPatterns: VersionPattern[] = [],
): Promise<{ extras: BillExtras; text: { text: string; source: string } | null; record: { text: string; source: string } | null }> {
  let officialSummary = bill.officialSummary ?? null;
  const tryExtract = async (url: string, opts?: { maxChars?: number }) => {
    if (!extract) return null;
    try {
      return await extract(url, opts);
    } catch (err) {
      log(`  could not read ${url}: ${(err as Error).message}`);
      return null;
    }
  };

  if (!officialSummary && bill.summaryDoc) {
    const doc = await tryExtract(bill.summaryDoc.url);
    if (doc && doc.text.length >= 80) officialSummary = { text: excerpt(doc.text), label: bill.summaryDoc.label, url: bill.summaryDoc.url };
  }

  let text: { text: string; source: string } | null = null;
  for (const d of bill.textDocs ?? []) {
    const doc = await tryExtract(d.url);
    if (doc && doc.text.length >= 400) {
      text = { text: doc.text, source: d.url };
      break;
    }
  }

  if (!text && bill.fullText && bill.fullText.length >= 400) text = { text: bill.fullText.slice(0, 60_000), source: bill.sourceUrl };

  // The hearing record (committee report): kept separately, and only the parts that say who stood where.
  let record: { text: string; source: string } | null = null;
  if (bill.recordDoc) {
    // Reports put testimony near the end, so read the whole thing (the excerpt keeps only the record sections).
    const doc = await tryExtract(bill.recordDoc.url, { maxChars: 400_000 });
    if (doc && doc.text.length >= 400) record = { text: recordExcerpt(doc.text), source: bill.recordDoc.url };
  }

  const ruleSubjects = tagByRules({
    committees: bill.committees ?? [],
    title: bill.title,
    officialTitle: bill.officialTitle,
    officialSummary: officialSummary?.text,
  });
  const routineRule = isRoutine(`${bill.title} ${bill.officialTitle}`, routinePatterns);
  const { familyKey, versionRank } = familyOf(bill.title, versionPatterns);
  return { extras: { ruleSubjects, officialSummary, routineRule, familyKey, versionRank }, text, record };
}

/** Assign district / at-large seats to the current members. Failures here never fail the run. */
async function syncSeats(o: RunOptions, log: (m: string) => void) {
  try {
    const members = await o.store.activeMembers(o.jurisdiction);
    if (!o.districts) {
      await o.store.updateSeats(o.jurisdiction, members.map((m) => ({ ...m, district_id: null, seat: 'at_large' as const })));
      return;
    }
    const rows = await (o.loadDistricts ?? ((cfg) => fetchDistricts(cfg, new Http())))(o.districts);
    if (!rows.length) {
      log('districts: none loaded; leaving seats unchanged');
      return;
    }
    await o.store.syncDistricts(o.jurisdiction, rows);
    const { updates, unmatchedDistricts } = assignSeats(o.districts, rows, members);
    await o.store.updateSeats(o.jurisdiction, updates);
    const atLarge = updates.filter((u) => u.seat === 'at_large').length;
    log(`districts: ${rows.length} loaded, ${updates.length - atLarge} members matched, ${atLarge} at-large` +
      (unmatchedDistricts.length ? `; WARNING no member found for ${unmatchedDistricts.join(', ')}` : ''));
  } catch (err) {
    log(`districts skipped: ${(err as Error).message}`);
  }
}

async function handleNotices(o: RunOptions, now: Date, log: (m: string) => void): Promise<number> {
  if (o.notify && o.timeZone && isQuiet(o.timeZone, now)) {
    log('alerts held until daytime');
    return 0; // nothing is marked, so the next run picks these up
  }
  const push = o.push ?? ((m) => sendPush(m));
  const freshCutoff = new Date(now.getTime() - (o.freshDays ?? 3) * DAY).toISOString().slice(0, 10);
  let pushes = 0;

  // New bills -> everyone following this city.
  const pendingNew = await o.store.pendingNotices(o.jurisdiction, 'new');
  const fresh = pendingNew.filter((b) => b.outcome === null && (b.introducedOn ?? '') >= freshCutoff);
  if (o.notify && fresh.length) {
    const tokens = await o.store.tokensForNewBills(o.jurisdiction);
    const messages: PushMessage[] = tokens.map(({ token }) =>
      fresh.length === 1
        ? { to: token, title: `New ${o.cityName} bill`, body: fresh[0]!.title, data: { billId: fresh[0]!.billId } }
        : { to: token, title: `${fresh.length} new ${o.cityName} bills`, body: 'Vote before the council does.', data: { screen: 'vote', city: o.jurisdiction } },
    );
    pushes += await deliver(o, push, messages, log);
  }
  await o.store.markNotified(pendingNew.map((b) => b.billId), 'new');

  // Decided bills -> people who voted on them beforehand.
  const pendingDecided = await o.store.pendingNotices(o.jurisdiction, 'decided');
  if (o.notify && pendingDecided.length) {
    const byId = new Map(pendingDecided.map((b) => [b.billId, b]));
    const recipients = await o.store.tokensForVoters(pendingDecided.map((b) => b.billId), 'decided');
    const perToken = new Map<string, string[]>();
    for (const r of recipients) perToken.set(r.token, [...(perToken.get(r.token) ?? []), r.billId]);
    const messages: PushMessage[] = [...perToken].map(([token, ids]) => {
      if (ids.length === 1) {
        const b = byId.get(ids[0]!)!;
        return { to: token, title: `Council vote: ${b.outcome === 'passed' ? 'passed' : 'failed'}`, body: `${b.title} — see how you compare.`, data: { billId: b.billId } };
      }
      return { to: token, title: `${ids.length} bills you voted on were decided`, body: 'See how your council voted.', data: { screen: 'history' } };
    });
    pushes += await deliver(o, push, messages, log);
  }
  await o.store.markNotified(pendingDecided.map((b) => b.billId), 'decided');

  // Vote coming up -> people who already voted on that bill.
  const scheduled = await o.store.pendingScheduled(o.jurisdiction);
  if (o.notify && scheduled.length) {
    const byId = new Map(scheduled.map((b) => [b.billId, b]));
    const recipients = await o.store.tokensForVoters(scheduled.map((b) => b.billId), 'upcoming');
    const perToken = new Map<string, string[]>();
    for (const r of recipients) perToken.set(r.token, [...(perToken.get(r.token) ?? []), r.billId]);
    const messages: PushMessage[] = [...perToken].map(([token, ids]) => {
      if (ids.length === 1) {
        const b = byId.get(ids[0]!)!;
        return { to: token, title: 'Vote coming up', body: `${b.title}: ${b.label}. Tell your ${o.memberNoun ?? 'councilmember'} how you'd vote.`, data: { billId: b.billId } };
      }
      return { to: token, title: `${ids.length} bills you voted on are coming up`, body: 'Tell your representatives how you would vote.', data: { screen: 'history' } };
    });
    pushes += await deliver(o, push, messages, log);
  }
  for (const b of scheduled) await o.store.markScheduled(b.billId, b.key);
  return pushes;
}

async function deliver(o: RunOptions, push: NonNullable<RunOptions['push']>, messages: PushMessage[], log: (m: string) => void) {
  if (!messages.length) return 0;
  try {
    const r = await push(messages);
    await o.store.deleteTokens(r.deadTokens);
    return r.sent;
  } catch (err) {
    log(`push failed: ${(err as Error).message}`); // notifications are best-effort
    return 0;
  }
}
