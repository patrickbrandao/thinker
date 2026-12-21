import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_KEY = 'thinker:chunk-reload';
/** Cooldown window during which a second failed chunk import will not reload again. */
export const RELOAD_COOLDOWN_MS = 60_000;

/**
 * Wrap a dynamic import with retry-via-reload. On import failure, sets a
 * timestamped sessionStorage flag and reloads the page once. The flag is
 * cleared only when an import succeeds (or after the cooldown expires), so a
 * persistently missing chunk never causes an infinite reload loop across boots.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyReload<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(() =>
    factory()
      .then((mod) => {
        clearReloadFlag();
        return mod;
      })
      .catch((err: unknown) => {
        // With storage blocked there is no loop guard, so skip the reload
        // and surface the import error instead of reloading forever.
        if (!readRecentReload() && setFlag()) {
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
        throw err;
      }),
  );
}

function readRecentReload(now = Date.now()): boolean {
  try {
    const raw = sessionStorage.getItem(RELOAD_KEY);
    if (!raw) return false;
    if (raw === '1') return true;
    const ts = Number(raw);
    return Number.isFinite(ts) && now - ts < RELOAD_COOLDOWN_MS;
  } catch {
    return false;
  }
}

/** Sets the loop guard timestamp. Returns false when sessionStorage is unavailable. */
function setFlag(now = Date.now()): boolean {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears the loop guard. Must never throw when Web Storage is disabled.
 */
export function clearReloadFlag(): void {
  try {
    sessionStorage.removeItem(RELOAD_KEY);
  } catch {
    /* storage disabled */
  }
}
