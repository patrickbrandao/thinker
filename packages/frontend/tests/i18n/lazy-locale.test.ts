import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isLocaleLoaded,
  loadLocale,
  locale,
  resetLocaleForTests,
  setLocale,
  t,
  unloadLocaleForTests,
} from '../../src/i18n';

afterEach(async () => {
  localStorage.clear();
  await loadLocale('pt-BR');
  resetLocaleForTests('en');
});

describe('i18n on-demand locale loading (150)', () => {
  it('does not load pt-BR when starting or loading English', async () => {
    vi.resetModules();
    const fresh = await import('../../src/i18n/index.js');

    expect(fresh.isLocaleLoaded('en')).toBe(true);
    expect(fresh.isLocaleLoaded('pt-BR')).toBe(false);

    await fresh.loadLocale('en');
    expect(fresh.isLocaleLoaded('pt-BR')).toBe(false);
    expect(fresh.t('common.save')).toBe('Save');
  });

  it('loads pt-BR lazily on loadLocale and when setLocale switches from a cold state', async () => {
    unloadLocaleForTests('pt-BR');
    expect(isLocaleLoaded('pt-BR')).toBe(false);

    setLocale('pt-BR', { persist: false });
    await vi.waitFor(() => {
      expect(locale()).toBe('pt-BR');
    });
    expect(isLocaleLoaded('pt-BR')).toBe(true);
    expect(t('common.save')).toBe('Salvar');
  });
});
