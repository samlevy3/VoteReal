/**
 * Bill families: some legislatures pass one policy as several bills. DC, for example, often
 * files an Emergency act, a Temporary act and a permanent act with the same title. The app
 * shows one card per family, preferring the lowest rank (the permanent version).
 *
 * Each city lists its own version patterns; a city without patterns has no families.
 */
export interface VersionPattern {
  /** Matches the word(s) that mark this version in the title; they're removed to form the family key. */
  pattern: RegExp;
  /** Lower is preferred in the feed. The unmarked (permanent) version is rank 0. */
  rank: number;
}

export interface Family {
  familyKey: string | null;
  versionRank: number;
}

export function familyKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\(now known as[^)]*\)?/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function familyOf(title: string, patterns: VersionPattern[] = []): Family {
  if (!patterns.length || !title.trim()) return { familyKey: null, versionRank: 0 };
  for (const p of patterns) {
    if (p.pattern.test(title)) return { familyKey: familyKey(title.replace(p.pattern, ' ')), versionRank: p.rank };
  }
  return { familyKey: familyKey(title), versionRank: 0 };
}

/** DC Council: emergency (90 days), temporary (225 days) and congressional-review emergency versions. */
export const DC_VERSIONS: VersionPattern[] = [
  { pattern: /\b(?:Second |Third )?Congressional Review Emergency\b/i, rank: 3 },
  { pattern: /\b(?:Second |Third )?Emergency\b/i, rank: 1 },
  { pattern: /\b(?:Second |Third )?Temporary\b/i, rank: 2 },
];
