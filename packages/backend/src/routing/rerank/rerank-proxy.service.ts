import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { Repository } from 'typeorm';
import {
  CANCELLED_STATUS,
  FAILED_STATUS,
  PENDING_STATUS,
  SUCCESS_STATUS,
  type ModelRoute,
} from 'thinker-shared';
import { AgentMessage } from '../../entities/agent-message.entity';
import { CustomProvider } from '../../entities/custom-provider.entity';
import { ThinkerRequest } from '../../entities/request.entity';
import { ProviderKeyService } from '../routing-core/provider-key.service';
import { VirtualModelService } from '../virtual-models/virtual-model.service';
import { toSqlTimestamp } from '../../common/utils/postgres-sql';
import {
  childScope,
  isProviderProxyFailedError,
  outboundFetch,
  runWithOutboundScope,
  summarizeEgress,
} from '../../common/outbound/outbound-proxy';
import { PROVIDER_PROXY_FAILED_MESSAGE } from '../proxy/proxy-error-sanitizer';
import { PROVIDER_PROXY_FAILED_CODE } from '../proxy/proxy-transport';
import { allowsPrivateDestination } from '../../common/utils/private-url-policy';
import { formatThinkerError } from '../../common/errors/error-codes';
import { ModelPricingCacheService } from '../../model-prices/model-pricing-cache.service';
import { rerankPriceSeed } from '../../model-prices/rerank-price-seeds';
import { LimitCheckService } from '../../notifications/services/limit-check.service';
import { CustomProviderService } from '../custom-provider/custom-provider.service';
import { normalizeProviderBaseUrl } from '../provider-base-url';
import {
  fetchProviderUrl,
  resolveProviderUrl,
  type ResolvedProviderUrl,
} from '../provider-urls/provider-urls';
import {
  buildCustomEndpoint,
  PROVIDER_ENDPOINTS,
  resolveEndpointKey,
} from '../proxy/provider-endpoints';
import { azureFoundryRoot, azureRerankUrl } from '../proxy/azure-endpoint';
import { ProxyService } from '../proxy/proxy.service';
import type { CallerAttribution } from '../proxy/caller-classifier';
import { computeRerankCost } from './rerank-cost';
import {
  builtInRerankDialect,
  normalizeRerankResponse,
  parseRerankRequest,
  rerankClientBody,
  rerankUpstreamBody,
  rerankUrl,
  type NormalizedRerank,
  type RerankDialect,
  type RerankRequest,
} from './rerank-wire';

export const RERANK_TIMEOUT_MS = 120_000;
const LOCAL_PROVIDERS = new Set(['llamacpp', 'lmstudio', 'ollama']);

export interface RerankExecutionInput {
  tenantId: string;
  agentId: string;
  agentName: string;
  userId: string | null;
  body: unknown;
  callerAttribution?: CallerAttribution | null;
  signal?: AbortSignal;
}

export interface RerankExecutionOutput {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}

interface AttemptFailure {
  status: number;
  message: string;
  /** Upstream JSON error body, relayed as-is when this is the last attempt. */
  upstreamBody?: unknown;
  code?: string;
  /** Validation errors from the provider: the next route would fail the same way. */
  stop?: boolean;
  /** Raised by Thinker (no key, no rerank route), not by the provider. */
  thinker?: boolean;
}

interface UpstreamTarget {
  dialect: RerankDialect;
  url: string;
  resolved: ResolvedProviderUrl;
  headers: Record<string, string>;
  upstreamModel: string;
  isLocal: boolean;
}

function errorBody(message: string, status: number, code: string | null = null) {
  return {
    error: {
      message,
      type:
        code === PROVIDER_PROXY_FAILED_CODE
          ? PROVIDER_PROXY_FAILED_CODE
          : status >= 500
            ? 'server_error'
            : 'invalid_request_error',
      code,
    },
  };
}

function errorClass(status: number): string {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 500) return 'server_error';
  return 'invalid_request';
}

function isAbortError(err: unknown): boolean {
  const e = err as { name?: string } | null;
  return e?.name === 'AbortError' || e?.name === 'TimeoutError';
}

function formatCostHeader(cost: number): string {
  return cost.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * `POST /v1/rerank` (issue #768): resolves the named model like the chat
 * routes (virtual model, then the explicit model; never `auto`), forwards to
 * the provider's rerank endpoint and records one request with one attempt per
 * route tried (`api_mode = 'rerank'`, `service_type = 'rerank'`), with tokens
 * and cost when the provider reports usage.
 */
@Injectable()
export class RerankProxyService {
  private readonly logger = new Logger(RerankProxyService.name);

  constructor(
    @InjectRepository(ThinkerRequest)
    private readonly requestRepo: Repository<ThinkerRequest>,
    @InjectRepository(AgentMessage)
    private readonly messageRepo: Repository<AgentMessage>,
    @InjectRepository(CustomProvider)
    private readonly customProviderRepo: Repository<CustomProvider>,
    private readonly virtualModelService: VirtualModelService,
    private readonly providerKeyService: ProviderKeyService,
    private readonly proxyService: ProxyService,
    private readonly pricingCache: ModelPricingCacheService,
    @Optional()
    private readonly limitCheck?: LimitCheckService,
  ) {}

  async execute(input: RerankExecutionInput): Promise<RerankExecutionOutput> {
    const parsed = parseRerankRequest(input.body);
    if (!parsed.ok) {
      return { status: 400, body: errorBody(parsed.message, 400), headers: {} };
    }
    const request = parsed.request;
    const requestId = randomUUID();
    const startedAtMs = Date.now();
    await this.requestRepo.save(
      this.requestRepo.create({
        id: requestId,
        tenant_id: input.tenantId,
        agent_id: input.agentId,
        user_id: input.userId,
        agent_name: input.agentName,
        timestamp: toSqlTimestamp(new Date(startedAtMs)),
        duration_ms: null,
        status: PENDING_STATUS,
        requested_model: request.model,
        api_mode: 'rerank',
        caller_attribution: input.callerAttribution ?? null,
      }),
    );
    const headers: Record<string, string> = { 'X-Thinker-Request-Id': requestId };

    const fail = async (failure: AttemptFailure, thinkerOrigin: boolean) => {
      await this.requestRepo.update(
        { id: requestId },
        {
          status: FAILED_STATUS,
          duration_ms: Math.max(0, Date.now() - startedAtMs),
          error_message: failure.message.slice(0, 500),
          error_http_status: failure.status,
          error_code: failure.code && /^M\d{3}$/.test(failure.code) ? failure.code : null,
          error_origin: thinkerOrigin ? 'request' : 'provider',
          error_class: errorClass(failure.status),
        },
      );
      return {
        status: failure.status,
        body: failure.upstreamBody ?? errorBody(failure.message, failure.status, failure.code),
        headers,
      };
    };

    try {
      if (this.limitCheck) {
        const exceeded = await this.limitCheck.checkLimits(input.tenantId, input.agentName);
        if (exceeded) {
          return await fail(
            {
              status: 429,
              code: 'M200',
              message: formatThinkerError('M200', {
                metric: exceeded.metricType,
                used: exceeded.actual,
                threshold: exceeded.threshold,
                period: exceeded.period,
                dashboardUrl: '/limits',
              }),
            },
            true,
          );
        }
      }

      let routes: ModelRoute[] = [];
      let virtualModel: { id: string; name: string } | null = null;
      try {
        ({ routes, virtualModel } = await this.resolveRoutes(input, request.model));
      } catch (err) {
        this.logger.warn(`Rerank model resolution failed: ${(err as Error).message}`);
      }
      if (routes.length === 0) {
        return await fail(
          virtualModel
            ? {
                status: 404,
                code: 'M301',
                message: formatThinkerError('M301', {
                  name: virtualModel.name,
                  detail: '',
                  dashboardUrl: '/routing',
                }),
              }
            : {
                status: 404,
                code: 'M302',
                message: formatThinkerError('M302', {
                  model: request.model,
                  dashboardUrl: '/providers',
                }),
              },
          true,
        );
      }

      let lastFailure: AttemptFailure | null = null;
      const failedAttemptIds: string[] = [];
      for (const [i, route] of routes.entries()) {
        if (input.signal?.aborted) break;
        const attemptId = randomUUID();
        const outcome = await this.attempt({
          attemptId,
          attemptNumber: i + 1,
          requestId,
          input,
          request,
          route,
          virtualModel,
          fallbackFromModel: i > 0 ? routes[i - 1].model : null,
          fallbackIndex: i > 0 ? i - 1 : null,
        });
        if (outcome.ok) {
          for (const id of failedAttemptIds) {
            await this.messageRepo.update({ id }, { superseded: true });
          }
          await this.requestRepo.update(
            { id: requestId },
            { status: SUCCESS_STATUS, duration_ms: Math.max(0, Date.now() - startedAtMs) },
          );
          if (outcome.costUsd !== null)
            headers['X-Thinker-Cost-USD'] = formatCostHeader(outcome.costUsd);
          headers['X-Thinker-Provider'] = route.provider;
          return {
            status: 200,
            body: rerankClientBody(request, outcome.normalized, `rerank-${requestId}`),
            headers,
          };
        }
        failedAttemptIds.push(attemptId);
        lastFailure = outcome.failure;
        if (outcome.failure.stop) break;
      }

      if (input.signal?.aborted) {
        await this.requestRepo.update(
          { id: requestId, status: PENDING_STATUS },
          { status: CANCELLED_STATUS, duration_ms: Math.max(0, Date.now() - startedAtMs) },
        );
        return { status: 499, body: errorBody('Client disconnected.', 499), headers };
      }
      return await fail(
        lastFailure ?? { status: 502, message: 'Every rerank route failed.' },
        lastFailure?.thinker ?? true,
      );
    } catch (err) {
      this.logger.error(`Rerank request ${requestId} failed: ${(err as Error).message}`);
      return await fail({ status: 500, message: 'Internal error while reranking.' }, true);
    }
  }

  /**
   * The routes a rerank `model` names: an enabled virtual model of this agent
   * with that name (case-insensitive) contributes its own routes that have
   * credentials, in order (never the Default tier's chat routes); otherwise
   * the explicit model as the chat routes resolve it. Availability is by
   * credential, not by discovery: catalogs list chat models, not rerankers.
   */
  private async resolveRoutes(
    input: RerankExecutionInput,
    model: string,
  ): Promise<{ routes: ModelRoute[]; virtualModel: { id: string; name: string } | null }> {
    const wanted = model.toLowerCase();
    const virtuals = (await this.virtualModelService.list(input.agentId)).filter(
      (v) => v.enabled && v.tenant_id === input.tenantId,
    );
    const vm = virtuals.find((v) => v.name.toLowerCase() === wanted);
    if (vm) {
      const chain = [
        ...(vm.override_route ? [vm.override_route] : []),
        ...(vm.fallback_routes ?? []),
      ].filter((r) => r.disabled !== true);
      const available = await Promise.all(
        chain.map((r) =>
          this.providerKeyService.hasRouteCredentials(input.tenantId, r, input.agentId),
        ),
      );
      return {
        routes: chain.filter((_, i) => available[i]),
        virtualModel: { id: vm.id, name: vm.name },
      };
    }
    const route = await this.proxyService.resolveExplicitModelRoute(
      input.agentId,
      input.tenantId,
      model,
    );
    return { routes: route ? [route] : [], virtualModel: null };
  }

  private async attempt(params: {
    attemptId: string;
    attemptNumber: number;
    requestId: string;
    input: RerankExecutionInput;
    request: RerankRequest;
    route: ModelRoute;
    virtualModel: { id: string; name: string } | null;
    fallbackFromModel: string | null;
    fallbackIndex: number | null;
  }): Promise<
    | { ok: true; normalized: NormalizedRerank; costUsd: number | null }
    | { ok: false; failure: AttemptFailure }
  > {
    const { attemptId, input, request, route } = params;
    const startedMs = Date.now();
    const credentials = await this.proxyService.resolveRouteCredentialsFor(
      input.agentId,
      input.tenantId,
      route,
    );
    await this.messageRepo.save(
      this.messageRepo.create({
        id: attemptId,
        request_id: params.requestId,
        attempt_number: params.attemptNumber,
        tenant_id: input.tenantId,
        agent_id: input.agentId,
        agent_name: input.agentName,
        user_id: input.userId,
        timestamp: toSqlTimestamp(new Date(startedMs)),
        duration_ms: null,
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        cost_usd: null,
        status: PENDING_STATUS,
        model: route.model,
        provider: route.provider,
        auth_type: route.authType,
        tenant_provider_id: credentials.ok ? credentials.tenantProviderId : null,
        provider_key_label: credentials.ok ? credentials.keyLabel : (route.keyLabel ?? null),
        virtual_model_id: params.virtualModel?.id ?? null,
        virtual_model_name: params.virtualModel?.name ?? null,
        fallback_from_model: params.fallbackFromModel,
        fallback_index: params.fallbackIndex,
        service_type: 'rerank',
        caller_attribution: input.callerAttribution ?? null,
        request_params: {
          documents: request.documents.length,
          ...(request.topN !== undefined ? { top_n: request.topN } : {}),
          ...(request.returnDocuments !== undefined
            ? { return_documents: request.returnDocuments }
            : {}),
        },
      }),
    );

    const egressScope =
      credentials.ok && credentials.egressScope
        ? childScope(credentials.egressScope, {
            requestId: params.requestId,
            agentMessageId: attemptId,
          })
        : null;
    const egressColumns = () =>
      egressScope && egressScope.hops.length > 0
        ? { egress: summarizeEgress(egressScope.hops), egress_hops: egressScope.hops }
        : {};

    const failAttempt = async (failure: AttemptFailure, thinkerOrigin: boolean) => {
      await this.messageRepo.update(
        { id: attemptId },
        {
          status: FAILED_STATUS,
          duration_ms: Math.max(0, Date.now() - startedMs),
          ...egressColumns(),
          error_message: failure.message.slice(0, 500),
          error_http_status: failure.status,
          error_code: failure.code && /^M\d{3}$/.test(failure.code) ? failure.code : null,
          error_origin: thinkerOrigin ? 'request' : 'provider',
          error_class: errorClass(failure.status),
        },
      );
      return { ok: false as const, failure: { ...failure, thinker: thinkerOrigin } };
    };

    if (!credentials.ok) {
      const code = credentials.reason === 'no_provider_key' ? 'M100' : 'M102';
      return failAttempt(
        {
          status: 401,
          code,
          message: formatThinkerError(code, {
            provider: route.provider,
            dashboardUrl: '/providers',
          }),
        },
        true,
      );
    }

    const target = await this.upstreamTarget(input.tenantId, route, credentials);
    if (!target) {
      return failAttempt(
        {
          status: 400,
          message: `Provider ${route.provider} has no rerank route in Thinker.`,
        },
        true,
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RERANK_TIMEOUT_MS);
    timer.unref?.();
    const forwardAbort = () => controller.abort();
    input.signal?.addEventListener('abort', forwardAbort, { once: true });
    let status: number;
    let text: string;
    try {
      const init: RequestInit = {
        method: 'POST',
        headers: target.headers,
        body: JSON.stringify(rerankUpstreamBody(target.dialect, request, target.upstreamModel)),
        signal: controller.signal,
      };
      const send = () =>
        target.resolved.overridden
          ? fetchProviderUrl(target.resolved, init, target.url)
          : outboundFetch(target.url, init);
      const response = egressScope ? await runWithOutboundScope(egressScope, send) : await send();
      status = response.status;
      text = await response.text();
    } catch (err) {
      if (input.signal?.aborted) {
        await this.messageRepo.update(
          { id: attemptId, status: PENDING_STATUS },
          {
            status: CANCELLED_STATUS,
            duration_ms: Math.max(0, Date.now() - startedMs),
            ...egressColumns(),
          },
        );
        return { ok: false, failure: { status: 499, message: 'Client disconnected.', stop: true } };
      }
      if (isProviderProxyFailedError(err)) {
        this.logger.warn(`Rerank to ${route.provider} proxy failed: ${err.message}`);
        return failAttempt(
          {
            status: 502,
            code: PROVIDER_PROXY_FAILED_CODE,
            message: PROVIDER_PROXY_FAILED_MESSAGE,
          },
          false,
        );
      }
      this.logger.warn(`Rerank to ${route.provider} failed: ${(err as Error).message}`);
      return failAttempt(
        {
          status: isAbortError(err) ? 504 : 502,
          message: isAbortError(err)
            ? `Provider ${route.provider} did not answer in time.`
            : `Provider ${route.provider} did not answer.`,
        },
        false,
      );
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', forwardAbort);
    }

    let json: unknown = undefined;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (status < 200 || status >= 300) {
      const upstreamMessage =
        (json as { error?: { message?: unknown } } | undefined)?.error?.message ??
        (json as { message?: unknown } | undefined)?.message ??
        (json as { detail?: unknown } | undefined)?.detail;
      return failAttempt(
        {
          status,
          message:
            typeof upstreamMessage === 'string'
              ? upstreamMessage
              : `Provider ${route.provider} answered HTTP ${status}.`,
          upstreamBody: json && typeof json === 'object' ? json : undefined,
          // A malformed request fails on every route; auth, rate limits and
          // server errors may not.
          stop: status >= 400 && status < 500 && ![401, 403, 404, 408, 429].includes(status),
        },
        false,
      );
    }

    const normalized = normalizeRerankResponse(json);
    if (!normalized) {
      return failAttempt(
        { status: 502, message: `Provider ${route.provider} sent an unreadable rerank response.` },
        false,
      );
    }

    const pricing = target.isLocal
      ? undefined
      : this.pricingCache.getByModel(route.model, route.provider);
    const costUsd = computeRerankCost({
      reportedCostUsd: normalized.reportedCostUsd,
      usage: normalized.usage,
      isLocal: target.isLocal,
      seed: rerankPriceSeed(route.provider, target.upstreamModel),
      catalogInputPricePerToken: pricing?.input_price_per_token ?? null,
    });

    await this.messageRepo.update(
      { id: attemptId },
      {
        status: SUCCESS_STATUS,
        duration_ms: Math.max(0, Date.now() - startedMs),
        input_tokens: normalized.usage.total_tokens ?? normalized.usage.prompt_tokens ?? 0,
        cost_usd: costUsd,
        served_model: normalized.servedModel?.slice(0, 200) ?? null,
        served_provider: normalized.servedProvider?.slice(0, 120) ?? null,
        upstream_generation_id: normalized.id?.slice(0, 128) ?? null,
        ...egressColumns(),
        ...(normalized.usage.search_units !== undefined
          ? { description: `${normalized.usage.search_units} search unit(s)` }
          : {}),
      },
    );
    return { ok: true, normalized, costUsd };
  }

  /** Where and how a route's rerank call goes, or null when it has no rerank route. */
  private async upstreamTarget(
    tenantId: string,
    route: ModelRoute,
    credentials: Extract<
      Awaited<ReturnType<ProxyService['resolveRouteCredentialsFor']>>,
      { ok: true }
    >,
  ): Promise<UpstreamTarget | null> {
    if (CustomProviderService.isCustom(route.provider)) {
      const cp = await this.customProviderRepo.findOne({
        where: { id: CustomProviderService.extractId(route.provider), tenant_id: tenantId },
      });
      if (!cp || (cp.api_kind !== 'openai' && cp.api_kind !== 'azure')) return null;
      const endpoint = buildCustomEndpoint(
        cp.base_url,
        cp.api_kind,
        cp.local_type ? { localType: cp.local_type } : undefined,
        cp.auth_header,
      );
      const azure = cp.api_kind === 'azure';
      const base = azure ? azureFoundryRoot(cp.base_url) : normalizeProviderBaseUrl(cp.base_url);
      return {
        dialect: 'cohere',
        url: azure ? azureRerankUrl(cp.base_url) : rerankUrl('cohere', base),
        resolved: {
          url: base,
          overridden: true,
          allowPrivate: allowsPrivateDestination(cp.allow_private_destination),
        },
        headers: endpoint.buildHeaders(credentials.apiKey),
        upstreamModel: CustomProviderService.rawModelName(route.model),
        isLocal: cp.local_type != null,
      };
    }

    const dialect = builtInRerankDialect(route.provider, route.authType);
    const key = resolveEndpointKey(route.provider);
    const endpoint = key ? PROVIDER_ENDPOINTS[key] : undefined;
    if (!dialect || !endpoint) return null;
    const resolved = resolveProviderUrl(
      {
        provider: route.provider,
        authType: route.authType,
        region: credentials.providerRegion ?? null,
        urlOverrides: credentials.providerUrlOverrides ?? null,
        urlOverridesPrivate: credentials.providerUrlOverridesPrivate ?? null,
        baseUrl: credentials.providerBaseUrl ?? null,
        allowPrivate: credentials.providerBaseUrlAllowsPrivate,
      },
      'inference',
    ) ?? { url: endpoint.baseUrl, overridden: false, allowPrivate: true };
    return {
      dialect,
      url: rerankUrl(dialect, resolved.url),
      resolved,
      headers: endpoint.buildHeaders(credentials.apiKey, route.authType),
      upstreamModel: route.model,
      isLocal: route.authType === 'local' || LOCAL_PROVIDERS.has(route.provider.toLowerCase()),
    };
  }
}
