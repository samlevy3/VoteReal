export type CouncilVote = 'yes' | 'no' | 'absent' | 'excused' | 'abstain' | 'other';

export interface NormalizedMember {
  externalId: string;
  name: string;
  title?: string | null;
  email?: string | null;
  website?: string | null;
  active: boolean;
}

export interface NormalizedBill {
  externalId: string;
  fileNumber: string;
  title: string;
  officialTitle: string;
  billType: string;
  status: string | null;
  introducedOn: string | null; // YYYY-MM-DD
  decidedOn: string | null; // YYYY-MM-DD, set when outcome is set
  outcome: 'passed' | 'failed' | null;
  sourceUrl: string;
  documents: { label: string; url: string }[];
  sponsors: string[];
  /** Final full-body roll call. Empty when undecided. */
  votes: { memberExternalId: string; memberName: string; vote: CouncilVote }[];
  /** Withdrawn/filed/tabled without a final vote: drop from the feed. */
  dead?: boolean;
  /** Committees the bill was referred to (used for subject tags). */
  committees?: string[];
  /** Plain-language summary the city itself published, when the source gives it as text. */
  officialSummary?: { text: string; label: string; url: string } | null;
  /** A document that holds the city's own plain-language summary (extracted by the pipeline). */
  summaryDoc?: { label: string; url: string } | null;
  /** Bill text documents, best first (latest version first). Used as AI input. */
  textDocs?: { label: string; url: string }[];
  /** Bill text the source gives directly, used when no document has it. */
  fullText?: string | null;
  /** Official record of public input (DC: the committee report, with hearing testimony and the Mayor's position). */
  recordDoc?: { label: string; url: string } | null;
  /** Where the bill stands relative to its next full-body vote (e.g. passed first reading). */
  nextVote?: { date: string | null; label: string } | null;
}

/** A bill on an upcoming meeting agenda of the full body. */
export interface AgendaEntry {
  externalId: string;
  date: string; // YYYY-MM-DD
  label: string;
}

/** A cheap fingerprint of a bill as listed, used to skip unchanged bills. */
export interface BillListing {
  externalId: string;
  hash: string;
}

export interface SourceAdapter {
  /** Current members of the legislative body, or null to derive members from roll calls. */
  members(): Promise<NormalizedMember[] | null>;
  /** Bills in scope that may have changed since `since`, with a fingerprint each. */
  listBills(since: Date): Promise<BillListing[]>;
  /** Full detail for one bill, including the final roll call if decided. */
  bill(externalId: string): Promise<NormalizedBill | null>;
  /** Bills scheduled for an upcoming full-body vote, if the source publishes agendas. */
  agenda?(now: Date): Promise<AgendaEntry[]>;
}
