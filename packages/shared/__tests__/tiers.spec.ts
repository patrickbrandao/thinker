import { TIER_SLOTS, TIER_LABELS, TIER_DESCRIPTIONS, ALL_TIERS } from '../src/tiers';

describe('TIER_SLOTS', () => {
  it('has only the Default tier', () => {
    expect(TIER_SLOTS).toEqual(['default']);
  });

  it('has a label and a description', () => {
    expect(TIER_LABELS.default).toBe('Default');
    expect(TIER_DESCRIPTIONS.default.length).toBeGreaterThan(0);
  });
});

describe('ALL_TIERS', () => {
  it('lists the message tier values', () => {
    expect(ALL_TIERS).toEqual(['default', 'direct', 'playground']);
  });
});
