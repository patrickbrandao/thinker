import { afterEach, beforeAll, beforeEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { invalidateAll } from '../src/services/api/cache';
import { loadLocale, resetLocaleForTests } from '../src/i18n';

// Preload pt-BR once per test file so synchronous `resetLocaleForTests('pt-BR')`
// calls in component tests work without awaiting. Dedicated lazy-loading tests
// use `unloadLocaleForTests('pt-BR')` to exercise the cold path.
beforeAll(async () => {
  await loadLocale('pt-BR');
});

// Unmount whatever a test rendered, so DOM queries never see a previous test.
afterEach(() => {
  cleanup();
});

// Tests run in English (the reference locale) unless a test switches to
// pt-BR on purpose with `resetLocaleForTests('pt-BR')`.
beforeEach(() => {
  resetLocaleForTests('en');
});

// The SWR GET cache (src/services/api/cache.ts) is a module-level singleton that
// persists across tests in the same file. Reset it before every test so a cached
// payload from one test never satisfies a GET in another (test isolation), the
// same way fetch mocks are reset between tests.
beforeEach(() => {
  invalidateAll();
});
