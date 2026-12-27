export type CouncilVote = 'yes' | 'no' | 'absent' | 'excused' | 'abstain' | 'other';

export interface Jurisdiction {
  id: string;
  name: string;
  body_name: string;
  member_noun: string;
  source_url: string;
  contact_url: string | null;
  sort_order: number;
}

export interface District {
  id: string;
  name: string;
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown };
  rep_name: string | null;
}

export interface Subject {
  id: string;
  label: string;
  sort_order: number;
}

/** A group of residents a bill affects ("Renters"). */
export type ImpactArea = Subject;

export interface Subtopic extends Subject {
  subject_id: string;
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
  contested: boolean;
  yes_count: number;
  no_count: number;
  routine: boolean;
  next_vote_on: string | null;
  next_vote_label: string | null;
  official_summary: string | null;
  official_summary_label: string | null;
  official_summary_url: string | null;
  ai_summary: AiSummary | null;
  /** Same policy filed as several bills (e.g. DC emergency/temporary/permanent) shares a key. */
  family_key: string | null;
  version_rank: number;
  /** Groups the bill directly affects, from the AI step. */
  impacts: string[];
  subtopics: string[];
  /** AI summary hidden after reader reports, until it's regenerated. */
  ai_hidden: boolean;
  /** Who supported or opposed it in the official hearing record (names checked against the report). */
  ai_record: AiRecord | null;
  /** What it would do vs. what it would cost or limit, written by AI from the bill text. */
  ai_tradeoffs: AiTradeoffs | null;
}

export type Stance = 'support' | 'oppose' | 'mixed' | 'neutral' | 'not_stated';
export interface Position {
  who: string;
  reason: string;
}
export interface AiRecord {
  executive: { stance: Stance; summary: string | null };
  support: Position[];
  oppose: Position[];
  mixed: Position[];
  /** Everyone on each side; `residents` of them spoke for themselves and are counted, not named. */
  totals: Record<'support' | 'oppose' | 'mixed', number>;
  residents: Record<'support' | 'oppose' | 'mixed', number>;
}
export interface AiTradeoffs {
  does: string[];
  costs: string[];
}

export interface Member {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  website: string | null;
  phone?: string | null;
  active: boolean;
  district_id?: string | null;
  seat?: 'district' | 'at_large' | null;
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

export type AlertMode = 'all' | 'follow' | 'none';
export const ALERT_LABELS: Record<AlertMode, string> = { all: 'Every bill', follow: 'What I follow', none: 'None' };
export interface CitySettings {
  /** New-bill alerts from this city. */
  alerts?: AlertMode;
  /** The person's district there, kept while they look at other cities. */
  district?: string;
}

export interface Profile {
  id: string;
  jurisdiction_id: string;
  /** What differs by city. A city that isn't listed sends no new-bill alerts. */
  city_settings: Record<string, CitySettings>;
  notify_new: boolean;
  notify_decided: boolean;
  notify_upcoming: boolean;
  district_id: string | null;
  /** With notify_new off: alert only for new bills affecting these groups or on these topics.
   *  These bills also come first on the vote screen. */
  notify_impacts: string[];
  notify_subjects: string[];
  /** With notify_new off: whether what they follow sends alerts at all. */
  notify_follows: boolean;
  /** Null until first-time setup is finished or skipped. */
  onboarded_at: string | null;
  /** Saved filters per screen ({ vote, history }); see useSavedFilters. */
  filters: Record<string, unknown>;
}

export interface Alignment {
  member_id: string;
  name: string;
  title: string | null;
  active: boolean;
  district_id: string | null;
  seat: 'district' | 'at_large' | null;
  agreed: number;
  compared: number;
  contested_agreed: number;
  contested_compared: number;
}

/** Open Seat users' votes on a bill. yes/no stay null until 10 people have voted. */
export interface Community {
  total: number;
  yes: number | null;
  no: number | null;
}

/** The match shown to people: contested votes once there are enough of them. */
export function matchOf(a: Pick<Alignment, 'agreed' | 'compared' | 'contested_agreed' | 'contested_compared'>) {
  if (a.contested_compared >= 3) return { agreed: a.contested_agreed, compared: a.contested_compared, contested: true };
  return { agreed: a.agreed, compared: a.compared, contested: false };
}
