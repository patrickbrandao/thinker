import { isRequestRefusal } from './request-refusal';
import { ModelsDevSyncService } from '../../database/models-dev-sync.service';
import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { proxyMetrics } from '../../metrics/proxy-metrics';
import { runWithOutboundScope } from '../../common/outbound/outbound-proxy';
import { ProxyEgressService } from '../../proxy-servers/proxy-egress.service';
import { QuotaSnapshotService } from '../../quota/quota-snapshot.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthType, ModelRoute, RequestParamDefaults } from 'thinker-shared';
import { applyRequestParamDefaults, type EffortFit } from 'thinker-shared';
import { AgentModelParamsService } from '../routing-core/agent-model-params.service';
import { ProviderParamSpecService } from '../routing-core/provider-param-spec.service';

/**
 * Context for the per-attempt param-defaults merge. Carries the agentId so
 * `applyParamMerge` can ask the model-params service for the configuration
 * that belongs to this attempt's (provider, auth_type, model) tuple — not
 * the primary route's. Storage is model-scoped on the new
 * `agent_model_params` table, so cross-provider leak is structurally
 * impossible; we no longer need a provider-keyed filter, and Thinker's
 * old tier-aware opinion layer is gone too (only the user's explicit
 * config and the provider's natural default participate).
 *
 * The scope is per route (ADR 0004, section 9): a virtual model's chain mixes
 * its own routes (`virtual:<id>`) with the ones it appends from the Default
 * tier (`tier:default`). Other origins answer one scope for every route.
 */
export interface ParamMergeContext {
  agentId: string;
  /**
   * `agent_model_params` scope of one route of the resolved chain. Null for a
   * fallback the legacy inference path built without a structured route.
   */
  scopeFor(route: ModelRoute | null | undefined): string;
  /** Effort fit of the virtual model the request named; absent means `nearest`. */
  effortFit?: EffortFit;
}

interface ForwardProviderOptions {
  provider: string;
  apiKey: string;
  model: string;
  body: Record<string, unknown>;
  resolveChatBody?: ResolveChatBody;
  stream: boolean;
  sessionKey: string;
  /**
   * Scoped replay-cache key (`sessionScope.cacheKey`). The reasoning cache must
   * read with the same key the response handler wrote with.
   */
  reasoningCacheKey?: string;
  providerCacheKey?: string;
  signal?: AbortSignal;
  authType?: string;
  rawApiKey?: string;
  providerKeyLabel?: string;
  agentId?: string;
  tenantId?: string;
  resourceUrl?: string;
  providerRegion?: string | null;
  /** The connection's own base URL (API-key connections only). */
  providerBaseUrl?: string | null;
  /** Whether that base URL may reach private addresses (ADR 0006 item 7). */
  providerBaseUrlAllowsPrivate?: boolean;
  /** The connection's URL overrides (`tenant_providers.url_overrides`, ADR 0012). */
  providerUrlOverrides?: Record<string, string> | null;
  providerUrlOverridesPrivate?: Record<string, boolean> | null;
  apiMode?: ProxyApiMode;
  signatureLookup?: SignatureLookup;
  thinkingLookup?: ThinkingBlockLookup;
  /** The caller's raw `anthropic-beta` header, merged in when the endpoint is Anthropic. */
  clientAnthropicBeta?: string | string[];
  /**
   * The caller's OpenCode identity headers, or null when it is not OpenCode.
   * The shared free key is used only with it (opencode-free-caller.ts).
   */
  opencodeCaller?: Record<string, string> | null;
  paramMergeContext?: ParamMergeContext;
  /** The chain route this attempt serves; picks its params scope. */
  paramsRoute?: ModelRoute | null;
  /**
   * First-byte wait of a streaming hop (streamWarmupMsFor). Set: the stream
   * is warmed up and its start peeked for an error event before the hop is
   * committed (stream-warmup.ts peekStreamStart).
   */
  warmupMs?: number;
  /**
   * Whether the chain still has a route after this one. With the default
   * `last-route` retry mode, a transient 5xx is retried on the same route
   * only when nothing else is left to try.
   */
  hasNextRoute?: boolean;
  /** The connection's stream idle timeout override (tenant_providers). */
  streamIdleTimeoutMs?: number | null;
  /** The connection's same-route retry mode override (tenant_providers). */
  upstreamRetryMode?: string | null;
  /** The connection's degenerate stream guard (#766). */
  streamLoopGuard?: boolean;
  tenantProviderId?: string | null;
  startProviderAttempt?: StartProviderAttempt;
}

import { ProviderKeyService } from '../routing-core/provider-key.service';
import { ProviderService } from '../routing-core/provider.service';
import {
  OAuthReconnectRequiredError,
  isReconnectRequiredError,
} from '../oauth/core/oauth-reconnect';
import { CustomProvider } from '../../entities/custom-provider.entity';
import { CustomProviderService } from '../custom-provider/custom-provider.service';
import { resolveForwardEndpoint } from './forward-endpoint-resolver';
import {
  resolveProviderUrl,
  runWithProviderUrls,
  type ProviderUrlConnection,
} from '../provider-urls/provider-urls';

/** The serving connection's URLs, as the forward options carry them (ADR 0012). */
function forwardUrlConnection(opts: {
  provider: string;
  authType?: string;
  providerRegion?: string | null;
  providerUrlOverrides?: Record<string, string> | null;
  providerUrlOverridesPrivate?: Record<string, boolean> | null;
  providerBaseUrl?: string | null;
  providerBaseUrlAllowsPrivate?: boolean;
}): ProviderUrlConnection {
  return {
    provider: opts.provider,
    authType: opts.authType ?? 'api_key',
    region: opts.providerRegion ?? null,
    urlOverrides: opts.providerUrlOverrides ?? null,
    urlOverridesPrivate: opts.providerUrlOverridesPrivate ?? null,
    baseUrl: opts.providerBaseUrl ?? null,
    allowPrivate: opts.providerBaseUrlAllowsPrivate !== false,
  };
}
import { OpenaiOauthService } from '../oauth/openai/openai-oauth.service';
import { MinimaxOauthService } from '../oauth/minimax/minimax-oauth.service';
import { AnthropicOauthService } from '../oauth/anthropic/anthropic-oauth.service';
import { GeminiOauthService } from '../oauth/gemini/gemini-oauth.service';
import { KiroOauthService } from '../oauth/kiro/kiro-oauth.service';
import { XaiOauthService } from '../oauth/xai/xai-oauth.service';
import { OpencodeOauthService } from '../oauth/opencode/opencode-oauth.service';
import { ModelPricingCacheService } from '../../model-prices/model-pricing-cache.service';
import { ProviderClient, ForwardResult } from './provider-client';
import { resolveEndpointKey } from './provider-endpoints';
import { CopilotTokenService } from './copilot-token.service';
import { ReasoningContentCache } from './reasoning-content-cache';
import { buildProviderExtraHeaders } from './provider-hooks';
import { anthropicWorkspaceHeaders } from '../anthropic-workspace';
import { shouldTriggerFallback } from './fallback-status-codes';
import { peekStreamStart, streamWarmupMsFor } from './stream-warmup';
import { noteServedFromBody, servedSniffer } from './served-provider';
import { validStreamIdleOverride } from './stream-writer';
import {
  EMBEDDED_UPSTREAM_ERROR_HEADER,
  embeddedErrorResponse,
  embeddedUpstreamError,
  isContextLengthBody,
  isEmbeddedErrorCheckEnabled,
} from './upstream-error-classifier';
import {
  parseUpstreamRetryPolicy,
  planRetryWait,
  resolveUpstreamRetryPolicy,
  waitUnlessAborted,
  type UpstreamRetryPolicy,
} from './upstream-retry';
import { InstanceSettingsService } from '../../instance-settings/instance-settings.service';
import {
  buildEmptyResponseError,
  isEmptyResponseFallbackEnabled,
  isEmptySuccessPayload,
} from './empty-response';
import {
  isCompletionRepairEnabled,
  repairChatCompletionBody,
  repairFailureResponse,
  servedModelCheckApplies,
  servedModelMismatch,
} from './completion-repair';
import { createCompletionRepairStream, peekFirstSseJson } from './completion-repair-stream';
import { LARGE_SSE_EVENT_SIZE } from './sse-parser';

/** Largest non-streaming body the completion repair parses. */
const COMPLETION_REPAIR_MAX_BYTES = 8 * 1024 * 1024;
/** Most time spent reading a stream's first event for the served-model check. */
const STREAM_IDENTITY_PEEK_MS = 15_000;
import { inferProviderFromModelName } from '../../common/utils/provider-aliases';
import { normalizeProviderModel } from '../../common/utils/anthropic-model-id';
import {
  isTransportError,
  buildTransportErrorResponse,
  describeTransportError,
} from './proxy-transport';
import type {
  SignatureLookup,
  ThinkingBlockLookup,
  ResolveChatBody,
  ProviderAttemptRef,
  StartProviderAttempt,
} from './proxy-types';
import type { ProxyApiMode } from './proxy-types';
import { isRefreshableOAuthCredential, refreshRejectedOAuthCredential } from './oauth-credentials';
import {
  buildCredentialFailureFallback,
  buildCredentialFailureForward,
  presentCredentialFailure,
  resolveRouteCredentials,
  type RouteCredentialDeps,
} from './route-credentials';
import { recordingResponseFromText } from './attempt-recording-capture';
import { parseQuotaSignal, quotaFamilyOf, type QuotaSignal } from './quota-reset';
import { isSharedFreeKey } from '../../common/constants/subscription-clients';
import {
  CredentialRejectionCooldown,
  type RejectedCredentialRef,
} from './credential-rejection-cooldown';

// Fallback cooldown applied when an upstream 429 carries no usable Retry-After.
// Kept short (15s) on purpose: many providers rate-limit on brief RPM/burst
// windows and omit Retry-After entirely, so a long blackout would sideline a
// route that recovered seconds later. Explicit Retry-After values are always
// honored (capped at MAX) regardless of this default.
const RATE_LIMIT_COOLDOWN_DEFAULT_MS = 15_000;
const RATE_LIMIT_COOLDOWN_MAX_MS = 5 * 60_000;
// An error that reports an exhausted quota (a subscription window, a spend
// cap, an empty balance; see quota-reset.ts) stays exhausted until the stated
// reset, often hours or days away. Without any reset the route rests for an
// hour rather than the short default.
const QUOTA_COOLDOWN_DEFAULT_MS = 60 * 60_000;
// A reset the provider itself stated (a header, the error body) is honored as
// is: weekly and monthly windows last far longer than a day. The cap only
// guards against a nonsensical value.
const PROVIDER_RESET_MAX_MS = 35 * 24 * 60 * 60_000;
// Cooldown-key suffixes for limits wider than one model (never a model id).
const CONNECTION_SCOPE_KEY = '\u0001connection';
const FAMILY_SCOPE_PREFIX = '\u0001family:';
const MAX_RATE_LIMIT_COOLDOWNS = 2_000;
// Statuses that move a custom provider's request on to the next key of its pool.
const KEY_POOL_ROTATE_STATUSES = new Set([401, 403, 429]);
const PROVIDER_ATTEMPT_REF = Symbol('providerAttemptRef');

type AttemptTaggedError = Error & { [PROVIDER_ATTEMPT_REF]?: ProviderAttemptRef };

function attemptFromError(error: unknown): ProviderAttemptRef | undefined {
  return error instanceof Error ? (error as AttemptTaggedError)[PROVIDER_ATTEMPT_REF] : undefined;
}

export interface FailedFallback {
  model: string;
  provider: string;
  fallbackIndex: number;
  status: number;
  errorBody: string;
  // Auth used for this specific attempt. When the caller passes structured
  // routes the value is taken from the route; otherwise it falls back to the
  // legacy inference path. Either way the recorder can attribute the error
  // to the actual credential that failed instead of inheriting the primary's.
  authType?: AuthType;
  // The tenant_providers row that served this failed attempt, so the recorded
  // error row is scoped to the right connection. NULL for local/Ollama.
  tenantProviderId?: string | null;
  // Label of that same connection, so a failed hop records the key it used
  // instead of inheriting the primary's label.
  keyLabel?: string;
  attempt?: ProviderAttemptRef;
  /** False when the route was rejected locally (for example by a cooldown). */
  providerCallStarted?: boolean;
  /**
   * Params snapshot of this hop, under its own route's scope. Filled by the
   * proxy after the chain runs; absent rows fall back to the request's.
   */
  requestParams?: RequestParamDefaults | null;
}

@Injectable()
export class ProxyFallbackService implements OnModuleDestroy {
  private readonly logger = new Logger(ProxyFallbackService.name);
  private readonly rateLimitCooldowns = new Map<string, number>();
  private readonly credentialRejections = new CredentialRejectionCooldown();
  private readonly unregisterMetrics: () => void;

  constructor(
    private readonly providerKeyService: ProviderKeyService,
    @InjectRepository(CustomProvider)
    private readonly customProviderRepo: Repository<CustomProvider>,
    private readonly openaiOauth: OpenaiOauthService,
    private readonly minimaxOauth: MinimaxOauthService,
    private readonly anthropicOauth: AnthropicOauthService,
    private readonly geminiOauth: GeminiOauthService,
    private readonly kiroOauth: KiroOauthService,
    private readonly xaiOauth: XaiOauthService,
    private readonly providerClient: ProviderClient,
    private readonly copilotToken: CopilotTokenService,
    private readonly pricingCache: ModelPricingCacheService,
    private readonly modelParamsService: AgentModelParamsService,
    private readonly providerParamSpecs: ProviderParamSpecService,
    private readonly reasoningCache: ReasoningContentCache,
    @Optional() private readonly egress?: ProxyEgressService,
    @Optional() private readonly opencodeOauth?: OpencodeOauthService,
    @Optional() private readonly quotaSnapshots?: QuotaSnapshotService,
    @Optional() private readonly modelsDev?: ModelsDevSyncService,
    @Optional() private readonly providerService?: ProviderService,
    @Optional() private readonly instanceSettings?: InstanceSettingsService,
  ) {
    this.unregisterMetrics = proxyMetrics.registerGaugeCollector('proxy_fallback', () => [
      {
        name: 'thinker_memory_cache_entries',
        help: 'Current entry count of in-memory backend caches and maps.',
        labels: { cache: 'rate_limit_cooldowns' },
        value: this.rateLimitCooldowns.size,
      },
      {
        name: 'thinker_memory_cache_entries',
        help: 'Current entry count of in-memory backend caches and maps.',
        labels: { cache: 'credential_rejections' },
        value: this.credentialRejections.size,
      },
    ]);
  }

  onModuleDestroy(): void {
    this.unregisterMetrics();
  }

  /** The model's max output from the models.dev catalog, when known (#753). */
  private modelMaxOutputTokens(provider: string, model: string): number | undefined {
    if (!this.modelsDev) return undefined;
    const bare = model.includes('/') ? model.slice(model.indexOf('/') + 1) : model;
    const entry =
      this.modelsDev.lookupModel(provider, model) ??
      this.modelsDev.lookupModel(provider, bare) ??
      this.modelsDev.lookupModelAcrossProviders(bare);
    const max = entry?.maxOutputTokens;
    return typeof max === 'number' && max > 0 ? max : undefined;
  }

  /**
   * Per-attempt merge: look up the user's saved params for this
   * (agent, provider, auth_type, model) tuple and fold them into the
   * outbound body. Returns the original body unchanged when no config
   * exists — the provider's natural default applies in that case.
   *
   * Async because saved values still live in the route-scoped params table;
   * the service caches the agent's full row set, so steady-state cost is a
   * Map lookup, not a query. The MPS catalog itself is static/fetched metadata.
   */
  private async applyParamMerge(
    body: Record<string, unknown>,
    ctx: ParamMergeContext | undefined,
    route: ModelRoute | null | undefined,
    provider: string,
    authType: AuthType | string | undefined,
    model: string,
  ): Promise<Record<string, unknown>> {
    if (!ctx || !authType) return body;
    const modelParams = await this.modelParamsService.get(
      ctx.agentId,
      ctx.scopeFor(route),
      provider,
      authType as AuthType,
      model,
    );
    const specs = await this.providerParamSpecs.getSpecs(provider, authType as AuthType, model);
    return applyRequestParamDefaults(body, modelParams, specs);
  }

  async tryFallbacks(
    agentId: string,
    tenantId: string,
    fallbackModels: string[],
    body: Record<string, unknown>,
    stream: boolean,
    sessionKey: string,
    primaryModel: string,
    signal?: AbortSignal,
    primaryProvider?: string,
    primaryAuthType?: string,
    signatureLookup?: SignatureLookup,
    thinkingLookup?: ThinkingBlockLookup,
    apiMode?: ProxyApiMode,
    resolveChatBody?: ResolveChatBody,
    fallbackRoutes?: ModelRoute[] | null,
    paramMergeContext?: ParamMergeContext,
    startProviderAttempt?: StartProviderAttempt,
    /** Dashboard URL embedded in mid-chain M100/M102 credential failure bodies. */
    credentialDashboardUrl?: string,
    providerCacheKey?: string,
    reasoningCacheKey?: string,
    /** The caller's raw `anthropic-beta` header; a fallback hop onto Anthropic needs it too. */
    clientAnthropicBeta?: string | string[],
    opencodeCaller?: Record<string, string> | null,
  ): Promise<{
    success: {
      forward: ForwardResult;
      model: string;
      provider: string;
      fallbackIndex: number;
      authType?: AuthType;
      keyLabel?: string;
      tenantProviderId: string | null;
    } | null;
    failures: FailedFallback[];
  }> {
    const failures: FailedFallback[] = [];

    // Track auth types that already failed per provider so fallbacks for the
    // same provider try a different credential (fixes #1272). Only used on
    // the legacy inference path — when fallbackRoutes is present, the route's
    // explicit auth wins.
    const failedAuthByProvider = new Map<string, Set<string>>();
    if (primaryProvider && primaryAuthType) {
      failedAuthByProvider.set(primaryProvider.toLowerCase(), new Set([primaryAuthType]));
    }

    const useStructuredRoutes =
      Array.isArray(fallbackRoutes) && fallbackRoutes.length === fallbackModels.length;

    for (let i = 0; i < fallbackModels.length; i++) {
      if (signal?.aborted) {
        throw signal.reason instanceof Error
          ? signal.reason
          : new DOMException('Client disconnected', 'AbortError');
      }
      const requestedModel = fallbackModels[i];
      const route = useStructuredRoutes ? fallbackRoutes![i] : null;
      let provider: string | undefined;
      let authType: AuthType;
      // Pinned key label: prefer the structured route's keyLabel. Each
      // fallback can be pinned to a specific provider key (e.g. "Work" vs
      // "Personal" Anthropic Console). When no label is supplied for a
      // subscription fallback, resolve the priority-0 key's label so OAuth
      // refresh persistence updates the same key getProviderApiKey selected.
      let providerKeyLabel = route?.keyLabel ?? undefined;

      if (route) {
        provider = route.provider;
        authType = route.authType;
      } else {
        const pricing = this.pricingCache.getByModel(requestedModel);
        if (CustomProviderService.isCustom(requestedModel)) {
          const slashIdx = requestedModel.indexOf('/');
          provider = slashIdx > 0 ? requestedModel.substring(0, slashIdx) : requestedModel;
        } else {
          const prefix = inferProviderFromModelName(requestedModel);
          provider =
            (prefix && (await this.providerKeyService.hasActiveProvider(tenantId, prefix, agentId))
              ? prefix
              : undefined) ??
            pricing?.provider ??
            (await this.providerKeyService.findProviderForModel(tenantId, requestedModel, agentId));
        }
        if (!provider) {
          this.logger.debug(`Fallback ${i}: skipping model=${requestedModel} (no provider data)`);
          continue;
        }
        const excludeAuth = failedAuthByProvider.get(provider.toLowerCase());
        authType = (await this.providerKeyService.getAuthType(
          tenantId,
          provider,
          excludeAuth,
          agentId,
        )) as AuthType;
      }
      const model = normalizeProviderModel(provider, requestedModel);
      // Same credential resolution as primary (select key + OAuth unwrap).
      const credentials = await resolveRouteCredentials(this.routeCredentialDeps(), {
        agentId,
        tenantId,
        provider,
        authType,
        providerKeyLabel,
      });
      if (!credentials.ok) {
        this.logger.debug(
          `Fallback ${i}: credential failure model=${model} provider=${provider} reason=${credentials.reason}`,
        );
        failures.push(
          buildCredentialFailureFallback({
            model,
            provider,
            fallbackIndex: i,
            authType,
            tenantProviderId: credentials.tenantProviderId,
            keyLabel: providerKeyLabel,
            presentation: presentCredentialFailure(
              credentials.reason,
              provider,
              credentialDashboardUrl ?? 'the dashboard',
            ),
            startProviderAttempt,
          }),
        );
        continue;
      }
      // resolveRouteCredentials always reports the row it selected, which may
      // differ from the pin when the pin matched nothing.
      providerKeyLabel = credentials.keyLabel;
      let tenantProviderId = credentials.tenantProviderId;

      this.logger.log(
        `Fallback ${i}: trying model=${model} provider=${provider} auth_type=${authType} (primary=${primaryModel})`,
      );

      // A hop's stream is warmed up exactly like the primary's: a 200 that
      // never sends a byte, or whose first event is an error, becomes a failed
      // hop, so the next route still gets its turn instead of the client
      // receiving a dead stream.
      const forward = await this.tryForwardToProvider({
        provider,
        apiKey: credentials.apiKey,
        model,
        body,
        resolveChatBody,
        stream,
        sessionKey,
        reasoningCacheKey,
        providerCacheKey,
        signal,
        agentId,
        tenantId,
        rawApiKey: credentials.rawApiKey,
        providerKeyLabel,
        authType,
        apiMode,
        resourceUrl: credentials.resourceUrl,
        providerRegion: credentials.providerRegion,
        providerBaseUrl: credentials.providerBaseUrl,
        providerBaseUrlAllowsPrivate: credentials.providerBaseUrlAllowsPrivate,
        providerUrlOverrides: credentials.providerUrlOverrides,
        providerUrlOverridesPrivate: credentials.providerUrlOverridesPrivate,
        signatureLookup,
        thinkingLookup,
        clientAnthropicBeta,
        opencodeCaller,
        paramMergeContext,
        paramsRoute: route,
        tenantProviderId,
        startProviderAttempt,
        warmupMs: streamWarmupMsFor(provider, {
          connectionMs: credentials.streamWarmupMs,
          local: authType === 'local',
        }),
        hasNextRoute: i < fallbackModels.length - 1,
        streamIdleTimeoutMs: credentials.streamIdleTimeoutMs,
        upstreamRetryMode: credentials.upstreamRetryMode,
        streamLoopGuard: credentials.streamLoopGuard,
      });
      // A custom provider's key pool may have rotated to another key.
      if (forward.servedByKey) {
        tenantProviderId = forward.servedByKey.tenantProviderId;
        providerKeyLabel = forward.servedByKey.keyLabel;
      }

      if (forward.response.ok) {
        return {
          success: {
            forward,
            model,
            provider,
            fallbackIndex: i,
            authType,
            // Label of the connection row that served the attempt — stamped
            // alongside its tenant_provider_id so the pair always matches.
            keyLabel: providerKeyLabel,
            tenantProviderId,
          },
          failures,
        };
      }

      const errorBody = await forward.response.text();
      await forward.attempt?.finishRecording?.(recordingResponseFromText(errorBody));
      failures.push({
        model,
        provider,
        fallbackIndex: i,
        status: forward.response.status,
        errorBody,
        authType,
        tenantProviderId,
        // Selected-row label (credentials.keyLabel already folded in above),
        // so this row's label and tenant_provider_id name the same connection.
        keyLabel: providerKeyLabel,
        attempt: forward.attempt,
        providerCallStarted: forward.providerCallStarted,
      });

      const existing = failedAuthByProvider.get(provider.toLowerCase());
      const updated = new Set(existing);
      updated.add(authType);
      failedAuthByProvider.set(provider.toLowerCase(), updated);

      if (!shouldTriggerFallback(forward.response.status)) break;
    }
    return { success: null, failures };
  }

  private routeCredentialDeps(): RouteCredentialDeps {
    return {
      providerKeyService: this.providerKeyService,
      oauth: {
        openaiOauth: this.openaiOauth,
        minimaxOauth: this.minimaxOauth,
        anthropicOauth: this.anthropicOauth,
        geminiOauth: this.geminiOauth,
        kiroOauth: this.kiroOauth,
        xaiOauth: this.xaiOauth,
        opencodeOauth: this.opencodeOauth,
      },
      egress: this.egress,
    };
  }

  /**
   * Forward one route hop. A custom provider with several API keys is a key
   * pool: when the selected key is refused (401/403) or rate limited (429),
   * the same request moves on to the provider's next key in priority order.
   * Keys still in a 429 cooldown or remembered as rejected are skipped without
   * a provider call, unless no other key is left to try.
   */
  async tryForwardToProvider(opts: ForwardProviderOptions): Promise<ForwardResult> {
    let result = await this.tryKeyPool(opts);
    // Read per request: cheap (env + an in-memory setting), and tests can
    // vary the environment.
    const policy = resolveUpstreamRetryPolicy(
      parseUpstreamRetryPolicy(),
      this.instanceSettings?.upstreamRetry() ?? null,
      opts.upstreamRetryMode,
    );
    // Nothing reaches the client before this returns: the hop is committed
    // (and its first byte relayed) by the caller, so a repeat here never
    // follows bytes already sent.
    for (let retry = 1; retry <= policy.retries; retry++) {
      const wait = await this.sameRouteRetryWait(result, opts, policy, retry);
      if (!wait) break;
      this.logger.warn(
        `Upstream retry ${retry}/${policy.retries}: provider=${opts.provider} model=${opts.model} status=${result.response.status}; same route in ${wait.waitMs}ms (${wait.source})`,
      );
      if (!(await waitUnlessAborted(wait.waitMs, opts.signal))) break;
      // The failed answer may have started a 429 cooldown for this route;
      // the wait it asked for is over, so the repeat must reach the provider
      // and, when it succeeds, leave the route usable. A repeat that fails
      // again records its own cooldown.
      this.clearRetriedRouteCooldowns(opts, result);
      await this.supersedeFailedAttempt(result);
      result = await this.tryKeyPool(opts);
    }
    return result;
  }

  /**
   * Same-route retry of a transient upstream failure (report from NOC
   * Norte, P4; #764): only the configured statuses, never a context-window
   * overflow (the same route refuses again) nor a route skipped locally, and
   * in `last-route` mode only when no other route is left. Returns the wait
   * before the repeat (the provider's Retry-After or reset within the cap,
   * else backoff with jitter), or null to go on to the fallback.
   */
  private async sameRouteRetryWait(
    result: ForwardResult,
    opts: ForwardProviderOptions,
    policy: UpstreamRetryPolicy,
    retry: number,
  ): Promise<{ waitMs: number; source: string } | null> {
    if (policy.mode === 'off' || result.response.ok) return null;
    const status = result.response.status;
    if (!policy.statuses.has(status)) return null;
    if (policy.mode === 'last-route' && opts.hasNextRoute) return null;
    if (opts.signal?.aborted) return null;
    if (result.providerCallStarted === false) return null;
    const text = await result.response
      .clone()
      .text()
      .catch(() => '');
    if (isContextLengthBody(text)) return null;
    const quota =
      status >= 400 && status < 500
        ? parseQuotaSignal(
            { provider: opts.provider, authType: opts.authType },
            status,
            result.response.headers,
            text,
          )
        : null;
    const plan = planRetryWait(
      {
        status,
        headers: result.response.headers,
        quotaExhausted: quota?.exhausted === true,
        quotaResetMs: quota?.resetInMs,
      },
      retry,
      policy,
    );
    if (!plan.retry) {
      this.logger.debug(
        `Upstream retry skipped: provider=${opts.provider} model=${opts.model} status=${status} (${plan.reason})`,
      );
      return null;
    }
    return plan;
  }

  /** Drop the cooldowns covering the route a same-route retry repeats. */
  private clearRetriedRouteCooldowns(opts: ForwardProviderOptions, result: ForwardResult): void {
    const keys = new Set(this.rateLimitCooldownKeys(opts));
    if (result.servedByKey) {
      for (const key of this.rateLimitCooldownKeys({
        ...opts,
        providerKeyLabel: result.servedByKey.keyLabel,
      })) {
        keys.add(key);
      }
    }
    for (const key of keys) this.rateLimitCooldowns.delete(key);
  }

  /** One hop over the connection's key pool (see tryForwardToProvider). */
  private async tryKeyPool(opts: ForwardProviderOptions): Promise<ForwardResult> {
    const pool = await this.keyPoolCandidates(opts);
    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[i];
      const isLast = i === pool.length - 1;
      if (!isLast && this.isCredentialSkipped(candidate)) continue;
      const forward = await this.forwardWithKey(candidate);
      const rotated = candidate !== opts;
      const result: ForwardResult = rotated
        ? {
            ...forward,
            servedByKey: {
              tenantProviderId: candidate.tenantProviderId!,
              keyLabel: candidate.providerKeyLabel!,
            },
          }
        : forward;
      if (isLast || forward.response.ok || !KEY_POOL_ROTATE_STATUSES.has(forward.response.status)) {
        return result;
      }
      if (forward.response.status === 403) {
        const body = await forward.response
          .clone()
          .text()
          .catch(() => '');
        if (isRequestRefusal(403, body)) return result;
      }
      await this.supersedeFailedAttempt(forward);
      this.logger.warn(
        `Key pool: provider=${opts.provider} model=${opts.model} key=${JSON.stringify(
          candidate.providerKeyLabel ?? 'default',
        )} returned ${forward.response.status}; trying the next key`,
      );
    }
    // Unreachable: the pool always holds at least the selected key.
    return this.forwardWithKey(opts);
  }

  /**
   * The keys one hop may try: the selected one (the route's pin, else the
   * first by priority) and then the provider's other active keys in priority
   * order. Only custom providers form a pool; every other provider gets just
   * the key the caller resolved, since its keys are pinned per route.
   */
  private async keyPoolCandidates(opts: ForwardProviderOptions): Promise<ForwardProviderOptions[]> {
    if (
      !opts.tenantId ||
      !opts.tenantProviderId ||
      !CustomProviderService.isCustom(opts.provider)
    ) {
      return [opts];
    }
    const keys = await this.providerKeyService.getProviderKeys(
      opts.tenantId,
      opts.provider,
      opts.authType as AuthType | undefined,
      opts.agentId,
    );
    if (!Array.isArray(keys)) return [opts];
    const others = keys.filter((k) => k.id !== opts.tenantProviderId && !!k.apiKey);
    return [
      opts,
      ...others.map((k) => ({
        ...opts,
        apiKey: k.apiKey!,
        rawApiKey: k.apiKey!,
        providerKeyLabel: k.label,
        tenantProviderId: k.id,
        providerRegion: k.region,
        providerBaseUrl: k.baseUrl ?? null,
        providerBaseUrlAllowsPrivate: k.baseUrlAllowsPrivate !== false,
        providerUrlOverrides: k.urlOverrides ?? null,
        providerUrlOverridesPrivate: k.urlOverridesPrivate ?? null,
      })),
    ];
  }

  /** True when a key would be skipped locally (429 cooldown or remembered 401). */
  private isCredentialSkipped(opts: ForwardProviderOptions): boolean {
    return (
      this.getActiveRateLimitCooldown(opts) !== null ||
      this.credentialRejections.rejectedUntil(this.credentialRef(opts, opts.apiKey)) !== null
    );
  }

  /**
   * The provider signed this subscription out outside the refresh lock (the
   * Copilot token exchange): mark the connection (#757) and fail the hop as
   * M102 so the chain moves on, without a provider call.
   */
  private async buildReconnectRequiredForward(
    opts: ForwardProviderOptions,
    err: OAuthReconnectRequiredError,
  ): Promise<ForwardResult> {
    if (opts.tenantId && opts.tenantProviderId && this.providerService) {
      await this.providerService
        .markReconnectRequired(opts.tenantId, opts.tenantProviderId, err.reason)
        .catch((markErr) =>
          this.logger.warn(`Could not mark ${opts.provider} reconnect required: ${markErr}`),
        );
    }
    return buildCredentialFailureForward({
      provider: opts.provider,
      model: opts.model,
      authType: opts.authType as AuthType | undefined,
      tenantProviderId: opts.tenantProviderId ?? null,
      keyLabel: opts.providerKeyLabel,
      presentation: presentCredentialFailure(
        'subscription_credentials_unusable',
        opts.provider,
        'the dashboard',
      ),
      startProviderAttempt: opts.startProviderAttempt,
    });
  }

  /** Close a provider attempt that a later key of the pool replaces. */
  private async supersedeFailedAttempt(forward: ForwardResult): Promise<void> {
    const errorBody = await forward.response.text().catch(() => '');
    await forward.attempt?.finishRecording?.(recordingResponseFromText(errorBody));
    await forward.attempt?.completeFailure?.({
      status: forward.response.status,
      errorBody,
      superseded: true,
    });
  }

  /** Each key (connection) goes out through its own outbound proxy chain. */
  private async forwardWithKey(opts: ForwardProviderOptions): Promise<ForwardResult> {
    if (!this.egress) return this.forwardWithKeyInScope(opts);
    const scope = await this.egress.scopeForConnection(
      opts.tenantId,
      opts.provider,
      opts.tenantProviderId,
    );
    return runWithOutboundScope(scope, () => this.forwardWithKeyInScope(opts));
  }

  private async forwardWithKeyInScope(opts: ForwardProviderOptions): Promise<ForwardResult> {
    if (isSharedFreeKey(opts.provider, opts.apiKey) && !opts.opencodeCaller) {
      return this.buildOpencodeFreeCallerForward(opts);
    }
    const cooldown = this.getActiveRateLimitCooldown(opts);
    if (cooldown) {
      return this.buildRateLimitCooldownForward(opts, cooldown);
    }
    const rejectedUntil = this.credentialRejections.rejectedUntil(
      this.credentialRef(opts, opts.apiKey),
    );
    if (rejectedUntil) {
      return this.buildCredentialRejectedForward(opts, rejectedUntil);
    }

    try {
      const forward = await this.forwardToProvider(opts);
      const { forward: result, apiKey } = await this.retryOAuthSubscriptionAfterRejectedToken(
        opts,
        forward,
      );
      await this.recordRateLimitCooldown(opts, result.response);
      // Quota headers (windows, credits, balance) ride on every response;
      // reading them is synchronous and does no I/O.
      this.quotaSnapshots?.observeHeaders(
        {
          connectionId: opts.tenantProviderId ?? undefined,
          tenantId: opts.tenantId,
          provider: opts.provider,
          authType: opts.authType,
          model: opts.model,
        },
        result.response.headers,
      );
      // Still 401 after any OAuth refresh: the credential is stale (refresh
      // rejected, or the account itself is refused). Skip it until it changes.
      if (result.response.status === 401) {
        this.credentialRejections.reject(this.credentialRef(opts, apiKey));
      }
      const idle = validStreamIdleOverride(opts.streamIdleTimeoutMs);
      if (idle !== undefined) result.streamIdleTimeoutMs = idle;
      if (opts.streamLoopGuard) result.streamLoopGuard = true;
      const buffered = await this.bufferNonStreamBody(result, opts);
      const peeked = await this.repairStream(await this.peekStreamBody(buffered, opts), opts);
      // A 200 turned into a failed hop must not keep its session pinned.
      if (result.response.ok && !peeked.response.ok) peeked.onStreamFailure?.();
      // An error rebuilt from a 200 body or stream start counts like a real
      // one: a 429 starts the same cooldown.
      if (peeked.response.headers.get(EMBEDDED_UPSTREAM_ERROR_HEADER)) {
        await this.recordRateLimitCooldown(opts, peeked.response);
      }
      return peeked;
    } catch (error) {
      if (opts.signal?.aborted) throw error;
      if (!isTransportError(error)) throw error;

      const failureResponse = buildTransportErrorResponse(error);
      const message = describeTransportError(error);
      this.logger.warn(
        `Provider transport failure: provider=${opts.provider} model=${opts.model} status=${failureResponse.status} message=${message}`,
      );

      return {
        response: failureResponse,
        attempt: attemptFromError(error),
        providerCallStarted: true,
        isGoogle: false,
        isAnthropic: false,
        isChatGpt: false,
      };
    }
  }

  /**
   * Warm up a streaming hop before it is committed: a stall, an empty stream
   * or an error event before the first content becomes a failed hop (502, or
   * the error's own status) while nothing has reached the client yet.
   */
  private async peekStreamBody(
    forward: ForwardResult,
    opts: ForwardProviderOptions,
  ): Promise<ForwardResult> {
    const { response, attempt } = forward;
    if (!opts.stream || opts.warmupMs === undefined || !response.ok || !response.body) {
      return forward;
    }
    const peek = await peekStreamStart(response.body, {
      warmupMs: opts.warmupMs,
      signal: opts.signal,
      contentType: response.headers.get('content-type'),
    });
    if (peek.ok) {
      const sniffer = servedSniffer(attempt);
      return {
        ...forward,
        response: new Response(sniffer ? peek.stream.pipeThrough(sniffer) : peek.stream, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        }),
      };
    }
    if (attempt) attempt.completedAtMs = Date.now();
    if (peek.reason === 'aborted') {
      forward.onStreamFailure?.();
      throw opts.signal?.reason instanceof Error
        ? opts.signal.reason
        : new DOMException(peek.message || 'Client disconnected', 'AbortError');
    }
    if (peek.reason === 'upstream_error') {
      proxyMetrics.recordWarmupFailure('upstream_error');
      noteServedFromBody(attempt, peek.body);
      this.logger.warn(
        `Provider stream error before the first content: provider=${opts.provider} model=${opts.model} status=${peek.status}`,
      );
      return {
        ...forward,
        response: embeddedErrorResponse(
          { status: peek.status, body: peek.body, contextLength: peek.contextLength },
          undefined,
        ),
        providerCallStarted: true,
      };
    }
    proxyMetrics.recordWarmupFailure(peek.reason);
    this.logger.warn(
      `Stream warmup failed: provider=${opts.provider} model=${opts.model} reason=${peek.reason} message=${peek.message}`,
    );
    return {
      ...forward,
      response: new Response(
        JSON.stringify({ error: { message: `Stream warmup failed: ${peek.message}` } }),
        { status: 502, headers: { 'content-type': 'application/json' } },
      ),
    };
  }

  /**
   * Read a successful non-streaming body before the route is committed. The
   * fallback decision only sees the status line, so a provider that sends 200
   * headers and then times out or drops the socket mid-body used to fail later
   * in the response handler, as an M500 with no fallback. Reading it here turns
   * that failure into the same synthetic 503/504 as a pre-response transport
   * error, which the fallback chain already handles. Only buffers when the
   * caller is known to be non-streaming: nothing has reached the client yet, so
   * another route can still answer.
   */
  private async bufferNonStreamBody(
    forward: ForwardResult,
    opts: { stream?: boolean; signal?: AbortSignal; provider: string; model: string },
  ): Promise<ForwardResult> {
    const { response, attempt } = forward;
    if (opts.stream !== false || !response.ok || !response.body) return forward;
    try {
      const body = await response.arrayBuffer();
      // The attempt ends when its body does, not when headers arrived.
      if (attempt) attempt.completedAtMs = Date.now();
      noteServedFromBody(attempt, body);
      // A 200 with no content and zero tokens is a failed hop (#129).
      if (isEmptyResponseFallbackEnabled() && isEmptySuccessPayload(body)) {
        this.logger.warn(
          `Provider empty response: provider=${opts.provider} model=${opts.model} (no content, zero tokens)`,
        );
        return { ...forward, response: buildEmptyResponseError(), providerCallStarted: true };
      }
      // A 200 whose body is only `{"error": ...}` (OpenRouter's provider
      // failures): the real status, so fallback and retry see it.
      const embedded = isEmbeddedErrorCheckEnabled() ? embeddedUpstreamError(body) : null;
      if (embedded) {
        this.logger.warn(
          `Provider error inside a 200: provider=${opts.provider} model=${opts.model} status=${embedded.status}`,
        );
        return {
          ...forward,
          response: embeddedErrorResponse(embedded, response.headers),
          providerCallStarted: true,
        };
      }
      // Non-streaming routes that call `.json()` (or non-SSE Responses/ChatGPT)
      // must validate JSON here while the fallback chain can still recover;
      // otherwise an HTML gateway page or truncated payload blows up later as M500.
      const decodedText = new TextDecoder().decode(body);
      const trimmedText = decodedText.trimStart();
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      const isExpectedSse =
        (forward.isChatGpt || forward.isResponses) &&
        (contentType.includes('text/event-stream') ||
          trimmedText.startsWith('event:') ||
          trimmedText.startsWith('data:'));
      if (!isExpectedSse) {
        try {
          JSON.parse(decodedText);
        } catch {
          this.logger.warn(
            `Provider returned invalid JSON body on 200: provider=${opts.provider} model=${opts.model} content_type=${contentType || 'none'}`,
          );
          return {
            ...forward,
            response: embeddedErrorResponse(
              {
                status: 502,
                body: JSON.stringify({
                  error: {
                    message: 'Provider returned invalid JSON body',
                    type: 'upstream_invalid_json',
                  },
                }),
                contextLength: false,
              },
              response.headers,
            ),
            providerCallStarted: true,
          };
        }
      }
      const repaired = this.repairNonStreamBody(forward, body, opts);
      if (repaired instanceof Response) {
        return { ...forward, response: repaired, providerCallStarted: true };
      }
      return {
        ...forward,
        response: new Response(repaired, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        }),
      };
    } catch (error) {
      if (attempt) attempt.completedAtMs = Date.now();
      if (opts.signal?.aborted || !isTransportError(error)) {
        if (attempt && error instanceof Error) {
          (error as AttemptTaggedError)[PROVIDER_ATTEMPT_REF] = attempt;
        }
        throw error;
      }
      const failureResponse = buildTransportErrorResponse(error);
      this.logger.warn(
        `Provider body read failure: provider=${opts.provider} model=${opts.model} status=${failureResponse.status} message=${describeTransportError(error)}`,
      );
      return { ...forward, response: failureResponse, providerCallStarted: true };
    }
  }

  /**
   * Repair a buffered Chat Completions 200 (completion-repair.ts): `<think>`
   * to reasoning, text tool calls to `tool_calls`, double-encoded arguments,
   * JSON out of prose. A body that is not a real answer (another model
   * served, a gateway banner, no JSON when JSON was asked) becomes a 502 so
   * the next route gets its turn. Returns the bytes to send, or that 502.
   */
  private repairNonStreamBody(
    forward: ForwardResult,
    body: ArrayBuffer,
    opts: { provider: string; model: string },
  ): ArrayBuffer | Response {
    if (forward.wireFormat !== 'openai_chat_completions' || !isCompletionRepairEnabled()) {
      return body;
    }
    if (body.byteLength === 0 || body.byteLength > COMPLETION_REPAIR_MAX_BYTES) return body;
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return body;
    }
    const result = repairChatCompletionBody(parsed, forward.repairHints, {
      requested: opts.model,
      checkIdentity: servedModelCheckApplies(opts.provider),
    });
    if (result.failure) {
      this.logger.warn(
        `Provider answer rejected: provider=${opts.provider} model=${opts.model} reason=${result.failure.kind} message=${result.failure.message}`,
      );
      return repairFailureResponse(result.failure);
    }
    if (!result.changed) return body;
    this.logger.debug(
      `Completion repaired: provider=${opts.provider} model=${opts.model} ${result.notes.join(',')}`,
    );
    return new TextEncoder().encode(JSON.stringify(parsed)).buffer as ArrayBuffer;
  }

  /**
   * Streaming side of repairNonStreamBody: the served-model check reads the
   * first event before the hop is committed, then the stream goes through
   * the `<think>` and text-tool-call repair (completion-repair-stream.ts).
   */
  private async repairStream(
    forward: ForwardResult,
    opts: ForwardProviderOptions,
  ): Promise<ForwardResult> {
    const { response } = forward;
    if (
      !opts.stream ||
      forward.wireFormat !== 'openai_chat_completions' ||
      !response.ok ||
      !response.body ||
      !isCompletionRepairEnabled() ||
      !(response.headers.get('content-type') ?? '').toLowerCase().includes('event-stream')
    ) {
      return forward;
    }
    let source: ReadableStream<Uint8Array> = response.body;
    if (servedModelCheckApplies(opts.provider)) {
      const peek = await peekFirstSseJson(source, {
        timeoutMs: STREAM_IDENTITY_PEEK_MS,
        signal: opts.signal,
      });
      source = peek.stream;
      const served = typeof peek.first?.model === 'string' ? peek.first.model : undefined;
      if (servedModelMismatch(opts.model, served)) {
        source.cancel().catch(() => {});
        if (forward.attempt) forward.attempt.completedAtMs = Date.now();
        const failure = {
          kind: 'served_model_mismatch' as const,
          message: `Provider served "${served}" for requested model "${opts.model}"`,
        };
        this.logger.warn(
          `Provider answer rejected: provider=${opts.provider} model=${opts.model} reason=${failure.kind} message=${failure.message}`,
        );
        return { ...forward, response: repairFailureResponse(failure), providerCallStarted: true };
      }
    }
    return {
      ...forward,
      response: new Response(
        source.pipeThrough(
          createCompletionRepairStream(
            forward.repairHints,
            forward.largeEvents ? LARGE_SSE_EVENT_SIZE : undefined,
          ),
        ),
        {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        },
      ),
    };
  }

  /**
   * The latest expiry among the cooldowns that cover this route: its own
   * model, the model's family, or the whole connection.
   */
  private getActiveRateLimitCooldown(opts: ForwardProviderOptions): number | null {
    const now = Date.now();
    let latest: number | null = null;
    for (const key of this.rateLimitCooldownKeys(opts)) {
      const expiresAt = this.rateLimitCooldowns.get(key);
      if (!expiresAt) continue;
      if (expiresAt <= now) {
        this.rateLimitCooldowns.delete(key);
        continue;
      }
      if (latest === null || expiresAt > latest) latest = expiresAt;
    }
    return latest;
  }

  /**
   * Drop every cooldown of a connection (model, family and connection
   * scopes), for example after a quota poll shows it is usable again.
   */
  clearConnectionCooldowns(ref: {
    tenantId?: string;
    agentId?: string;
    provider: string;
    authType?: string;
    providerKeyLabel?: string;
    /** Keep per-model cooldowns: drop only the family and connection ones. */
    quotaScopesOnly?: boolean;
  }): number {
    // Require a tenant or agent scope so a call can never clear cooldowns across tenants.
    if (!ref.tenantId && !ref.agentId) return 0;
    let cleared = 0;
    const provider = ref.provider.toLowerCase();
    for (const key of [...this.rateLimitCooldowns.keys()]) {
      const [tenantId, agentId, keyProvider, authType, label] = key.split('\u0000');
      if (keyProvider !== provider) continue;
      if (ref.tenantId && tenantId !== ref.tenantId) continue;
      if (ref.agentId && agentId !== ref.agentId) continue;
      if (ref.authType && authType !== ref.authType) continue;
      if (ref.providerKeyLabel !== undefined && label !== ref.providerKeyLabel) continue;
      if (ref.quotaScopesOnly && !key.includes('\u0001')) continue;
      this.rateLimitCooldowns.delete(key);
      cleared++;
    }
    return cleared;
  }

  private buildRateLimitCooldownForward(
    opts: ForwardProviderOptions,
    expiresAt: number,
  ): ForwardResult {
    const message =
      `Provider route temporarily cooling down after an upstream 429: ` +
      `${opts.provider}/${opts.model}`;
    return this.buildLocalSkipForward(opts, 429, message, expiresAt);
  }

  /**
   * OpenCode free models serve only the OpenCode app (ADR 0016): any other
   * caller would get a 429 FreeUsageLimitError, so the route is skipped
   * locally and the chain moves on without spending the shared free quota.
   */
  private buildOpencodeFreeCallerForward(opts: ForwardProviderOptions): ForwardResult {
    const message =
      `${opts.provider}/${opts.model} uses the free "public" key, which OpenCode serves only ` +
      `to the OpenCode app. This request came from another client; use an OpenCode API key ` +
      `or call it from OpenCode.`;
    return this.buildLocalSkipForward(opts, 403, message, Date.now());
  }

  private buildCredentialRejectedForward(
    opts: ForwardProviderOptions,
    expiresAt: number,
  ): ForwardResult {
    const credential = opts.providerKeyLabel ? `"${opts.providerKeyLabel}" ` : '';
    const message =
      `${opts.provider} rejected the ${credential}credential with a 401 and it is skipped ` +
      `for now. Reconnect or replace it if this continues.`;
    return this.buildLocalSkipForward(opts, 401, message, expiresAt);
  }

  /**
   * A route skipped locally, without calling the provider. The status keeps
   * the fallback chain moving; the attempt is not persisted as a provider call.
   */
  private buildLocalSkipForward(
    opts: ForwardProviderOptions,
    status: number,
    message: string,
    expiresAt: number,
  ): ForwardResult {
    const attempt = opts.startProviderAttempt?.({
      provider: opts.provider,
      model: opts.model,
      authType: opts.authType,
      tenantProviderId: opts.tenantProviderId,
      keyLabel: opts.providerKeyLabel,
      providerCallStarted: false,
    });
    if (attempt) attempt.completedAtMs = Date.now();
    const retryAfterSeconds = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
    return {
      response: new Response(JSON.stringify({ error: { message } }), {
        status,
        headers: {
          'content-type': 'application/json',
          'retry-after': String(retryAfterSeconds),
        },
      }),
      isGoogle: false,
      isAnthropic: false,
      isChatGpt: false,
      providerCallStarted: false,
      attempt,
    };
  }

  private credentialRef(opts: ForwardProviderOptions, secret: string): RejectedCredentialRef {
    return {
      tenantId: opts.tenantId,
      connectionId: opts.tenantProviderId,
      provider: opts.provider,
      authType: opts.authType,
      keyLabel: opts.providerKeyLabel,
      model: opts.model,
      secret,
    };
  }

  private async recordRateLimitCooldown(
    opts: ForwardProviderOptions,
    response: Response,
  ): Promise<void> {
    // Quota errors arrive as 429, but several providers use other client
    // statuses (400, 402, 403, 404, 412), so any client error is classified.
    // 402 Payment Required is a billing stop (empty balance, no credits): it
    // will not clear in seconds, so it cools down like an exhausted quota.
    if (response.status < 400 || response.status >= 500) return;
    const quota = parseQuotaSignal(
      { provider: opts.provider, authType: opts.authType },
      response.status,
      response.headers,
      await response
        .clone()
        .text()
        .catch(() => ''),
    );
    if (response.status !== 429 && !quota?.exhausted) return;
    this.recordRateLimitCooldownForKey(this.rateLimitCooldownKey(opts, quota), response, quota);
    if (quota?.exhausted) {
      this.logger.warn(
        `Quota exhausted: provider=${opts.provider} model=${opts.model} scope=${quota.scope ?? 'model'} reason=${quota.reason ?? 'unknown'} resetInMs=${quota.resetInMs ?? 'unknown'}`,
      );
      // The poller asks the provider when the account is usable again.
      this.quotaSnapshots?.noteQuotaError({
        connectionId: opts.tenantProviderId ?? undefined,
        tenantId: opts.tenantId,
        provider: opts.provider,
        authType: opts.authType,
        model: opts.model,
      });
    }
  }

  private recordRateLimitCooldownForKey(
    key: string | null,
    response: Response,
    quota: QuotaSignal | null = null,
  ): void {
    if (!key) return;
    if (response.status !== 429 && !quota?.exhausted) return;
    if (this.rateLimitCooldowns.size >= MAX_RATE_LIMIT_COOLDOWNS) {
      this.evictExpiredRateLimitCooldowns();
      if (this.rateLimitCooldowns.size >= MAX_RATE_LIMIT_COOLDOWNS) {
        this.evictOldestRateLimitCooldown();
      }
    }
    this.rateLimitCooldowns.set(key, Date.now() + this.cooldownTtlMs(response, quota));
  }

  /**
   * How long a failed route rests. A reset the provider stated (body or
   * headers, then Retry-After) is honored in full; an exhausted quota with
   * no reset rests an hour; a plain 429 keeps the short rate-limit rules.
   */
  private cooldownTtlMs(response: Response, quota: QuotaSignal | null): number {
    const retryAfter = response.headers.get('retry-after');
    if (quota?.resetInMs !== undefined) {
      return Math.min(quota.resetInMs, PROVIDER_RESET_MAX_MS);
    }
    if (quota?.exhausted) {
      return retryAfter
        ? this.parseRetryAfterMs(retryAfter, PROVIDER_RESET_MAX_MS)
        : QUOTA_COOLDOWN_DEFAULT_MS;
    }
    return this.parseRetryAfterMs(retryAfter, RATE_LIMIT_COOLDOWN_MAX_MS);
  }

  private evictExpiredRateLimitCooldowns(now = Date.now()): void {
    for (const [key, expiresAt] of this.rateLimitCooldowns) {
      if (expiresAt <= now) this.rateLimitCooldowns.delete(key);
    }
  }

  private evictOldestRateLimitCooldown(): void {
    let oldestKey: string | null = null;
    let oldestExpiresAt = Number.POSITIVE_INFINITY;
    for (const [key, expiresAt] of this.rateLimitCooldowns) {
      if (expiresAt >= oldestExpiresAt) continue;
      oldestKey = key;
      oldestExpiresAt = expiresAt;
    }
    if (oldestKey) this.rateLimitCooldowns.delete(oldestKey);
  }

  private parseRetryAfterMs(retryAfter: string | null, maxMs = RATE_LIMIT_COOLDOWN_MAX_MS): number {
    if (!retryAfter) return RATE_LIMIT_COOLDOWN_DEFAULT_MS;
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, maxMs);
    }
    // HTTP-date form (RFC 9110): honor the provider's stated instant the same
    // way as the numeric-seconds form — respect the actual delta, capped at
    // MAX, with no artificial floor. A past or nonsensical date carries no
    // usable duration, so fall back to the short default.
    const retryAt = Date.parse(retryAfter);
    if (Number.isNaN(retryAt)) return RATE_LIMIT_COOLDOWN_DEFAULT_MS;
    const deltaMs = retryAt - Date.now();
    if (deltaMs <= 0) return RATE_LIMIT_COOLDOWN_DEFAULT_MS;
    return Math.min(deltaMs, maxMs);
  }

  private rateLimitCooldownPrefix(opts: {
    tenantId?: string;
    agentId?: string;
    authType?: string;
    provider: string;
    providerKeyLabel?: string;
  }): string | null {
    if (!opts.agentId || !opts.authType) return null;
    return [
      opts.tenantId ?? '',
      opts.agentId,
      opts.provider.toLowerCase(),
      opts.authType,
      opts.providerKeyLabel ?? '',
    ].join('\u0000');
  }

  /**
   * The key a cooldown is stored under. A limit of one model keys on the
   * model; a balance or plan window keys on the connection (or on the family
   * of models it covers), so its other models skip without their own 429.
   */
  private rateLimitCooldownKey(
    opts: {
      tenantId?: string;
      agentId?: string;
      authType?: string;
      provider: string;
      providerKeyLabel?: string;
      model: string;
    },
    quota: QuotaSignal | null = null,
  ): string | null {
    const prefix = this.rateLimitCooldownPrefix(opts);
    if (!prefix) return null;
    const suffix =
      quota?.scope === 'connection'
        ? CONNECTION_SCOPE_KEY
        : quota?.scope === 'family'
          ? `${FAMILY_SCOPE_PREFIX}${quota.family ?? quotaFamilyOf(opts.model)}`
          : opts.model.toLowerCase();
    return `${prefix}\u0000${suffix}`;
  }

  /** Every key whose cooldown would stop this route. */
  private rateLimitCooldownKeys(opts: ForwardProviderOptions): string[] {
    const prefix = this.rateLimitCooldownPrefix(opts);
    if (!prefix) return [];
    return [
      `${prefix}\u0000${opts.model.toLowerCase()}`,
      `${prefix}\u0000${FAMILY_SCOPE_PREFIX}${quotaFamilyOf(opts.model)}`,
      `${prefix}\u0000${CONNECTION_SCOPE_KEY}`,
    ];
  }

  /**
   * Refresh an OAuth token the provider rejected with a 401 and resend once.
   * Returns the secret the final attempt used, so a still-rejected credential
   * is remembered under the token the next request will actually send.
   */
  private async retryOAuthSubscriptionAfterRejectedToken(
    opts: ForwardProviderOptions,
    forward: ForwardResult,
  ): Promise<{ forward: ForwardResult; apiKey: string }> {
    const unchanged = { forward, apiKey: opts.apiKey };
    if (
      opts.authType !== 'subscription' ||
      forward.response.status !== 401 ||
      !opts.rawApiKey ||
      !opts.agentId ||
      !opts.tenantId
    ) {
      return unchanged;
    }

    const refreshed = await runWithProviderUrls(forwardUrlConnection(opts), () =>
      refreshRejectedOAuthCredential(
        opts.provider,
        opts.rawApiKey!,
        opts.agentId!,
        opts.tenantId!,
        opts.providerKeyLabel,
        {
          openaiOauth: this.openaiOauth,
          minimaxOauth: this.minimaxOauth,
          anthropicOauth: this.anthropicOauth,
          geminiOauth: this.geminiOauth,
          kiroOauth: this.kiroOauth,
          xaiOauth: this.xaiOauth,
          opencodeOauth: this.opencodeOauth,
        },
      ),
    );
    if (!refreshed?.apiKey || refreshed.apiKey === opts.apiKey) {
      this.logger.warn(
        `OAuth token rejected upstream and could not be refreshed: provider=${opts.provider} ` +
          `keyLabel=${opts.providerKeyLabel ?? 'default'} agent=${opts.agentId}`,
      );
      return unchanged;
    }

    this.logger.log(
      `OAuth token rejected upstream; refreshed provider=${opts.provider} agent=${opts.agentId}`,
    );
    const rejectedBody = await forward.response
      .clone()
      .text()
      .catch(() => 'OAuth token rejected');
    await forward.attempt?.finishRecording?.(recordingResponseFromText(rejectedBody));
    await forward.attempt?.completeFailure?.({
      status: forward.response.status,
      errorBody: rejectedBody,
      superseded: true,
    });
    const retryOpts = {
      ...opts,
      apiKey: refreshed.apiKey,
      resourceUrl: refreshed.resourceUrl ?? opts.resourceUrl,
    };
    try {
      return { forward: await this.forwardToProvider(retryOpts), apiKey: refreshed.apiKey };
    } catch (error) {
      if (opts.signal?.aborted || !isTransportError(error)) throw error;
      return {
        forward: {
          response: buildTransportErrorResponse(error),
          attempt: attemptFromError(error),
          providerCallStarted: true,
          isGoogle: false,
          isAnthropic: false,
          isChatGpt: false,
        },
        apiKey: refreshed.apiKey,
      };
    }
  }

  private async forwardToProvider(opts: ForwardProviderOptions): Promise<ForwardResult> {
    const {
      provider,
      stream,
      signal,
      authType,
      resourceUrl,
      providerRegion,
      signatureLookup,
      thinkingLookup,
    } = opts;
    // Per-attempt merge: ask the model-params service for this iteration's
    // (provider, auth_type, model) config. Storage is model-scoped on the
    // new agent_model_params table, so a primary OpenAI route with a
    // DeepSeek fallback no longer needs the old per-provider filter —
    // OpenAI's lookup returns null, DeepSeek's returns its own row.
    let body = await this.applyParamMerge(
      opts.body,
      opts.paramMergeContext,
      opts.paramsRoute,
      provider,
      authType,
      opts.model,
    );
    // Agent-scope fallback for providers (OpenCode) that need a session id on
    // every request even when the caller sent no x-session-key. NUL-joined so
    // distinct (tenant, agent) pairs can never collide before hashing.
    const agentScopeKey =
      opts.tenantId && opts.agentId ? `${opts.tenantId}\u0000${opts.agentId}` : undefined;
    // An organization-scoped Anthropic key names its workspace on every call.
    const workspaceHeaders = anthropicWorkspaceHeaders(provider, authType, providerRegion);
    const sessionHeaders = buildProviderExtraHeaders(
      provider,
      opts.providerCacheKey,
      agentScopeKey,
    );
    const extraHeaders = workspaceHeaders
      ? { ...sessionHeaders, ...workspaceHeaders }
      : sessionHeaders;

    // Copilot: exchange the stored GitHub OAuth token for a short-lived API token
    let effectiveKey = opts.apiKey;
    const urls = forwardUrlConnection(opts);
    if (provider.toLowerCase() === 'copilot') {
      try {
        effectiveKey = await this.copilotToken.getCopilotToken(
          opts.apiKey,
          resolveProviderUrl(urls, 'token_exchange') ?? undefined,
        );
      } catch (err) {
        if (isReconnectRequiredError(err)) {
          return this.buildReconnectRequiredForward(opts, err);
        }
        if (opts.signal?.aborted) throw err;
        const msg = err instanceof Error ? err.message : String(err);
        const statusMatch = /\b([45]\d{2})\b/.exec(msg);
        const status = statusMatch ? Number(statusMatch[1]) : 502;
        this.logger.warn(
          `Copilot token exchange failed (falling back): model=${opts.model} status=${status} message=${msg}`,
        );
        return {
          response: new Response(
            JSON.stringify({
              error: {
                message: msg,
                type: 'copilot_token_exchange_error',
              },
            }),
            { status, headers: { 'content-type': 'application/json' } },
          ),
          isGoogle: false,
          isAnthropic: false,
          isChatGpt: false,
          providerCallStarted: false,
        };
      }
    }

    // Custom providers store their endpoint on a DB row; fetch it so the shared
    // resolver can build the override. (Kept in the caller to keep the resolver
    // synchronous + DB-free.)
    // Fail closed: TypeORM strips an `undefined` where-value, so without the
    // explicit tenantId guard a missing tenantId would silently degrade to an
    // unscoped lookup by id alone. A real custom-provider forward always carries
    // the caller's tenantId; if it's absent we skip the lookup rather than read a
    // row that could belong to another tenant.
    const customProvider =
      CustomProviderService.isCustom(provider) && opts.tenantId
        ? await this.customProviderRepo.findOne({
            where: { id: CustomProviderService.extractId(provider), tenant_id: opts.tenantId },
          })
        : null;
    const { customEndpoint, forwardModel } = resolveForwardEndpoint({
      provider,
      authType,
      model: opts.model,
      providerRegion,
      resourceUrl,
      customProvider,
      logger: this.logger,
      apiMode: opts.apiMode,
    });

    const reasoningEndpointKey =
      customEndpoint && customEndpoint.format !== 'openai'
        ? null
        : customEndpoint
          ? 'custom'
          : resolveEndpointKey(provider);
    // Per-route param fit (param-fit.ts): the provider client fits the final
    // wire body to this route's param catalog.
    const fitSpecs = authType
      ? await this.providerParamSpecs.getSpecs(provider, authType as AuthType, opts.model)
      : [];
    // A local server tells whether the model reasons, so its name is not asked.
    const localReasons =
      !!customProvider?.local_type && fitSpecs.some((s) => s.path === 'reasoning_effort');
    let resolvedChatBody: Promise<Record<string, unknown>> | undefined;
    const resolveChatBody = opts.resolveChatBody
      ? () => {
          resolvedChatBody ??= (async () => {
            let resolved = await opts.resolveChatBody!();
            resolved = await this.applyParamMerge(
              resolved,
              opts.paramMergeContext,
              opts.paramsRoute,
              provider,
              authType,
              opts.model,
            );
            resolved = await this.reasoningCache.prepareRequest(
              resolved,
              opts.reasoningCacheKey ?? opts.sessionKey,
              reasoningEndpointKey,
              forwardModel,
              localReasons,
            );
            return resolved;
          })();
          return resolvedChatBody;
        }
      : undefined;
    body = await this.reasoningCache.prepareRequest(
      body,
      opts.reasoningCacheKey ?? opts.sessionKey,
      reasoningEndpointKey,
      forwardModel,
      localReasons,
    );

    // For Gemini OAuth, the OAuth blob's `u` field is the
    // CodeAssist project id (not a URL). It must be forwarded so the
    // CodeAssist envelope wrap can include it.
    const providerResource =
      authType === 'subscription' && provider.toLowerCase() === 'gemini' ? resourceUrl : undefined;

    const attempt = opts.startProviderAttempt?.({
      provider,
      model: opts.model,
      authType,
      tenantProviderId: opts.tenantProviderId,
      keyLabel: opts.providerKeyLabel,
    });
    try {
      const forward = await this.providerClient.forward({
        provider,
        apiKey: effectiveKey,
        model: forwardModel,
        body,
        resolveChatBody,
        stream,
        signal,
        extraHeaders,
        customEndpoint,
        urls,
        authType,
        apiMode: opts.apiMode,
        sessionKey: opts.sessionKey,
        providerCacheKey: opts.providerCacheKey,
        signatureLookup,
        thinkingLookup,
        ...(thinkingLookup
          ? {
              thinkingRouteContext: {
                provider,
                authType,
                model: opts.model,
              },
            }
          : {}),
        clientAnthropicBeta: opts.clientAnthropicBeta,
        opencodeCaller: opts.opencodeCaller,
        providerResource,
        paramFit: { specs: fitSpecs, effortFit: opts.paramMergeContext?.effortFit },
        modelMaxOutputTokens: this.modelMaxOutputTokens(provider, opts.model),
        oauthToken:
          authType === 'subscription' &&
          !!opts.rawApiKey &&
          isRefreshableOAuthCredential(opts.rawApiKey),
        attempt,
      });
      if (attempt) attempt.completedAtMs = Date.now();
      return { ...forward, attempt, providerCallStarted: true };
    } catch (error) {
      if (attempt) attempt.completedAtMs = Date.now();
      if (attempt && error instanceof Error) {
        (error as AttemptTaggedError)[PROVIDER_ATTEMPT_REF] = attempt;
      }
      throw error;
    }
  }
}

export { normalizeProviderModel };
