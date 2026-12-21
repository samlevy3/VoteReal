// DC Council LIMS public API adapter.
// Base: https://lims.dccouncil.gov/api/v2/PublicData/  (requires an API key in the Authorization header;
// request one from the DC Council). Field names follow Open States' DC scraper.
import { Http } from './http.ts';
import { isCeremonial, nameSlug, normalizeVote, toDate } from './normalize.ts';
import type { BillListing, NormalizedBill, NormalizedMember, SourceAdapter } from './types.ts';

const BASE = 'https://lims.dccouncil.gov/api/v2/PublicData';
const BILLS_CATEGORY = 1; // /LegislationCategories: 1 = Bill, 6 = Resolution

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
  attachment: string | null;
  voteDetails: { voteResult: string | null; votes: LimsVote[] } | null;
}
interface LimsDetails {
  introducers?: { memberName: string }[];
  coIntroducers?: { memberName: string }[] | null;
  coSponsors?: { memberName: string }[] | null;
  actions?: LimsAction[] | null;
}

const PASSED = /approved|passed|adopted|enacted/i;
const DEAD = /withdrawn|disapproved|tabled/i;

/** DC council periods are two years; Period 1 began in 1975. */
export function councilPeriod(d: Date): number {
  return Math.floor((d.getUTCFullYear() - 1975) / 2) + 1;
}

export function dcLimsAdapter(opts: { apiKey: string; now?: () => Date }, http = new Http()): SourceAdapter {
  const headers = { Authorization: opts.apiKey };
  const now = opts.now ?? (() => new Date());
  const listings = new Map<string, LimsListing>();

  return {
    // LIMS has no simple roster endpoint we rely on; members are created from roll calls.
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

    async bill(number) {
      const leg = listings.get(number);
      const details = await http.json<LimsDetails>(`${BASE}/LegislationDetails/${encodeURIComponent(number)}`, { headers });
      if (!leg && !details) return null;

      const history = leg?.legislationHistory ?? [];
      const introduced = history.find((h) => /introduced/i.test(h.actionDescription)) ?? history[0];
      const lastAction = latest(history);

      const final = [...(details?.actions ?? [])]
        .filter((a) => a.voteDetails?.voteResult && !/first/i.test(a.action))
        .sort((a, b) => a.actionDate.localeCompare(b.actionDate))
        .at(-1);

      const docs = history
        .filter((h) => h.downloadURL && h.downloadURL.includes('download'))
        .map((h) => ({
          label: h.actionDescription,
          url: h.downloadURL!.startsWith('http') ? h.downloadURL! : `https://lims.dccouncil.gov/${h.downloadURL!.replace(/^\//, '')}`,
        }));

      const title = (leg?.title ?? number).trim();
      return {
        externalId: number,
        fileNumber: number,
        title,
        officialTitle: title,
        billType: 'Bill',
        status: lastAction ? cleanStatus(lastAction.actionDescription) : null,
        introducedOn: introduced ? toDate(introduced.actionDate) : null,
        decidedOn: final ? toDate(final.actionDate) : null,
        outcome: final ? (PASSED.test(final.voteDetails!.voteResult!) ? 'passed' : 'failed') : null,
        sourceUrl: `https://lims.dccouncil.gov/Legislation/${number}`,
        documents: docs,
        sponsors: [...(details?.introducers ?? []), ...(details?.coIntroducers ?? []), ...(details?.coSponsors ?? [])].map(
          (p) => p.memberName,
        ),
        votes: (final?.voteDetails?.votes ?? []).map((v) => ({
          memberExternalId: nameSlug(v.councilMember),
          memberName: v.councilMember.trim(),
          vote: normalizeVote(v.vote === 'Recused' ? 'abstain' : v.vote === 'Present' ? 'other' : v.vote),
        })),
        dead: !final && !!lastAction && DEAD.test(lastAction.actionDescription),
      } satisfies NormalizedBill;
    },
  };
}

/** "Public Hearing on B26-0090 View Public Hearing Record" -> "Public Hearing on B26-0090"; "Final Reading, CC " -> "Final Reading" */
export function cleanStatus(s: string): string {
  return s.replace(/\s+View\b.*$/i, '').replace(/,\s*CC\s*$/i, '').trim();
}

function latest(h: LimsHistory[]): LimsHistory | undefined {
  return [...h].sort((a, b) => (toDate(a.actionDate) ?? '').localeCompare(toDate(b.actionDate) ?? '')).at(-1);
}
