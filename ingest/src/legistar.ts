// Granicus Legistar Web API adapter (Seattle, San Francisco, and most US cities).
// Docs: https://webapi.legistar.com/Help  · Examples: https://webapi.legistar.com/Home/Examples
import { Http } from './http.ts';
import { clean, LEGISTAR_USER_AGENT } from './documents.ts';
import { isCeremonial, normalizeVote, shortTitle, toDate } from './normalize.ts';
import type { AgendaEntry, BillListing, NormalizedBill, NormalizedMember, SourceAdapter } from './types.ts';

export { LEGISTAR_USER_AGENT };

export interface LegistarConfig {
  /** Subdomain of <client>.legistar.com, e.g. 'seattle', 'sfgov'. */
  client: string;
  /** Name of the full legislative body as Legistar spells it. */
  bodyName: string;
  /** MatterTypeName values to include. */
  matterTypes: string[];
  /** Friendlier labels for matter types. */
  typeLabels?: Record<string, string>;
  /** Optional API token (some Legistar clients require one; Seattle and SF don't). */
  token?: string;
  /** Undecided bills with these statuses are skipped (e.g. filed but never heard), for councils that file thousands. */
  skipStatuses?: RegExp;
  /** Titles to leave out: items residents can't judge from a listing (e.g. single-lot land use actions). */
  skipTitles?: RegExp;
  /** People listed on the body who don't vote on bills (e.g. a public advocate), by title. */
  nonVotingTitles?: RegExp;
  /** Public page for a bill, when the usual LegislationDetail link doesn't work for this city. */
  billUrl?: (fileNumber: string) => string;
  /** Attachment name of the city's own plain-language summary (e.g. SF "Legislative Digest"). */
  summaryDocPattern?: RegExp;
  /** Label to show for that summary. */
  summaryLabel?: string;
  /** The bill text is in the API's own text records, not an attachment. */
  textInApi?: boolean;
  /** Attachment names that hold the bill text itself. */
  textDocPattern?: RegExp;
}

// Subset of Legistar fields we use.
interface Matter {
  MatterId: number;
  MatterGuid: string;
  MatterFile: string | null;
  MatterName: string | null;
  MatterTitle: string | null;
  MatterTypeName: string;
  MatterStatusName: string | null;
  MatterIntroDate: string | null;
  MatterLastModifiedUtc: string;
  MatterBodyName?: string | null;
  MatterVersion?: string | null;
}
interface MatterHistory {
  MatterHistoryId: number;
  MatterHistoryActionDate: string | null;
  MatterHistoryActionName: string | null;
  MatterHistoryActionBodyName: string | null;
  MatterHistoryPassedFlag: number | null;
  MatterHistoryRollCallFlag: number | null;
}
interface Vote {
  VotePersonId: number;
  VotePersonName: string;
  VoteValueName: string | null;
}
interface Sponsor {
  MatterSponsorName: string;
  MatterSponsorSequence: number | null;
}
interface Attachment {
  MatterAttachmentName: string;
  MatterAttachmentHyperlink: string;
  MatterAttachmentShowOnInternetPage?: boolean;
}
interface LegistarEvent {
  EventId: number;
  EventDate: string;
  EventBodyName: string;
}
interface EventItem {
  EventItemMatterId: number | null;
}
interface Body {
  BodyId: number;
  BodyName: string;
}
interface OfficeRecord {
  OfficeRecordPersonId: number;
  OfficeRecordFullName: string;
  OfficeRecordTitle: string | null;
  OfficeRecordEmail: string | null;
  OfficeRecordStartDate: string | null;
  OfficeRecordEndDate: string | null;
}
interface Person {
  PersonId: number;
  PersonFullName: string;
  PersonEmail: string | null;
  PersonWWW: string | null;
}

const NOT_COMMITTEE = /mayor|clerk|executive|attorney|department|office of/i;
const FINAL_ACTION = /pass|adopt|approv|fail|defeat|reject|denied/i;
// "Passed as amended" is a final vote; a vote on an amendment isn't.
const AS_AMENDED = /\b(pass|adopt|approv)\w* as amended\b/i;
// "Disapproved" passes with yes votes meaning no, so it can't be compared with a resident's vote.
const NOT_FINAL = /disapprov|first reading|amend|continu|refer|reconsider|table|substitut|veto/i;
const DEAD_STATUS = /did not pass|disapproved|retired|withdrawn|filed|tabled|killed|died|vetoed|expired/i;
const PAGE = 1000;

export function legistarAdapter(cfg: LegistarConfig, http = new Http({ userAgent: LEGISTAR_USER_AGENT })): SourceAdapter {
  const api = `https://webapi.legistar.com/v1/${cfg.client}`;
  const web = `https://${cfg.client}.legistar.com`;

  const get = <T>(path: string, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params);
    if (cfg.token) qs.set('token', cfg.token);
    const q = qs.toString();
    return http.json<T>(`${api}${path}${q ? `?${q}` : ''}`);
  };

  const odataString = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const odataDate = (d: Date) => `datetime'${d.toISOString().slice(0, 19)}'`;

  return {
    async members() {
      const bodies = (await get<Body[]>('/bodies', { $filter: `BodyName eq ${odataString(cfg.bodyName)}` })) ?? [];
      const body = bodies[0];
      if (!body) throw new Error(`Legistar ${cfg.client}: body "${cfg.bodyName}" not found`);
      const now = new Date();
      const records =
        (await get<OfficeRecord[]>('/officerecords', {
          $filter: `OfficeRecordBodyId eq ${body.BodyId} and OfficeRecordStartDate le ${odataDate(now)} and OfficeRecordEndDate ge ${odataDate(now)}`,
        })) ?? [];

      const byPerson = new Map<number, OfficeRecord>();
      for (const r of records) byPerson.set(r.OfficeRecordPersonId, r);

      const out: NormalizedMember[] = [];
      for (const r of byPerson.values()) {
        if (r.OfficeRecordTitle && cfg.nonVotingTitles?.test(r.OfficeRecordTitle)) continue;
        const p = await get<Person>(`/persons/${r.OfficeRecordPersonId}`);
        out.push({
          externalId: String(r.OfficeRecordPersonId),
          name: (p?.PersonFullName ?? r.OfficeRecordFullName).replace(/\s+/g, ' ').trim(),
          // A sitting member can't also be the mayor; Seattle's data has mislabeled one.
          title: /^mayor$/i.test(r.OfficeRecordTitle ?? '') ? null : r.OfficeRecordTitle,
          email: r.OfficeRecordEmail ?? p?.PersonEmail ?? null,
          website: p?.PersonWWW ?? null,
          active: true,
        });
      }
      return out;
    },

    async listBills(since) {
      const types = cfg.matterTypes.map((t) => `MatterTypeName eq ${odataString(t)}`).join(' or ');
      const filter = `MatterLastModifiedUtc ge ${odataDate(since)} and (${types})`;
      const out: BillListing[] = [];
      for (let skip = 0; ; skip += PAGE) {
        const page =
          (await get<Matter[]>('/matters', {
            $filter: filter,
            $orderby: 'MatterLastModifiedUtc desc',
            $top: String(PAGE),
            $skip: String(skip),
          })) ?? [];
        for (const m of page) {
          if (cfg.skipStatuses?.test(m.MatterStatusName ?? '')) continue;
          if (cfg.skipTitles?.test(m.MatterName ?? m.MatterTitle ?? '')) continue;
          if (isCeremonial(`${m.MatterName ?? ''} ${m.MatterTitle ?? ''}`)) continue;
          out.push({ externalId: String(m.MatterId), hash: `${m.MatterLastModifiedUtc}|${m.MatterStatusName ?? ''}` });
        }
        if (page.length < PAGE) break;
      }
      return out;
    },

    // Upcoming full-body meetings in the next three weeks, and the matters on their agendas.
    async agenda(at: Date): Promise<AgendaEntry[]> {
      const end = new Date(at.getTime() + 21 * 86_400_000);
      const events =
        (await get<LegistarEvent[]>('/events', {
          $filter: `EventBodyName eq ${odataString(cfg.bodyName)} and EventDate ge ${odataDate(new Date(at.toISOString().slice(0, 10)))} and EventDate le ${odataDate(end)}`,
        })) ?? [];
      const out: AgendaEntry[] = [];
      for (const ev of events) {
        const date = toDate(ev.EventDate)!;
        const label = `On the ${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${cfg.bodyName} agenda`;
        const items = (await get<EventItem[]>(`/events/${ev.EventId}/eventitems`)) ?? [];
        for (const it of items) if (it.EventItemMatterId) out.push({ externalId: String(it.EventItemMatterId), date, label });
      }
      return out;
    },

    async bill(externalId) {
      const m = await get<Matter>(`/matters/${externalId}`);
      if (!m) return null;

      const [histories, sponsors, attachments] = await Promise.all([
        get<MatterHistory[]>(`/matters/${externalId}/histories`).then((x) => x ?? []),
        get<Sponsor[]>(`/matters/${externalId}/sponsors`).then((x) => x ?? []),
        get<Attachment[]>(`/matters/${externalId}/attachments`).then((x) => x ?? []),
      ]);

      const final = pickFinalAction(histories, cfg.bodyName);
      const firstReading = histories.some(
        (h) => (h.MatterHistoryActionBodyName ?? '').toLowerCase().includes(cfg.bodyName.toLowerCase()) &&
          /first reading/i.test(h.MatterHistoryActionName ?? '') && h.MatterHistoryPassedFlag === 1,
      );
      const votes = final ? ((await get<Vote[]>(`/eventitems/${final.MatterHistoryId}/votes`)) ?? []) : [];

      const official = (m.MatterTitle ?? m.MatterName ?? m.MatterFile ?? '').trim();
      const status = m.MatterStatusName;
      const visible = attachments.filter((a) => a.MatterAttachmentHyperlink && a.MatterAttachmentShowOnInternetPage !== false);
      const body = cfg.bodyName.toLowerCase();
      const committees = [
        ...histories.map((h) => h.MatterHistoryActionBodyName ?? ''),
        m.MatterBodyName ?? '',
      ].filter((c) => c && !c.toLowerCase().includes(body) && !NOT_COMMITTEE.test(c));
      const summaryAttachment = cfg.summaryDocPattern ? visible.findLast((a) => cfg.summaryDocPattern!.test(a.MatterAttachmentName)) : undefined;
      const textAttachments = visible.filter((a) => (cfg.textDocPattern ?? /ordinance|resolution|legislation|bill text/i).test(a.MatterAttachmentName));
      // Some cities (Seattle) keep the text in the API instead of attaching it. Versions are listed oldest first.
      let fullText: string | null = null;
      if (cfg.textInApi && !(status && DEAD_STATUS.test(status))) {
        const versions = (await get<{ Key: string; Value: string }[]>(`/matters/${externalId}/versions`)) ?? [];
        const latest = versions.find((v) => v.Value === m.MatterVersion) ?? versions.at(-1);
        const t = latest ? await get<{ MatterTextPlain: string | null }>(`/matters/${externalId}/texts/${latest.Key}`) : null;
        fullText = t?.MatterTextPlain ? clean(t.MatterTextPlain) : null;
      }
      return {
        externalId: String(m.MatterId),
        fullText,
        fileNumber: m.MatterFile ?? String(m.MatterId),
        // Some cities put the file number in the name field.
        title: shortTitle(m.MatterName?.trim() === m.MatterFile?.trim() ? null : m.MatterName, official),
        officialTitle: official,
        billType: cfg.typeLabels?.[m.MatterTypeName] ?? m.MatterTypeName,
        status,
        introducedOn: toDate(m.MatterIntroDate),
        decidedOn: final ? toDate(final.MatterHistoryActionDate) : null,
        outcome: final ? (final.MatterHistoryPassedFlag === 1 ? 'passed' : 'failed') : null,
        sourceUrl: (m.MatterFile && cfg.billUrl?.(m.MatterFile)) || `${web}/LegislationDetail.aspx?ID=${m.MatterId}&GUID=${m.MatterGuid}`,
        documents: visible.map((a) => ({ label: a.MatterAttachmentName, url: a.MatterAttachmentHyperlink })),
        committees: [...new Set(committees)],
        summaryDoc: summaryAttachment
          ? { label: cfg.summaryLabel ?? summaryAttachment.MatterAttachmentName, url: summaryAttachment.MatterAttachmentHyperlink }
          : null,
        textDocs: [...textAttachments].reverse().map((a) => ({ label: a.MatterAttachmentName, url: a.MatterAttachmentHyperlink })).slice(0, 2),
        sponsors: [...sponsors]
          .sort((a, b) => (a.MatterSponsorSequence ?? 0) - (b.MatterSponsorSequence ?? 0))
          .map((s) => s.MatterSponsorName),
        votes: votes.map((v) => ({
          memberExternalId: String(v.VotePersonId),
          memberName: v.VotePersonName,
          vote: normalizeVote(v.VoteValueName),
        })),
        dead: !final && !!status && DEAD_STATUS.test(status),
        nextVote: !final && firstReading && !(status && DEAD_STATUS.test(status))
          ? { date: null, label: 'Passed its first reading; final vote expected at an upcoming meeting' }
          : null,
      } as NormalizedBill;
    },
  };
}

/** Latest full-body action that decided the matter (not a first reading or amendment). */
export function pickFinalAction(histories: MatterHistory[], bodyName: string): MatterHistory | null {
  const body = bodyName.toLowerCase();
  const candidates = histories.filter(
    (h) =>
      h.MatterHistoryPassedFlag !== null &&
      (h.MatterHistoryActionBodyName ?? '').toLowerCase().includes(body) &&
      FINAL_ACTION.test(h.MatterHistoryActionName ?? '') &&
      !NOT_FINAL.test((h.MatterHistoryActionName ?? '').replace(AS_AMENDED, 'passed')),
  );
  candidates.sort((a, b) => (a.MatterHistoryActionDate ?? '').localeCompare(b.MatterHistoryActionDate ?? ''));
  return candidates.at(-1) ?? null;
}
