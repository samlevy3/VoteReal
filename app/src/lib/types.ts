export type CouncilVote = 'yes' | 'no' | 'absent' | 'excused' | 'abstain' | 'other';

export interface Jurisdiction {
  id: string;
  name: string;
  body_name: string;
  member_noun: string;
  source_url: string;
  sort_order: number;
}

export interface Subject {
  id: string;
  label: string;
  sort_order: number;
}

export interface AiSummary {
  one_liner: string;
  bullets: string[];
  who_it_affects: string;
  yes_means: string;
  no_means: string;
}

export interface Bill {
  id: string;
  jurisdiction_id: string;
  file_number: string;
  title: string;
  official_title: string;
  bill_type: string;
  status: string | null;
  introduced_on: string | null;
  decided_on: string | null;
  outcome: 'passed' | 'failed' | null;
  source_url: string;
  documents: { label: string; url: string }[];
  sponsors: string[];
  subjects: string[];
  official_summary: string | null;
  official_summary_label: string | null;
  official_summary_url: string | null;
  ai_summary: AiSummary | null;
}

export interface Member {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  website: string | null;
  active: boolean;
}

export interface CouncilVoteRow {
  vote: CouncilVote;
  members: Member;
}

export interface UserVote {
  bill_id: string;
  vote: boolean;
  before_decision: boolean;
  created_at: string;
}

export interface Profile {
  id: string;
  jurisdiction_id: string;
  notify_new: boolean;
  notify_decided: boolean;
}

export interface Alignment {
  member_id: string;
  name: string;
  title: string | null;
  active: boolean;
  agreed: number;
  compared: number;
}
