import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ProviderService } from '../../routing-core/provider.service';
import { ModelDiscoveryService } from '../../../model-discovery/model-discovery.service';
import { scrubSecrets } from '../../../common/utils/secret-scrub';
import {
  coordinateOAuthRefresh,
  generatePkce,
  OAUTH_REFRESH_TIMEOUT_MS,
  oauthRefreshKey,
  OAuthPendingFlowStore,
  parseOAuthTokenBlob,
  serializeOAuthTokenBlob,
  subscriptionCredentialLock,
  throwIfReconnectRequired,
  type OAuthTokenBlob,
} from '../core';
import { ANTHROPIC_OAUTH } from './anthropic-oauth.config';
import {
  fetchProviderUrl,
  runWithProviderUrls,
  scopedProviderUrl,
  type ProviderUrlConnection,
} from '../../provider-urls/provider-url-scope';
import { applyFlowUrls } from '../core/flow-urls';
import type { PendingFlowUrls } from '../core/oauth-pending-flow.store';

/** A pending flow's stored overrides as the connection its calls use. */
function pendingConnection(urls: PendingFlowUrls | null | undefined) {
  return urls
    ? {
        provider: 'anthropic',
        authType: 'subscription',
        urlOverrides: urls.overrides,
        allowPrivate: urls.allowPrivate,
      }
    : undefined;
}

/** The slot URL for the Claude login in scope (ADR 0012). */
function anthropicUrl(slot: 'oauth_authorize' | 'oauth_token' | 'oauth_redirect') {
  const builtIn =
    slot === 'oauth_authorize'
      ? ANTHROPIC_OAUTH.AUTHORIZE_URL
      : slot === 'oauth_token'
        ? ANTHROPIC_OAUTH.TOKEN_URL
        : ANTHROPIC_OAUTH.REDIRECT_URI;
  return scopedProviderUrl('anthropic', 'subscription', slot, builtIn);
}

export interface AuthorizeResult {
  url: string;
  state: string;
}

interface AnthropicTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type?: string;
}

export class AnthropicOauthExchangeError extends Error {
  constructor(
    message: string,
    readonly status: HttpStatus,
  ) {
    super(message);
    this.name = 'AnthropicOauthExchangeError';
  }
}

const PROVIDER = 'anthropic';
const ANTHROPIC_OAUTH_TOKEN_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'User-Agent': 'anthropic',
} as const;

/**
 * Splits Anthropic's pasted authorization payload. The redirect page renders
 * `<code>#<state>` for users to copy verbatim, but tolerant clients should
 * also accept just the code with the state passed alongside.
 */
export function splitAnthropicAuthPayload(payload: string): { code: string; state?: string } {
  const trimmed = payload.trim();
  const hashIdx = trimmed.indexOf('#');
  if (hashIdx === -1) return { code: trimmed };
  return {
    code: trimmed.slice(0, hashIdx),
    state: trimmed.slice(hashIdx + 1) || undefined,
  };
}

@Injectable()
export class AnthropicOauthService {
  private readonly logger = new Logger(AnthropicOauthService.name);

  constructor(
    private readonly providerService: ProviderService,
    private readonly discoveryService: ModelDiscoveryService,
    private readonly pendingFlows: OAuthPendingFlowStore,
  ) {}

  /**
   * Build the authorize URL the user opens in a new tab. The state is also
   * returned so the SPA can pre-fill it on the paste-code step.
   */
  async generateAuthorizationUrl(
    agentId: string,
    tenantId: string,
    /** The account's URL overrides, for this flow and the account it creates. */
    urls?: ProviderUrlConnection,
  ): Promise<AuthorizeResult> {
    const { verifier, challenge } = generatePkce();
    // Claude Code's Anthropic OAuth flow uses the PKCE verifier as state.
    const state = verifier;
    const stored: PendingFlowUrls | null = urls?.urlOverrides
      ? { overrides: urls.urlOverrides, allowPrivate: urls.allowPrivate !== false }
      : null;
    await this.pendingFlows.create(
      PROVIDER,
      { state, verifier, agentId, tenantId, urls: stored },
      ANTHROPIC_OAUTH.STATE_TTL_MS,
    );
    return runWithProviderUrls(pendingConnection(stored), () =>
      this.authorizeUrl(state, challenge),
    );
  }

  private authorizeUrl(state: string, challenge: string): AuthorizeResult {
    const params = new URLSearchParams({
      code: 'true',
      client_id: ANTHROPIC_OAUTH.CLIENT_ID,
      response_type: 'code',
      redirect_uri: anthropicUrl('oauth_redirect').url,
      scope: ANTHROPIC_OAUTH.SCOPE,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });
    return { url: `${anthropicUrl('oauth_authorize').url}?${params.toString()}`, state };
  }

  /**
   * Exchange the pasted authorization code for an OAuth token blob.
   * `payload` may be either the bare code or the `<code>#<state>` form
   * Anthropic's redirect page displays.
   */
  async exchangeCode(
    payload: string,
    fallbackState: string | undefined,
    agentId: string,
    tenantId: string,
    createdByUserId?: string | null,
  ): Promise<void> {
    const { code, state: extractedState } = splitAnthropicAuthPayload(payload);
    let state = extractedState ?? fallbackState?.trim();
    if (!code) throw new Error('Missing authorization code');
    if (!state) {
      const latest = await this.pendingFlows.findLatestForAgent(PROVIDER, agentId, tenantId);
      state = latest?.state;
    }
    if (!state) throw new Error('Missing OAuth state');

    const pending = await this.pendingFlows.consume(PROVIDER, state, agentId, tenantId);
    if (!pending) throw new Error('Invalid or expired OAuth state');
    if (pending.expiresAt < Date.now()) {
      throw new Error('OAuth state expired');
    }
    await runWithProviderUrls(pendingConnection(pending.urls), () =>
      this.completeExchange(pending, code, state, createdByUserId),
    );
  }

  private async completeExchange(
    pending: { agentId: string; tenantId: string; verifier: string; urls?: PendingFlowUrls | null },
    code: string,
    state: string,
    createdByUserId?: string | null,
  ): Promise<void> {
    const tokenRequest = {
      grant_type: 'authorization_code',
      code,
      state,
      client_id: ANTHROPIC_OAUTH.CLIENT_ID,
      redirect_uri: anthropicUrl('oauth_redirect').url,
      code_verifier: pending.verifier || state,
    };
    const response = await fetchProviderUrl(anthropicUrl('oauth_token'), {
      method: 'POST',
      headers: ANTHROPIC_OAUTH_TOKEN_HEADERS,
      body: JSON.stringify(tokenRequest),
    });
    if (!response.ok) {
      const text = await response.text();
      this.logger.error(
        `Anthropic token exchange failed: ${scrubSecrets(text)}; request_shape=${JSON.stringify(
          describeTokenExchangeRequest(tokenRequest),
        )}`,
      );
      throw anthropicTokenExchangeError(response.status, text);
    }
    const data = (await response.json()) as AnthropicTokenResponse;
    const blob: OAuthTokenBlob = {
      t: data.access_token,
      r: data.refresh_token ?? '',
      e: Date.now() + data.expires_in * 1000,
    };

    const label = await this.providerService.nextOAuthLabel(pending.tenantId, PROVIDER);
    const { provider: upserted } = await this.providerService.upsertProvider(
      pending.agentId,
      pending.tenantId,
      PROVIDER,
      serializeOAuthTokenBlob(blob),
      'subscription',
      undefined,
      label,
      createdByUserId,
    );
    const savedProvider = await applyFlowUrls(
      this.providerService,
      upserted,
      pendingConnection(pending.urls),
      createdByUserId,
    );
    try {
      await this.discoveryService.discoverModels(savedProvider);
    } catch (err) {
      this.logger.warn(`Model discovery after Anthropic OAuth failed: ${err}`);
    }
    this.logger.log(`Anthropic OAuth token stored for agent=${pending.agentId}`);
  }

  async refreshAccessToken(refreshToken: string): Promise<OAuthTokenBlob> {
    const response = await fetchProviderUrl(anthropicUrl('oauth_token'), {
      method: 'POST',
      headers: ANTHROPIC_OAUTH_TOKEN_HEADERS,
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: ANTHROPIC_OAUTH.CLIENT_ID,
      }),
      signal: AbortSignal.timeout(OAUTH_REFRESH_TIMEOUT_MS),
    });
    if (!response.ok) {
      const text = await response.text();
      this.logger.error(`Anthropic token refresh failed: ${scrubSecrets(text)}`);
      throwIfReconnectRequired('anthropic', response.status, text);
      throw new Error('Token refresh failed');
    }
    const data = (await response.json()) as AnthropicTokenResponse;
    return {
      t: data.access_token,
      r: data.refresh_token || refreshToken,
      e: Date.now() + data.expires_in * 1000,
    };
  }

  /**
   * Resolve a stored credential to a usable bearer token.
   *
   * Two storage shapes are accepted:
   *   - JSON OAuth blob (from the in-app OAuth flow) — refreshed when stale.
   *   - Plain string (from the legacy `claude setup-token` paste flow) —
   *     returned as-is, since those tokens have no refresh counterpart.
   */
  async unwrapToken(
    rawValue: string,
    agentId: string,
    tenantId: string,
    keyLabel?: string,
  ): Promise<string | null> {
    const blob = parseOAuthTokenBlob(rawValue);
    if (!blob) {
      // Legacy setup-token paste — keep working until the user reconnects.
      return rawValue || null;
    }
    if (Date.now() < blob.e - 60_000) return blob.t;
    if (!blob.r) {
      // OAuth blob without a refresh token — should not happen, but fall back
      // to the access token rather than nuking the user's session.
      return blob.t;
    }
    try {
      const resolved = await coordinateOAuthRefresh<OAuthTokenBlob>({
        key: oauthRefreshKey('anthropic', tenantId, keyLabel),
        logger: this.logger,
        callerBlob: blob,
        parse: parseOAuthTokenBlob,
        refresh: (current) => this.refreshAccessToken(current.r),
        withLock: subscriptionCredentialLock(
          (t, p, l, fn) => this.providerService.withSubscriptionCredentialLock(t, p, l, fn),
          tenantId,
          'anthropic',
          keyLabel,
          serializeOAuthTokenBlob,
        ),
      });
      return resolved.t;
    } catch (err) {
      this.logger.error(`Failed to refresh Anthropic token for agent=${agentId}: ${err}`);
      return null;
    }
  }

  getPendingCount(): Promise<number> {
    return this.pendingFlows.count(PROVIDER);
  }

  async clearPendingState(state: string): Promise<void> {
    await this.pendingFlows.clear(PROVIDER, state);
  }

  /**
   * Returns the active pending state for an agent if one exists, so the
   * frontend can re-render the paste-code field after the modal was closed
   * or the page reloaded mid-flow. Only the `state` is returned — the PKCE
   * verifier stays server-side.
   */
  async findPendingForAgent(agentId: string, tenantId: string): Promise<{ state: string } | null> {
    const pending = await this.pendingFlows.findLatestForAgent(PROVIDER, agentId, tenantId);
    return pending ? { state: pending.state } : null;
  }
}

function anthropicTokenExchangeError(status: number, text: string): AnthropicOauthExchangeError {
  const providerError = parseAnthropicProviderError(text);
  if (status === HttpStatus.TOO_MANY_REQUESTS || providerError?.type === 'rate_limit_error') {
    return new AnthropicOauthExchangeError(
      'Anthropic rate-limited the OAuth token exchange. Please wait a minute, then sign in again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  return new AnthropicOauthExchangeError('Token exchange failed', HttpStatus.BAD_REQUEST);
}

function parseAnthropicProviderError(text: string): { type?: string } | null {
  try {
    const parsed = JSON.parse(text) as { error?: { type?: unknown } };
    const type = parsed.error?.type;
    return typeof type === 'string' ? { type } : null;
  } catch {
    return null;
  }
}

function describeTokenExchangeRequest(request: {
  grant_type: string;
  code: unknown;
  state: unknown;
  client_id: unknown;
  redirect_uri: unknown;
  code_verifier: unknown;
}) {
  const codeLength = stringLength(request.code);
  const stateLength = stringLength(request.state);
  const codeVerifierLength = stringLength(request.code_verifier);
  return {
    grantType: request.grant_type,
    hasCode: codeLength > 0,
    codeLength,
    hasState: stateLength > 0,
    stateLength,
    hasCodeVerifier: codeVerifierLength > 0,
    codeVerifierLength,
    stateMatchesCodeVerifier:
      typeof request.state === 'string' &&
      typeof request.code_verifier === 'string' &&
      request.state === request.code_verifier,
    hasClientId: stringLength(request.client_id) > 0,
    hasRedirectUri: stringLength(request.redirect_uri) > 0,
  };
}

function stringLength(value: unknown): number {
  return typeof value === 'string' ? value.length : 0;
}
