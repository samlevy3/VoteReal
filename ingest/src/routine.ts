// Free rule for "routine" items: ceremonial naming, deadline extensions, appointments and
// technical housekeeping. Cities can add their own patterns; the AI step can override.

const COMMON: RegExp[] = [
  /\b(designation|naming|renaming|symbolic(ally)?|ceremonial)\b/i,
  /\b(way|street|square|alley|plaza|park|place|court|road|avenue|bridge|field|center|building) designation\b/i,
  /\bextension of (time|disposition|the deadline)\b|\bdisposition (authority )?extension\b|\bextension of disposition authority\b/i,
  /\b(re)?appointment\b|\bconfirmation\b|\bconfirming the appointment\b/i,
  /\btechnical (amendment|correction|clarification)s?\b|\bconforming amendments?\b/i,
  /\baccept(ing)? (and expend(ing)?)? (a )?grant\b/i,
];

export function isRoutine(title: string, cityPatterns: RegExp[] = []): boolean {
  return [...COMMON, ...cityPatterns].some((re) => re.test(title));
}
