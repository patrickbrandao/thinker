import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// React.lazy is replaced by the identity so each test can call the wrapped
// loader directly and observe its promise.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  lazy: (factory: () => Promise<unknown>) => factory,
}));

import {
  lazyReload,
  clearReloadFlag,
  RELOAD_COOLDOWN_MS,
} from '../../src/services/lazy-reload.js';

const RELOAD_KEY = 'thinker:chunk-reload';

describe('lazyReload', () => {
  const reloadMock = vi.fn();

  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    Object.defineProperty(window, 'location', {
      value: { reload: reloadMock },
      writable: true,
      configurable: true,
    });
    reloadMock.mockReset();
  });

  it('passes through on successful import and clears any prior reload guard', async () => {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    const mod = { default: (() => null) as unknown as import('react').ComponentType };
    const factory = lazyReload(() => Promise.resolve(mod));
    const result = await (factory as unknown as () => Promise<typeof mod>)();
    expect(result).toBe(mod);
    expect(reloadMock).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(RELOAD_KEY)).toBeNull();
  });

  it('reloads once on first import failure and propagates error on repeated failures within cooldown', async () => {
    const failing = lazyReload(() => Promise.reject(new Error('chunk fail')));
    const first = (failing as unknown as () => Promise<unknown>)();

    // First failure triggers reload and leaves the promise pending.
    const settled = await Promise.race([
      first.then(() => 'resolved').catch(() => 'rejected'),
      new Promise<string>((r) => setTimeout(() => r('pending'), 50)),
    ]);

    expect(settled).toBe('pending');
    expect(reloadMock).toHaveBeenCalledOnce();
    expect(Number(sessionStorage.getItem(RELOAD_KEY))).toBeGreaterThan(0);

    // Simulated next boot still sees the persisted timestamp and surfaces the error instead of looping.
    const secondBoot = lazyReload(() => Promise.reject(new Error('still broken')));
    await expect((secondBoot as unknown as () => Promise<unknown>)()).rejects.toThrow(
      'still broken',
    );
    expect(reloadMock).toHaveBeenCalledOnce();
  });

  it('allows a fresh reload once the cooldown window has elapsed', async () => {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now() - RELOAD_COOLDOWN_MS - 1));
    const factory = lazyReload(() => Promise.reject(new Error('new deploy chunk fail')));
    void (factory as unknown as () => Promise<unknown>)();
    await new Promise((r) => setTimeout(r, 20));
    expect(reloadMock).toHaveBeenCalledOnce();
  });
});

describe('clearReloadFlag', () => {
  it('removes the reload key', () => {
    sessionStorage.setItem(RELOAD_KEY, '1');
    clearReloadFlag();
    expect(sessionStorage.getItem(RELOAD_KEY)).toBeNull();
  });

  it('is a no-op when key is absent', () => {
    clearReloadFlag();
    expect(sessionStorage.getItem(RELOAD_KEY)).toBeNull();
  });
});

describe('with sessionStorage blocked', () => {
  const reloadMock = vi.fn();

  beforeEach(() => {
    reloadMock.mockReset();
    Object.defineProperty(window, 'location', {
      value: { reload: reloadMock },
      writable: true,
      configurable: true,
    });
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('clearReloadFlag does not throw at startup', () => {
    expect(() => clearReloadFlag()).not.toThrow();
  });

  it('surfaces the import error instead of reloading without a loop guard', async () => {
    const factory = lazyReload(() => Promise.reject(new Error('chunk fail')));
    await expect((factory as unknown as () => Promise<unknown>)()).rejects.toThrow('chunk fail');
    expect(reloadMock).not.toHaveBeenCalled();
  });
});
