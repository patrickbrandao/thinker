import { ADVISORY_LOCK_KEYS } from './advisory-locks';

describe('ADVISORY_LOCK_KEYS', () => {
  it('assigns a distinct positive safe integer to every lock', () => {
    const entries = Object.entries(ADVISORY_LOCK_KEYS);
    const seen = new Map<number, string>();
    for (const [name, key] of entries) {
      expect(Number.isSafeInteger(key)).toBe(true);
      expect(key).toBeGreaterThan(0);
      expect(seen.has(key)).toBe(false);
      seen.set(key, name);
    }
    expect(seen.size).toBe(entries.length);
  });
});
