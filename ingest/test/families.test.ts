import { describe, expect, it } from 'vitest';
import { DC_VERSIONS, familyOf } from '../src/families.ts';

describe('bill families', () => {
  it('groups DC emergency, temporary and permanent versions', () => {
    const perm = familyOf('Salary Adjustment Amendment Act of 2026', DC_VERSIONS);
    const emer = familyOf('Salary Adjustment Emergency Amendment Act of 2026', DC_VERSIONS);
    const temp = familyOf('Salary Adjustment Temporary Amendment Act of 2026', DC_VERSIONS);
    expect(new Set([perm.familyKey, emer.familyKey, temp.familyKey]).size).toBe(1);
    expect([perm.versionRank, emer.versionRank, temp.versionRank]).toEqual([0, 1, 2]);
  });

  it('handles congressional review, ordinals, ampersands and apostrophes', () => {
    const cr = familyOf('Net Zero Continuity Congressional Review Emergency Amendment Act of 2026', DC_VERSIONS);
    const temp = familyOf('Net Zero Continuity Temporary Amendment Act of 2026', DC_VERSIONS);
    expect(cr.familyKey).toBe(temp.familyKey);
    expect(cr.versionRank).toBe(3);
    expect(familyOf('Foo Second Emergency Amendment Act of 2026', DC_VERSIONS).familyKey).toBe(
      familyOf('Foo Amendment Act of 2026', DC_VERSIONS).familyKey,
    );
    expect(familyOf('Food & Friends Property Tax Exemption Amendment Act of 2026', DC_VERSIONS).familyKey).toBe(
      'food and friends property tax exemption amendment act of 2026',
    );
    expect(familyOf('Teresa Crutchfield Workers’ Compensation Emergency Amendment Act of 2026', DC_VERSIONS).familyKey).toBe(
      familyOf("Teresa Crutchfield Workers' Compensation Temporary Amendment Act of 2026", DC_VERSIONS).familyKey,
    );
  });

  it('keeps different policies apart and does nothing without patterns', () => {
    expect(familyOf('Porchfest Permitting Emergency Amendment Act of 2026', DC_VERSIONS).familyKey).not.toBe(
      familyOf('Mayoral Transition Emergency Amendment Act of 2026', DC_VERSIONS).familyKey,
    );
    expect(familyOf('Housing Emergency Amendment Act', [])).toEqual({ familyKey: null, versionRank: 0 });
  });
});
