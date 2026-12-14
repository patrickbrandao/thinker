import {
  knownModelRetirement,
  normalizeRetiresAt,
  retirementStatus,
} from '../src/model-retirements';

describe('knownModelRetirement', () => {
  it('finds OpenAI API retirements, dated snapshots included', () => {
    expect(knownModelRetirement('openai', 'api_key', 'gpt-5')).toBe('2026-12-11T00:00:00.000Z');
    expect(knownModelRetirement('OpenAI', 'api_key', 'o3-pro-2025-06-10')).toBe(
      '2026-12-11T00:00:00.000Z',
    );
    expect(knownModelRetirement('openai', 'api_key', 'gpt-5.5')).toBeNull();
  });

  it('honors the auth type of a rule', () => {
    expect(knownModelRetirement('openai', 'subscription', 'gpt-5')).toBeNull();
    expect(knownModelRetirement('moonshot', 'subscription', 'k3')).toBe('2026-12-18T12:00:00.000Z');
    expect(knownModelRetirement('moonshot', 'api_key', 'k3')).toBeNull();
  });

  it('strips the provider prefix of the model id', () => {
    expect(knownModelRetirement('copilot', 'subscription', 'copilot/kimi-k3')).toBe(
      '2026-12-14T00:00:00.000Z',
    );
    expect(knownModelRetirement('vertex', 'api_key', 'google/gemini-2.5-pro')).toBe(
      '2026-10-20T00:00:00.000Z',
    );
  });
});

describe('normalizeRetiresAt', () => {
  it('accepts dates, instants and unix seconds', () => {
    expect(normalizeRetiresAt('2027-01-22')).toBe('2027-01-22T00:00:00.000Z');
    expect(normalizeRetiresAt('2027-01-22T10:00:00Z')).toBe('2027-01-22T10:00:00.000Z');
    expect(normalizeRetiresAt(1_800_000_000)).toBe('2027-01-15T08:00:00.000Z');
    expect(normalizeRetiresAt('soon')).toBeNull();
    expect(normalizeRetiresAt(null)).toBeNull();
  });
});

describe('retirementStatus', () => {
  const now = Date.parse('2026-12-09T00:00:00Z');

  it('is retiring inside the warning window', () => {
    expect(retirementStatus('2026-12-11', now)).toEqual({
      state: 'retiring',
      retiresAt: '2026-12-11T00:00:00.000Z',
      daysLeft: 2,
    });
  });

  it('is retired once the date passed', () => {
    expect(retirementStatus('2026-12-01', now)?.state).toBe('retired');
  });

  it('says nothing about a date further away or a missing one', () => {
    expect(retirementStatus('2027-04-01', now)).toBeNull();
    expect(retirementStatus(undefined, now)).toBeNull();
  });
});
