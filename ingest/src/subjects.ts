// Subject taxonomy (must match public.subjects) and free, rule-based tagging.

export const SUBJECTS = {
  housing: 'Housing',
  transportation: 'Transportation',
  public_safety: 'Public safety',
  budget_taxes: 'Budget & taxes',
  land_use: 'Land use & zoning',
  environment: 'Environment & climate',
  health: 'Health',
  education: 'Education & youth',
  labor: 'Workers & labor',
  business: 'Business & economy',
  parks_culture: 'Parks, arts & culture',
  social_services: 'Homelessness & services',
  infrastructure: 'Utilities & infrastructure',
  civil_rights: 'Civil rights',
  government: 'Government & elections',
} as const;

export type SubjectId = keyof typeof SUBJECTS;
export const SUBJECT_IDS = Object.keys(SUBJECTS) as SubjectId[];
export const isSubject = (s: string): s is SubjectId => s in SUBJECTS;

/** Committee name fragments -> subjects. Matched case-insensitively against any committee a bill went to. */
const COMMITTEE_RULES: [RegExp, SubjectId[]][] = [
  [/housing|tenant|land use.*housing/i, ['housing']],
  [/transportation|transit|mobility/i, ['transportation']],
  [/environment|climate|sustainab|energy/i, ['environment']],
  [/public safety|judiciary|police|criminal|fire/i, ['public_safety']],
  [/budget|finance|revenue|appropriations/i, ['budget_taxes']],
  [/land use|planning|zoning/i, ['land_use']],
  [/health/i, ['health']],
  [/education|youth|schools|libraries/i, ['education']],
  [/labor|workforce|workers/i, ['labor']],
  [/business|economic development|small business/i, ['business']],
  [/parks|recreation|arts|culture/i, ['parks_culture']],
  [/human services|homeless|social services/i, ['social_services']],
  [/public works|utilities|facilities|infrastructure|city light|public utilities/i, ['infrastructure']],
  [/civil rights|equity|human rights|immigra/i, ['civil_rights']],
  [/government operations|elections|ethics|executive administration|rules|governance/i, ['government']],
];

/** Keyword rules over the title and official summary. Each needs a word-boundary match. */
const KEYWORD_RULES: [RegExp, SubjectId][] = [
  [/\b(housing|tenant|rent(al|s)?|landlord|eviction|affordable dwelling|homeowner|condominium|apartment)/i, 'housing'],
  [/\b(traffic|transit|bus(es)?|bicycl|bike|pedestrian|parking|vehicle|street ?car|roadway|sidewalk|metro|rideshare|scooter|micromobility)/i, 'transportation'],
  [/\b(police|crime|criminal|firearm|gun|public safety|correction|jail|sentenc|violence|fire department|emergency medical)/i, 'public_safety'],
  [/\b(budget|tax(es|ation)?|revenue|appropriat|fiscal year|bond(s)?|levy|fee(s)?)\b/i, 'budget_taxes'],
  [/\b(zoning|land use|comprehensive plan|planning code|development standards|rezon)/i, 'land_use'],
  [/\b(climate|environment|emission|energy|solar|green|tree(s)?|stormwater|waste|recycl|pollut)/i, 'environment'],
  [/\b(health|medical|hospital|cannabis|opioid|mental health|medicaid|insurance|disease|pharmac)/i, 'health'],
  [/\b(school|education|student|youth|child ?care|library|libraries|universit|teacher)/i, 'education'],
  [/\b(worker|wage|employ|labor|leave act|collective bargaining|union)/i, 'labor'],
  [/\b(business|license|licensing|retail|commerce|economic development|contract(or)?s?|procurement|small business)/i, 'business'],
  [/\b(park(s)?|recreation|arts?|museum|cultur|historic|music|festival|sports)\b/i, 'parks_culture'],
  [/\b(homeless|shelter|human services|food assistance|social services|senior(s)?|disabilit)/i, 'social_services'],
  [/\b(water|sewer|utility|utilities|electric|broadband|infrastructure|public works|facility|facilities)\b/i, 'infrastructure'],
  [/\b(civil rights|discriminat|equity|immigra|human rights|voting rights|language access)/i, 'civil_rights'],
  [/\b(election|ethics|campaign|council rules|charter|government operations|transparency|open meetings|lobby)/i, 'government'],
];

/** Committees that say nothing about the topic (e.g. DC's "Committee of the Whole"). */
const UNINFORMATIVE = /committee of the whole|retained by the council|full council|city council$|board of supervisors$/i;

export function tagByRules(input: { committees: string[]; title: string; officialTitle: string; officialSummary?: string | null }): SubjectId[] {
  const scores = new Map<SubjectId, number>();
  const add = (s: SubjectId, w: number) => scores.set(s, (scores.get(s) ?? 0) + w);

  for (const c of input.committees) {
    if (UNINFORMATIVE.test(c)) continue;
    for (const [re, subs] of COMMITTEE_RULES) if (re.test(c)) subs.forEach((s) => add(s, 3));
  }
  const text = `${input.title}\n${input.officialTitle}\n${input.officialSummary ?? ''}`;
  for (const [re, s] of KEYWORD_RULES) {
    const hits = text.match(new RegExp(re.source, 'gi'))?.length ?? 0;
    if (hits) add(s, Math.min(hits, 3));
  }
  return [...scores]
    .filter(([, w]) => w >= 2 || scores.size === 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([s]) => s);
}
