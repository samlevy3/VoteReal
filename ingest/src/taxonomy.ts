// Who a bill affects, and finer subtopics under each subject. Must match public.impact_areas and
// public.subtopics (the schema test checks). Both are assigned by the AI step; there are no rules for them.
import type { SubjectId } from './subjects.ts';

export const IMPACTS = {
  renters: 'Renters',
  homeowners: 'Homeowners & landlords',
  families: 'Families with kids',
  students: 'Students',
  seniors: 'Seniors',
  disabilities: 'People with disabilities',
  workers: 'Workers',
  small_business: 'Small businesses',
  drivers: 'Drivers',
  transit_riders: 'Transit riders',
  walk_bike: 'People walking & biking',
  low_income: 'Low-income residents',
  unhoused: 'People experiencing homelessness',
  immigrants: 'Immigrants',
} as const;

/** What counts, for the AI. A group is tagged only when the bill is aimed at it specifically. */
export const IMPACT_HINTS: Record<keyof typeof IMPACTS, string> = {
  renters: 'tenants: rent, leases, evictions, tenant protections',
  homeowners: 'property owners or landlords: property tax, owner duties, condo rules',
  families: 'parents and children: child care, child benefits, school-age kids',
  students: 'people enrolled in school or college',
  seniors: 'older adults specifically',
  disabilities: 'disabled people specifically: accessibility, disability services',
  workers: 'employees: wages, benefits, workplace rules (including government employees as workers)',
  small_business: 'small or local businesses: licenses, fees, rules they must follow, grants to them',
  drivers: 'people driving: traffic tickets, parking, vehicle rules, auto insurance',
  transit_riders: 'bus and rail riders: fares, service, Metro',
  walk_bike: 'pedestrians and cyclists: sidewalks, bike lanes, crossings',
  low_income: 'residents with low incomes: benefits, assistance, affordable housing, fee relief',
  unhoused: 'people experiencing homelessness: shelter, homeless services',
  immigrants: 'immigrants specifically: immigration status, language access, immigrant protections',
};

/** Words that must appear in the quoted evidence before a group is tagged. */
export const IMPACT_WORDS: Record<keyof typeof IMPACTS, RegExp> = {
  // Not bare "rental": car rentals aren't tenants.
  renters: /tenan|\brenters?\b|rental (unit|housing|propert|assist|agreement)|rent (increase|control|stabil)|residential lease|evict/i,
  homeowners: /homeowner|landlord|housing provider|property owner|owner of (the |a )?(real )?property|real property tax|condominium|unit owner|mortgag|homestead|owner-occup/i,
  families: /child|parent|famil|minor|guardian|infant|pupil|foster/i,
  students: /student|college|universit|postsecondary|pupil/i,
  seniors: /senior|elder|older adult|aged? (6|7)\d|(6|7)\d years/i,
  disabilities: /disab|wheelchair|accessib|special education|blind|deaf/i,
  workers: /employee|worker|wage|labor|apprentice|occupation|licensee|member of the (police|fire)|personnel/i,
  small_business: /small business|local business|business enterprise|establishment|restaurant|retailer|vendor|contractor|licensee|merchant/i,
  drivers: /driver|motor vehicle|motorist|parking|traffic|vehicle (owner|registration)|operator/i,
  transit_riders: /\b(transit|metro(rail|bus)?|wmata|bus(es)?|rail|riders?)\b/i,
  walk_bike: /pedestrian|bicycl|cyclist|sidewalk|crosswalk|bike/i,
  low_income: /low[- ]income|lower[- ]income|moderate[- ]income|median family income|affordable|poverty|medicaid|snap|tanf|voucher|public benefit|needs-based|income[- ]eligible|financial assistance|utility affordability/i,
  unhoused: /homeless|unhoused|shelter/i,
  immigrants: /immigra|non-?citizen|undocumented|lawfully present|limited english|language access|refugee|asylum/i,
};

export type ImpactId = keyof typeof IMPACTS;
export const IMPACT_IDS = Object.keys(IMPACTS) as ImpactId[];
export const isImpact = (s: string): s is ImpactId => s in IMPACTS;

export const SUBTOPICS = {
  rent_tenants: ['housing', 'Rent & tenant rights'],
  affordable_housing: ['housing', 'Affordable housing'],
  homeownership: ['housing', 'Homeownership & condos'],
  transit: ['transportation', 'Public transit'],
  traffic_safety: ['transportation', 'Traffic safety'],
  parking: ['transportation', 'Parking & curbs'],
  bike_walk: ['transportation', 'Biking & walking'],
  policing: ['public_safety', 'Policing'],
  courts_corrections: ['public_safety', 'Courts & corrections'],
  violence_prevention: ['public_safety', 'Violence prevention'],
  fire_ems: ['public_safety', 'Fire & emergency services'],
  taxes: ['budget_taxes', 'Taxes & tax breaks'],
  fees_fines: ['budget_taxes', 'Fees & fines'],
  spending: ['budget_taxes', 'Budget & spending'],
  bonds_financing: ['budget_taxes', 'Bonds & financing'],
  zoning: ['land_use', 'Zoning'],
  development: ['land_use', 'Development projects'],
  public_land: ['land_use', 'Public land & property sales'],
  historic_preservation: ['land_use', 'Historic preservation'],
  climate_energy: ['environment', 'Climate & energy'],
  waste: ['environment', 'Trash & recycling'],
  pollution: ['environment', 'Air & water quality'],
  trees_green: ['environment', 'Trees & green space'],
  healthcare_access: ['health', 'Healthcare access'],
  mental_health: ['health', 'Mental health'],
  substance_use: ['health', 'Drugs & substance use'],
  public_health: ['health', 'Public health'],
  k12: ['education', 'K-12 schools'],
  early_childhood: ['education', 'Child care & early learning'],
  higher_ed: ['education', 'College & job training'],
  youth_programs: ['education', 'Youth programs'],
  wages_benefits: ['labor', 'Wages & benefits'],
  workplace_rules: ['labor', 'Workplace rules & safety'],
  public_workforce: ['labor', 'Government employees'],
  licensing: ['business', 'Business licenses & permits'],
  alcohol_nightlife: ['business', 'Alcohol & nightlife'],
  economic_development: ['business', 'Economic development & incentives'],
  consumer_protection: ['business', 'Consumer protection'],
  parks_rec: ['parks_culture', 'Parks & recreation'],
  arts_events: ['parks_culture', 'Arts, events & festivals'],
  sports_venues: ['parks_culture', 'Stadiums & sports'],
  homeless_services: ['social_services', 'Homelessness services'],
  food_basic_needs: ['social_services', 'Food & basic needs'],
  public_benefits: ['social_services', 'Public benefits'],
  utilities: ['infrastructure', 'Water, power & utilities'],
  broadband: ['infrastructure', 'Internet & broadband'],
  public_buildings: ['infrastructure', 'Public buildings & facilities'],
  discrimination: ['civil_rights', 'Discrimination & equal rights'],
  immigrant_rights: ['civil_rights', 'Immigrant rights'],
  privacy: ['civil_rights', 'Privacy & surveillance'],
  language_access: ['civil_rights', 'Language access'],
  elections: ['government', 'Elections & voting'],
  ethics_transparency: ['government', 'Ethics & transparency'],
  agencies_boards: ['government', 'Agencies & boards'],
  council_rules: ['government', 'Council procedures'],
} as const satisfies Record<string, readonly [SubjectId, string]>;

export type SubtopicId = keyof typeof SUBTOPICS;
export const SUBTOPIC_IDS = Object.keys(SUBTOPICS) as SubtopicId[];
export const isSubtopic = (s: string): s is SubtopicId => s in SUBTOPICS;
export const subtopicParent = (s: SubtopicId): SubjectId => SUBTOPICS[s][0];

/** SQL seed rows, used to generate the migration and checked by the schema test. */
export function seedSql(): string {
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const impacts = IMPACT_IDS.map((id, i) => `  (${q(id)}, ${q(IMPACTS[id])}, ${i + 1})`).join(',\n');
  const subs = SUBTOPIC_IDS.map((id, i) => `  (${q(id)}, ${q(SUBTOPICS[id][0])}, ${q(SUBTOPICS[id][1])}, ${i + 1})`).join(',\n');
  return `insert into public.impact_areas (id, label, sort_order) values\n${impacts}\non conflict (id) do update set label = excluded.label, sort_order = excluded.sort_order;\n\n` +
    `insert into public.subtopics (id, subject_id, label, sort_order) values\n${subs}\non conflict (id) do update set subject_id = excluded.subject_id, label = excluded.label, sort_order = excluded.sort_order;\n`;
}
