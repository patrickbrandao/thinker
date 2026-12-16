import { toast } from '../toast-store.js';
import { cachedFetch, isCacheable, invalidateAll } from './cache.js';
import {
  isPasswordChangeRequiredBody,
  markPasswordChangeRequired,
  withOrganizationHeader,
} from '../org-context.js';
import { buildLoginRedirect } from '../auth-redirects.js';
import { t } from '../../i18n/index.js';

export const BASE_URL = '/api/v1';

/** Options for {@link fetchJson}. */
export interface FetchJsonOptions {
  /**
   * Per-call opt-out of the SWR cache. Defaults to `true` (cache on) for any
   * cacheable GET. Pass `false` to force a live network read — e.g. for a
   * surface that must never serve a stale payload but isn't on the global
   * deny-list. Deny-listed URLs are never cached regardless of this flag.
   */
  cache?: boolean;
  /**
   * Whether a 401 that looks like a session expiry hard-navigates the browser
   * to `/login`. Defaults to `true`. Pass `false` for a probe that may run
   * before the session is known: it then rejects with the same error and
   * leaves the redirect, and the preserved requested path, to the auth guard.
   */
  loginRedirect?: boolean;
  /**
   * Fetch HTTP cache mode (`RequestInit.cache`). Defaults to `'default'`.
   * Pass `'no-store'` for secret-reveal GETs so the browser never keeps the
   * payload in its HTTP cache.
   */
  httpCache?: RequestCache;
}

export async function fetchJson<T>(
  path: string,
  params?: Record<string, string | undefined>,
  options?: FetchJsonOptions,
): Promise<T> {
  const url = new URL(`${BASE_URL}${path}`, window.location.origin);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value) url.searchParams.set(key, value);
    }
  }
  const key = url.toString();

  // Default-on SWR caching for GETs, unless the caller opted out or the URL is on
  // the always-fresh deny-list (sessions, key reveal/rotate, SSE, health).
  const useCache = options?.cache !== false && isCacheable(key);
  const loginRedirect = options?.loginRedirect !== false;
  const httpCache = options?.httpCache ?? 'default';
  if (useCache) {
    return cachedFetch<T>(key, () => doFetchJson<T>(key, loginRedirect, httpCache));
  }
  return doFetchJson<T>(key, loginRedirect, httpCache);
}

/** Performs the raw GET + error handling. Kept separate so the cache wraps only the network. */
async function doFetchJson<T>(
  url: string,
  loginRedirect = true,
  httpCache: RequestCache = 'default',
): Promise<T> {
  // 'default' lets the browser revalidate via ETag / Cache-Control. Backend
  // analytics endpoints set short max-age=10 which keeps stale UI bounded;
  // SSE-driven refetches still bypass cache because they pass a unique signal.
  const headers = withOrganizationHeader();
  const res = await fetch(url, {
    credentials: 'include',
    cache: httpCache,
    ...(headers ? { headers } : {}),
  });
  if (res.status === 401) {
    // Only redirect to /login when the 401 looks like a real session
    // expiry. Per-endpoint 401s (e.g. an endpoint that requires a
    // user-scoped credential when called with a shared API key) shouldn't
    // log the user out.
    const body = await res.text().catch(() => '');
    const looksLikeSessionExpiry = isSessionExpiryBody(body);
    if (looksLikeSessionExpiry) {
      if (loginRedirect && window.location.pathname !== '/login') {
        window.location.href = buildLoginRedirect(
          window.location.pathname,
          window.location.search ?? '',
        );
      }
      throw new ApiError(t('ui.errors.sessionExpired'), 401);
    }
    const { message, code } = parseErrorBody(body, t('ui.errors.unauthorized'));
    throw new ApiError(message, 401, code);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 403 && isPasswordChangeRequiredBody(safeParse(body))) {
      markPasswordChangeRequired();
    }
    const { message, code } = parseErrorBody(
      body,
      t('ui.errors.apiError', { status: res.status, statusText: res.statusText }),
    );
    throw new ApiError(message, res.status, code);
  }
  return res.json() as Promise<T>;
}

/**
 * A 401 means the session is gone when the backend says no credential came
 * at all (`code: unauthenticated`, from ApiKeyGuard) or the text names the
 * session. Per-endpoint 401s keep the user signed in.
 */
function isSessionExpiryBody(body: string): boolean {
  if (!body) return true;
  const parsed = safeParse(body) as { code?: unknown } | null;
  if (parsed && typeof parsed === 'object' && parsed.code === 'unauthenticated') return true;
  return /session|cookie|unauthenticated|not authenticated/i.test(body);
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseErrorBody(body: string, fallback: string): { message: string; code?: string } {
  const parsed = safeParse(body) as { message?: unknown; code?: unknown } | null;
  const code = typeof parsed?.code === 'string' ? parsed.code : undefined;
  if (parsed && typeof parsed === 'object') {
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return { message: parsed.message, code };
    }
    if (Array.isArray(parsed.message) && parsed.message.length > 0) {
      return { message: parsed.message.join(', '), code };
    }
  }
  return { message: body || fallback, code };
}

export async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.message === 'string') return body.message;
    if (Array.isArray(body.message)) return body.message.join(', ');
  } catch {
    // not JSON — fall through
  }
  return t('ui.errors.requestFailed', { status: res.status });
}

/**
 * Error thrown by {@link fetchMutate}. Carries the HTTP status so a caller can
 * tell a validation error (400) from a conflict (409) and place the message
 * next to the field it concerns.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Options for {@link fetchMutate}. */
export interface FetchMutateOptions {
  /**
   * Skip the global error toast. For a caller that shows the backend message
   * inline (for example next to a form field), so it is not shown twice.
   */
  silent?: boolean;
}

export async function fetchMutate<T = void>(
  path: string,
  options: RequestInit,
  mutateOptions?: FetchMutateOptions,
): Promise<T> {
  const headers = withOrganizationHeader(options.headers);
  const res = await fetch(`${BASE_URL}${path}`, {
    credentials: 'include',
    ...options,
    ...(headers ? { headers } : {}),
  });
  if (!res.ok) {
    if (res.status === 403 && typeof res.clone === 'function') {
      const body = await res
        .clone()
        .json()
        .catch(() => null);
      if (isPasswordChangeRequiredBody(body)) {
        markPasswordChangeRequired();
        throw new ApiError('Password change required', 403, 'password_change_required');
      }
    }
    if (res.status === 401 && typeof res.clone === 'function') {
      const body = await res
        .clone()
        .text()
        .catch(() => '');
      if (isSessionExpiryBody(body)) {
        if (window.location.pathname !== '/login') {
          window.location.href = buildLoginRedirect(
            window.location.pathname,
            window.location.search ?? '',
          );
        }
        throw new ApiError(t('ui.errors.sessionExpired'), 401, 'unauthenticated');
      }
    }
    const message = await parseErrorMessage(res);
    if (!mutateOptions?.silent) toast.error(message);
    throw new ApiError(message, res.status);
  }
  // A mutation (POST/PUT/PATCH/DELETE) can change data behind any number of GET
  // keys (e.g. renaming an agent touches the agent list, every per-agent view,
  // and the message log). The blast radius isn't statically knowable from the
  // path alone, so drop the whole GET cache — the next navigation refetches
  // fresh. Mutations are rare relative to reads, so this is cheap and correct.
  invalidateAll();
  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

/** Build a `/routing/:agent/suffix` path with proper URL-encoding of the agent name. */
export function routingPath(agentName: string, suffix = ''): string {
  const encoded = encodeURIComponent(agentName);
  return suffix
    ? `/routing/${encoded}${suffix.startsWith('/') ? suffix : `/${suffix}`}`
    : `/routing/${encoded}`;
}
