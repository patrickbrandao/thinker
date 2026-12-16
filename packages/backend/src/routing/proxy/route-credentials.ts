/**
 * Shared route-credential resolution and local credential-failure attempts.
 *
 * Primary proxy and mid-chain fallbacks must agree on:
 *  - how a route becomes a usable apiKey (or why it cannot)
 *  - which Thinker code/message that maps to (M100 vs M102)
 *  - how that failure appears as a recorded attempt on the Thinker request
 *
 * Keep new credential failure kinds here — callers should not re-implement
 * selectProviderKey → resolveApiKey or invent parallel error text.
 */
import type { AuthType } from 'thinker-shared';
import {
  ProviderKeyService,
  SYNTHETIC_OLLAMA_PROVIDER_ID,
} from '../routing-core/provider-key.service';
import { formatThinkerError, type ThinkerErrorCode } from '../../common/errors/error-codes';
import type { ThinkerBlockedRequestReason } from '../../common/errors/thinker-error';
import {
  isRefreshableOAuthCredential,
  resolveApiKey,
  type OAuthServiceSet,
} from './oauth-credentials';
import type { ForwardResult } from './provider-client';
import { runWithOutboundScope, type OutboundScope } from '../../common/outbound/outbound-proxy';
import type { ProxyEgressService } from '../../proxy-servers/proxy-egress.service';
import type { ProviderAttemptRef, StartProviderAttempt } from './proxy-types';
import {
  runWithProviderUrls,
  type ProviderUrlConnection,
} from '../provider-urls/provider-url-scope';

/** Why a route could not produce a usable provider apiKey. */
export type CredentialFailureReason = Extract<
  ThinkerBlockedRequestReason,
  'no_provider_key' | 'subscription_credentials_unusable'
>;

const CREDENTIAL_FAILURE_CODE: Record<
  CredentialFailureReason,
  Extract<ThinkerErrorCode, 'M100' | 'M102'>
> = {
  no_provider_key: 'M100',
  subscription_credentials_unusable: 'M102',
};

/** HTTP status for local credential failures so shouldTriggerFallback still fires. */
export const CREDENTIAL_FAILURE_HTTP_STATUS = 401;

export type ResolvedRouteCredentials =
  | {
      ok: true;
      apiKey: string;
      rawApiKey: string;
      resourceUrl?: string;
      providerRegion?: string | null;
      /** The selected API-key connection's own base URL (`tenant_providers.base_url`). */
      providerBaseUrl?: string | null;
      /** Whether that base URL may reach private addresses (ADR 0006 item 7). */
      providerBaseUrlAllowsPrivate?: boolean;
      /** The selected connection's URL overrides (`tenant_providers.url_overrides`, ADR 0012). */
      providerUrlOverrides?: Record<string, string> | null;
      providerUrlOverridesPrivate?: Record<string, boolean> | null;
      tenantProviderId: string | null;
      /**
       * Label of the `tenant_providers` row that was actually selected — the
       * same row `tenantProviderId` points at, never the requested pin. A pin
       * that matched nothing falls back to the default key, and the recorded
       * label has to name the connection that really served the call.
       */
      keyLabel: string;
      /** The selected row's stream warm-up override (#244). */
      streamWarmupMs: number | null;
      /** The selected row's stream idle timeout override. */
      streamIdleTimeoutMs: number | null;
      /** The selected row's same-route retry mode override (#764). */
      upstreamRetryMode: string | null;
      /** The selected row's degenerate stream guard (#766). */
      streamLoopGuard: boolean;
      /** Outbound proxy scope of the selected connection (Proxy Servers). */
      egressScope?: OutboundScope;
    }
  | {
      ok: false;
      reason: CredentialFailureReason;
      tenantProviderId: string | null;
    };

export interface CredentialFailurePresentation {
  code: Extract<ThinkerErrorCode, 'M100' | 'M102'>;
  reason: CredentialFailureReason;
  message: string;
  status: typeof CREDENTIAL_FAILURE_HTTP_STATUS;
  errorBody: string;
}

export interface RouteCredentialDeps {
  providerKeyService: Pick<ProviderKeyService, 'selectProviderKey' | 'getProviderApiKey'>;
  oauth: OAuthServiceSet;
  /** Resolves the connection's outbound proxy chain; absent in unit tests. */
  egress?: Pick<ProxyEgressService, 'scopeForConnection'>;
}

export function credentialFailureCode(
  reason: CredentialFailureReason,
): Extract<ThinkerErrorCode, 'M100' | 'M102'> {
  return CREDENTIAL_FAILURE_CODE[reason];
}

/**
 * User-facing Thinker error for a credential miss.
 * `dashboardUrl` should be a real agent routing URL when available.
 */
export function presentCredentialFailure(
  reason: CredentialFailureReason,
  provider: string,
  dashboardUrl: string,
): CredentialFailurePresentation {
  const code = credentialFailureCode(reason);
  const message = formatThinkerError(code, { provider, dashboardUrl });
  return {
    code,
    reason,
    message,
    status: CREDENTIAL_FAILURE_HTTP_STATUS,
    errorBody: JSON.stringify({ error: { message } }),
  };
}

/** Start + complete a local provider attempt for a credential failure. */
export function startCredentialFailureAttempt(
  startProviderAttempt: StartProviderAttempt | undefined,
  start: {
    provider: string;
    model: string;
    authType?: string;
    tenantProviderId?: string | null;
    keyLabel?: string;
  },
): ProviderAttemptRef | undefined {
  const attempt = startProviderAttempt?.(start);
  if (attempt) attempt.completedAtMs = Date.now();
  return attempt;
}

/**
 * Synthetic primary forward when credentials never reached provider transport.
 * `providerCallStarted: true` so the attempt is persisted (unlike rate-limit cooldowns).
 */
export function buildCredentialFailureForward(opts: {
  provider: string;
  model: string;
  authType?: AuthType;
  tenantProviderId: string | null;
  /** Pinned connection label, so the failed attempt row still names a connection. */
  keyLabel?: string;
  presentation: CredentialFailurePresentation;
  startProviderAttempt?: StartProviderAttempt;
}): ForwardResult {
  const attempt = startCredentialFailureAttempt(opts.startProviderAttempt, {
    provider: opts.provider,
    model: opts.model,
    authType: opts.authType,
    tenantProviderId: opts.tenantProviderId,
    keyLabel: opts.keyLabel,
  });
  return {
    response: new Response(opts.presentation.errorBody, {
      status: opts.presentation.status,
      headers: { 'content-type': 'application/json' },
    }),
    providerCallStarted: true,
    attempt,
    isGoogle: false,
    isAnthropic: false,
    isChatGpt: false,
  };
}

/**
 * Mid-chain credential failure entry for `FailedFallback[]`.
 * Shape matches FailedFallback so the fallback service can push it directly.
 */
export function buildCredentialFailureFallback(opts: {
  model: string;
  provider: string;
  fallbackIndex: number;
  authType?: AuthType;
  tenantProviderId: string | null;
  /** Pinned connection label, so the failed hop row still names a connection. */
  keyLabel?: string;
  presentation: CredentialFailurePresentation;
  startProviderAttempt?: StartProviderAttempt;
}): {
  model: string;
  provider: string;
  fallbackIndex: number;
  status: number;
  errorBody: string;
  authType?: AuthType;
  tenantProviderId: string | null;
  keyLabel?: string;
  attempt?: ProviderAttemptRef;
  providerCallStarted: true;
} {
  const attempt = startCredentialFailureAttempt(opts.startProviderAttempt, {
    provider: opts.provider,
    model: opts.model,
    authType: opts.authType,
    tenantProviderId: opts.tenantProviderId,
    keyLabel: opts.keyLabel,
  });
  return {
    model: opts.model,
    provider: opts.provider,
    fallbackIndex: opts.fallbackIndex,
    status: opts.presentation.status,
    errorBody: opts.presentation.errorBody,
    authType: opts.authType,
    tenantProviderId: opts.tenantProviderId,
    keyLabel: opts.keyLabel,
    attempt,
    providerCallStarted: true,
  };
}

/**
 * Single key selection + OAuth unwrap for one route hop.
 * Used by primary proxy and mid-chain fallbacks.
 */
export async function resolveRouteCredentials(
  deps: RouteCredentialDeps,
  args: {
    agentId: string;
    tenantId: string;
    provider: string;
    authType?: AuthType;
    providerKeyLabel?: string;
  },
): Promise<ResolvedRouteCredentials> {
  const { providerKeyService, oauth } = deps;
  const { agentId, tenantId, provider, authType } = args;
  let providerKeyLabel = args.providerKeyLabel;

  // Single key selection per hop: apiKey, tenant_provider_id, region, and
  // label all come from this one row so they can never diverge.
  const key = await providerKeyService.selectProviderKey(
    tenantId,
    provider,
    authType,
    providerKeyLabel,
    agentId,
  );
  if (!key || key.apiKey === null) {
    return { ok: false, reason: 'no_provider_key', tenantProviderId: null };
  }

  const apiKey = key.apiKey;
  // NULL for synthetic Ollama — no persisted row to stamp (FK).
  const tenantProviderId = key.id === SYNTHETIC_OLLAMA_PROVIDER_ID ? null : key.id;

  // Unpinned subscription: pin to the selected row so OAuth refresh updates
  // the same connection getProviderApiKey / unwrap used.
  if (!providerKeyLabel && authType === 'subscription') {
    providerKeyLabel = key.label;
  }

  // Signed out by the provider (#757): out of rotation until a new login.
  // No refresh and no provider call; the hop fails as M102 and the chain
  // moves on to its fallback.
  if (key.reconnectRequired) {
    return { ok: false, reason: 'subscription_credentials_unusable', tenantProviderId };
  }

  // OAuth refreshes go out through the same chain as the inference call.
  const egressScope = await deps.egress?.scopeForConnection(tenantId, provider, tenantProviderId);
  // ...and to the connection's own OAuth URLs (ADR 0012).
  const urls: ProviderUrlConnection = {
    provider,
    authType: authType ?? 'api_key',
    region: key.region,
    urlOverrides: key.urlOverrides ?? null,
    urlOverridesPrivate: key.urlOverridesPrivate ?? null,
    baseUrl: key.baseUrl ?? null,
    allowPrivate: key.baseUrlAllowsPrivate !== false,
  };
  const unwrapped = await runWithOutboundScope(egressScope, () =>
    runWithProviderUrls(urls, () =>
      resolveApiKey(
        provider,
        apiKey,
        authType,
        agentId,
        tenantId,
        oauth.openaiOauth,
        oauth.minimaxOauth,
        oauth.anthropicOauth,
        oauth.geminiOauth,
        oauth.kiroOauth,
        oauth.xaiOauth,
        providerKeyLabel,
        oauth.opencodeOauth,
      ),
    ),
  );

  // resolveApiKey only returns null when a subscription OAuth blob exists
  // but cannot be unwrapped / refreshed.
  if (unwrapped.apiKey === null) {
    return {
      ok: false,
      reason: 'subscription_credentials_unusable',
      tenantProviderId,
    };
  }

  let rawApiKey = apiKey;
  if (authType === 'subscription' && isRefreshableOAuthCredential(apiKey)) {
    // Deliberate re-read: resolveApiKey may have refreshed + persisted a
    // rotated OAuth blob (which also invalidates the key cache).
    rawApiKey =
      (await providerKeyService.getProviderApiKey(
        tenantId,
        provider,
        authType,
        providerKeyLabel,
        agentId,
      )) ?? apiKey;
  }

  return {
    ok: true,
    apiKey: unwrapped.apiKey,
    rawApiKey,
    resourceUrl: unwrapped.resourceUrl,
    providerRegion: key.region,
    providerBaseUrl: key.baseUrl ?? null,
    providerBaseUrlAllowsPrivate: key.baseUrlAllowsPrivate !== false,
    providerUrlOverrides: key.urlOverrides ?? null,
    providerUrlOverridesPrivate: key.urlOverridesPrivate ?? null,
    tenantProviderId,
    // The selected row's own label, not `args.providerKeyLabel`: selection may
    // have fallen back to the default key when the pin matched nothing.
    keyLabel: key.label,
    streamWarmupMs: key.streamWarmupMs ?? null,
    streamIdleTimeoutMs: key.streamIdleTimeoutMs ?? null,
    upstreamRetryMode: key.upstreamRetryMode ?? null,
    streamLoopGuard: key.streamLoopGuard === true,
    ...(egressScope ? { egressScope } : {}),
  };
}
