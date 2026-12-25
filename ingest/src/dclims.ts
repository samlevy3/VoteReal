// DC Council LIMS public API adapter.
// Base: https://lims.dccouncil.gov/api/v2/PublicData/  (requires an API key in the Authorization header;
// request one from the DC Council). Field names verified against live LegislationDetails responses.
import { extractDocument } from './documents.ts';
import { Http } from './http.ts';
import { isCeremonial, nameSlug, normalizeVote, toDate } from './normalize.ts';
import type { AgendaEntry, BillListing, NormalizedBill, NormalizedMember, SourceAdapter } from './types.ts';

const BASE = 'https://lims.dccouncil.gov/api/v2/PublicData';
const BILLS_CATEGORY = 1; // /LegislationCategories: 1 = Bill, 6 = Resolution, 26 = Agenda
const AGENDA_CATEGORY = 26;

interface LimsHistory {
  actionDate: string; // "Mar 4, 2026"
  actionDescription: string;
  downloadURL: string | null;
}
interface LimsListing {
  legislationNumber: string; // "B26-0412"
  title: string;
  lawNumber: string | null;
  legislationHistory: LimsHistory[];
}
interface LimsVote {
  councilMember: string;
  vote: string; // Yes | No | Absent | Recused | Present
}
interface LimsAction {
  action: string;
  actionDate: string; // ISO
  attachmentType?: string | null;
  attachment: string | null;
  voteDetails: { voteType?: string; voteResult: string | null; votes: LimsVote[] } | null;
}
interface LimsDetails {
  subCategory?: string | null; // "Permanent Bill" | "Emergency Bill" | "Temporary Bill"
  introductionDate?: string | null;
  introducers?: { memberName: string }[] | null;
  coIntroducers?: { memberName: string }[] | null;
  coSponsors?: { memberName: string }[] | null;
  committeesReferredTo?: string[] | null;
  committeeReReferral?: { committeeName?: string[] | null }[] | null;
  status?: string | null;
  legislationDocument?: string | null; // introduced text (PDF)
  additionalInformation?: string | null; // "BILL SUMMARY - As introduced, Bill 26-90 would ..."
  committeeMarkup?: { committeePrint?: string | null; committeeReport?: string | null; committeeActionDate?: string | null }[] | null;
  actions?: LimsAction[] | null;
  withdrawnDate?: string | null;
}

const PASSED = /approved|passed|adopted|enacted/i;
const DEAD = /withdrawn|disapproved|tabled/i;
/** The bill's own decisive vote. Amendments, motions and first readings also carry roll calls in LIMS. */
const FINAL = /final (reading|vote|passage)/i;
const NOT_DECISIVE = /amendment|motion|first reading|not considered|reconsider|table/i;

/** DC council periods are two years; Period 1 began in 1975. */
export function councilPeriod(d: Date): number {
  return Math.floor((d.getUTCFullYear() - 1975) / 2) + 1;
}

/** "Public Hearing on B26-0090 View Public Hearing Record" -> "Public Hearing on B26-0090"; "Final Reading, CC " -> "Final Reading" */
export function cleanStatus(s: string): string {
  return s.replace(/\s+View\b.*$/i, '').replace(/,\s*CC\s*$/i, '').trim();
}

/** "BILL SUMMARY - As introduced, Bill 26-90 would ..." -> "As introduced, Bill 26-90 would ..." */
export function cleanSummary(s: string | null | undefined): string | null {
  const t = (s ?? '').replace(/^\s*bill summary\s*[-–:]\s*/i, '').replace(/\s+/g, ' ').trim();
  return t.length >= 40 ? t : null;
}

/** "Mendelson, Phil" -> "Phil Mendelson" */
const firstLast = (n: string) =>
  (/^[^,]+,\s*[^,]+$/.test(n) && !/,\s*(jr|sr|ii|iii)\.?$/i.test(n) ? n.split(/,\s*/).reverse().join(' ') : n).trim();

/** Pick the decisive vote among actions. Exported for tests. */
export function pickFinalAction(actions: LimsAction[], subCategory?: string | null): LimsAction | undefined {
  const voted = actions.filter((a) => a.voteDetails?.voteResult);
  const byDate = (a: LimsAction, b: LimsAction) => a.actionDate.localeCompare(b.actionDate);
  const finals = voted.filter((a) => FINAL.test(a.action)).sort(byDate);
  if (finals.length) return finals.at(-1);
  // Emergency measures pass in a single vote that may not be labeled "Final Reading".
  if (/emergency/i.test(subCategory ?? '')) return voted.filter((a) => !NOT_DECISIVE.test(a.action)).sort(byDate).at(-1);
  return undefined;
}

/** Permanent bills that passed first reading but not final reading are next in line for a vote. */
export function stageOf(actions: LimsAction[], decided: boolean, dead: boolean): NormalizedBill['nextVote'] {
  if (decided || dead) return null;
  const firstPassed = actions.some((a) => /first reading/i.test(a.action) && a.voteDetails && PASSED.test(a.voteDetails.voteResult ?? ''));
  return firstPassed ? { date: null, label: 'Passed its first vote; final vote expected at an upcoming legislative meeting' } : null;
}

/** Bill numbers like B26-0412 mentioned in an agenda's text. */
export function billNumbersIn(text: string): string[] {
  return [...new Set([...text.matchAll(/\bB\s?(\d{2})\s?-\s?(\d{1,4})\b/g)].map((m) => `B${m[1]}-${m[2]!.padStart(4, '0')}`))];
}

export function dcLimsAdapter(
  opts: { apiKey: string; now?: () => Date; extract?: typeof extractDocument },
  http = new Http(),
): SourceAdapter {
  const headers = { Authorization: opts.apiKey };
  const now = opts.now ?? (() => new Date());
  const listings = new Map<string, LimsListing>();

  return {
    // LIMS has no simple roster endpoint we rely on; members come from roll calls.
    async members(): Promise<NormalizedMember[] | null> {
      return null;
    },

    async listBills(since) {
      const out: BillListing[] = [];
      const first = councilPeriod(since);
      const last = councilPeriod(now());
      for (let period = first; period <= last; period++) {
        const rows =
          (await http.json<LimsListing[]>(`${BASE}/BulkData/${BILLS_CATEGORY}/${period}`, { method: 'POST', headers })) ?? [];
        for (const leg of rows) {
          if (isCeremonial(leg.title)) continue;
          const lastAction = latest(leg.legislationHistory);
          if (lastAction && (toDate(lastAction.actionDate) ?? '') < since.toISOString().slice(0, 10)) continue;
          listings.set(leg.legislationNumber, leg);
          out.push({
            externalId: leg.legislationNumber,
            hash: `${leg.legislationHistory.length}|${lastAction?.actionDescription ?? ''}|${leg.lawNumber ?? ''}`,
          });
        }
      }
      return out;
    },

    // Legislative meeting agendas (PDFs). DC doesn't always post them, so this is a bonus signal;
    // stage-based "final vote expected" covers bills without a posted agenda.
    async agenda(at: Date): Promise<AgendaEntry[]> {
      const today = at.toISOString().slice(0, 10);
      const rows =
        (await http.json<LimsListing[]>(`${BASE}/BulkData/${AGENDA_CATEGORY}/${councilPeriod(at)}`, { method: 'POST', headers })) ?? [];
      const upcoming = rows.filter((r) => {
        const d = toDate((r as unknown as { introductionDate?: string }).introductionDate ?? r.legislationHistory[0]?.actionDate);
        return d && d >= today;
      });
      const out: AgendaEntry[] = [];
      for (const a of upcoming) {
        const date = toDate((a as unknown as { introductionDate?: string }).introductionDate ?? a.legislationHistory[0]?.actionDate)!;
        const pdf = a.legislationHistory.find((h) => h.downloadURL)?.downloadURL;
        if (!pdf) continue;
        const doc = await (opts.extract ?? extractDocument)(pdf).catch(() => null);
        for (const n of billNumbersIn(doc?.text ?? '')) {
          out.push({ externalId: n, date, label: `On the ${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} legislative meeting agenda` });
        }
      }
      return out;
    },

    async bill(number) {
      const leg = listings.get(number);
      const details = await http.json<LimsDetails>(`${BASE}/LegislationDetails/${encodeURIComponent(number)}`, { headers });
      if (!leg && !details) return null;

      const history = leg?.legislationHistory ?? [];
      const introduced = history.find((h) => /introduced/i.test(h.actionDescription)) ?? history[0];
      const lastAction = latest(history);
      const actions = details?.actions ?? [];
      const final = pickFinalAction(actions, details?.subCategory);
      const sourceUrl = `https://lims.dccouncil.gov/Legislation/${number}`;

      const abs = (u: string) => (u.startsWith('http') ? u : `https://lims.dccouncil.gov/${u.replace(/^\//, '')}`);
      const historyDocs = history
        .filter((h) => h.downloadURL && h.downloadURL.includes('download'))
        .map((h) => ({ label: h.actionDescription, url: abs(h.downloadURL!) }));
      const intro = details?.legislationDocument ? [{ label: 'Introduced bill text', url: details.legislationDocument }] : [];
      const reports = (details?.committeeMarkup ?? [])
        .filter((m) => m.committeeReport)
        .map((m) => ({ label: 'Committee report', url: m.committeeReport! }));

      // Latest version of the text first: enrolled > engrossed > committee print > introduced.
      const versioned = (kind: RegExp) =>
        actions
          .filter((a) => a.attachment && kind.test(`${a.attachmentType ?? ''} ${a.attachment}`))
          .map((a) => ({ label: a.action.trim(), url: a.attachment! }));
      const prints = (details?.committeeMarkup ?? [])
        .filter((m) => m.committeePrint)
        .map((m) => ({ label: 'Committee print', url: m.committeePrint! }));
      const textDocs = [
        ...versioned(/enrollment|enrolled/i).reverse(),
        ...versioned(/engrossment|engrossed/i).reverse(),
        ...prints.reverse(),
        ...intro,
      ];

      const committees = [
        ...(details?.committeesReferredTo ?? []),
        ...(details?.committeeReReferral ?? []).flatMap((r) => r.committeeName ?? []),
      ].map((c) => c.trim());

      const summary = cleanSummary(details?.additionalInformation);
      const title = (leg?.title ?? number).trim();
      return {
        externalId: number,
        fileNumber: number,
        title,
        officialTitle: title,
        billType: details?.subCategory ?? 'Bill',
        status: lastAction ? cleanStatus(lastAction.actionDescription) : (details?.status ?? null),
        introducedOn: toDate(details?.introductionDate) ?? (introduced ? toDate(introduced.actionDate) : null),
        decidedOn: final ? toDate(final.actionDate) : null,
        outcome: final ? (PASSED.test(final.voteDetails!.voteResult!) ? 'passed' : 'failed') : null,
        sourceUrl,
        documents: dedupe([...intro, ...historyDocs, ...reports]),
        sponsors: [...(details?.introducers ?? []), ...(details?.coIntroducers ?? []), ...(details?.coSponsors ?? [])].map((p) =>
          firstLast(p.memberName),
        ),
        votes: (final?.voteDetails?.votes ?? []).map((v) => ({
          memberExternalId: nameSlug(v.councilMember),
          memberName: v.councilMember.trim(),
          vote: normalizeVote(v.vote === 'Recused' ? 'abstain' : v.vote === 'Present' ? 'other' : v.vote),
        })),
        dead: !final && (!!details?.withdrawnDate || (!!lastAction && DEAD.test(lastAction.actionDescription))),
        nextVote: stageOf(actions, !!final, !final && (!!details?.withdrawnDate || (!!lastAction && DEAD.test(lastAction.actionDescription)))),
        committees: [...new Set(committees)],
        officialSummary: summary ? { text: summary, label: 'Council bill summary', url: sourceUrl } : null,
        textDocs: dedupe([...textDocs, ...reports]).slice(0, 3),
        // The latest committee report holds the hearing record (who testified for and against).
        recordDoc: reports.length ? reports[reports.length - 1]! : null,
      } satisfies NormalizedBill;
    },
  };
}

function dedupe<T extends { url: string }>(xs: T[]): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true)));
}

function latest(h: LimsHistory[]): LimsHistory | undefined {
  return [...h].sort((a, b) => (toDate(a.actionDate) ?? '').localeCompare(toDate(b.actionDate) ?? '')).at(-1);
}
