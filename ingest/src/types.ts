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
}
