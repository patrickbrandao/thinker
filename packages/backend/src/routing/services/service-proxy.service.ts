import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import type { Response as ExpressResponse } from 'express';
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
  type EgressItem,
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
import { LimitCheckService } from '../../notifications/services/limit-check.service';
import { CustomProviderService } from '../custom-provider/custom-provider.service';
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
import { resolveSubscriptionEndpointKey } from '../proxy/provider-hooks';
import type { ServiceOutput } from '../../model-discovery/service-models';
import { ProxyService } from '../proxy/proxy.service';
import { authorizeCloudRequest } from '../cloud-credentials/authorize-request';
import { CloudCredentialError } from '../cloud-credentials/cloud-credentials';
import { resolvePassthroughTarget } from '../proxy/passthrough';
import type { CallerAttribution } from '../proxy/caller-classifier';
import type {
  ServiceContext,
  ServiceDefinition,
  ServiceOutcome,
  ServiceRequest,
  ServiceTarget,
  ServiceUpstream,
  ServiceUsage,
} from './service-types';
import { servicePriceSeed } from './service-price-seeds';
import { openAiApiRoot, tokenCost, versionlessBase } from './service-wire';

export const SERVICE_TIMEOUT_MS = 300_000;
/** Refusals about the connection, not the request (432 and 433: Tavily plan and spend limits). */
const RETRIED_4XX = [401, 403, 404, 408, 429, 432, 433];
const LOCAL_PROVIDERS = new Set(['llamacpp', 'lmstudio', 'ollama']);

export interface ServiceExecutionInput<R extends ServiceRequest> {
  tenantId: string;
  agentId: string;
  agentName: string;
  userId: string | null;
  def: ServiceDefinition<R>;
  request: R;
  callerAttribution?: CallerAttribution | null;
  signal?: AbortSignal;
}

interface AttemptFailure {
  status: number;
  message: string;
  /** Upstream JSON error body, relayed as-is when this is the last attempt. */
  upstreamBody?: unknown;
  code?: string;
  /** Validation errors from the provider: the next route would fail the same way. */
  stop?: boolean;
  /** Raised by Thinker (no key, no such route), not by the provider. */
  thinker?: boolean;
}

interface ResolvedTarget {
  target: ServiceTarget;
  resolved: ResolvedProviderUrl;
  authHeaders: Record<string, string>;
}

type RouteCredentials = Extract<
  Awaited<ReturnType<ProxyService['resolveRouteCredentialsFor']>>,
  { ok: true }
>;

/** One reachable route of a model, ready to be called. */
export interface ServiceHop {
  route: ModelRoute;
  credentials: RouteCredentials;
  target: ServiceTarget;
  authHeaders: Record<string, string>;
  /** Outbound profile of the connection; null or empty leaves directly. */
  egress: readonly EgressItem[] | null;
  /** Whether the upstream URL was user-overridden and whether private IPs are allowed. */
  urlSecurity?: { overridden: boolean; allowPrivate: boolean };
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

function mergeUsage(into: ServiceUsage, from: ServiceUsage | undefined): void {
  if (!from) return;
  if (from.inputTokens !== undefined) into.inputTokens = from.inputTokens;
  if (from.outputTokens !== undefined) into.outputTokens = from.outputTokens;
}

/**
 * Routed non-chat services (text completions, moderation, OCR, audio, ...):
 * resolves the named model like `/v1/rerank` does (an enabled virtual model
 * of the agent, then the explicit model; never `auto`), tries each route in
 * order until one answers, relays the answer (JSON, SSE or binary) and
 * records one request with one attempt per route tried, with tokens and cost
 * when the provider reports usage. A route is only abandoned before the
 * first byte reaches the caller.
 */
@Injectable()
export class ServiceProxyService {
  private readonly logger = new Logger(ServiceProxyService.name);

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

  async execute<R extends ServiceRequest>(
    input: ServiceExecutionInput<R>,
    res: ExpressResponse,
  ): Promise<void> {
    const { def, request } = input;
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
        requested_model: request.model || 'auto',
        api_mode: def.kind,
        caller_attribution: input.callerAttribution ?? null,
      }),
    );
    res.setHeader('X-Thinker-Request-Id', requestId);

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
      if (res.headersSent || res.writableEnded) return;
      res
        .status(failure.status)
        .json(failure.upstreamBody ?? errorBody(failure.message, failure.status, failure.code));
    };

    try {
      if (this.limitCheck) {
        const exceeded = await this.limitCheck.checkLimits(input.tenantId, input.agentName);
        if (exceeded) {
          await fail(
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
          return;
        }
      }

      let routes: ModelRoute[] = [];
      let virtualModel: { id: string; name: string } | null = null;
      try {
        ({ routes, virtualModel } = await this.resolveRoutes(
          input,
          request.model,
          def.defaultOutput,
        ));
      } catch (err) {
        this.logger.warn(`${def.label} model resolution failed: ${(err as Error).message}`);
      }
      if (routes.length === 0) {
        await fail(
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
                message: request.model
                  ? formatThinkerError('M302', {
                      model: request.model,
                      dashboardUrl: '/providers',
                    })
                  : `No provider connected to this agent serves ${def.label}. ` +
                    'Connect one under /providers.',
              },
          true,
        );
        return;
      }

      let lastFailure: AttemptFailure | null = null;
      const failedAttemptIds: string[] = [];
      for (const [i, route] of routes.entries()) {
        if (input.signal?.aborted) break;
        const attemptId = randomUUID();
        const outcome = await this.attempt(
          {
            attemptId,
            attemptNumber: i + 1,
            requestId,
            input,
            route,
            virtualModel,
            fallbackFromModel: i > 0 ? routes[i - 1].model : null,
            fallbackIndex: i > 0 ? i - 1 : null,
          },
          res,
        );
        if (outcome.ok) {
          for (const id of failedAttemptIds) {
            await this.messageRepo.update({ id }, { superseded: true });
          }
          await this.requestRepo.update(
            { id: requestId },
            {
              status: outcome.cancelled ? CANCELLED_STATUS : SUCCESS_STATUS,
              duration_ms: Math.max(0, Date.now() - startedAtMs),
            },
          );
          return;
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
        if (!res.headersSent && !res.writableEnded) {
          res.status(499).json(errorBody('Client disconnected.', 499));
        }
        return;
      }
      await fail(
        lastFailure ?? { status: 502, message: `Every ${def.label} route failed.` },
        lastFailure?.thinker ?? true,
      );
    } catch (err) {
      this.logger.error(`${def.label} request ${requestId} failed: ${(err as Error).message}`);
      await fail({ status: 500, message: `Internal error while serving ${def.label}.` }, true);
    }
  }

  /** The connections that serve `model`, in order, for transports of their own (realtime). */
  async hops(
    agent: { tenantId: string; agentId: string },
    model: string,
  ): Promise<{ hops: ServiceHop[]; virtualModel: { id: string; name: string } | null }> {
    const { routes, virtualModel } = await this.resolveRoutes(agent, model);
    const hops: ServiceHop[] = [];
    for (const route of routes) {
      const credentials = await this.proxyService.resolveRouteCredentialsFor(
        agent.agentId,
        agent.tenantId,
        route,
      );
      if (!credentials.ok) continue;
      const resolved = await this.resolveTarget(agent.tenantId, route, credentials);
      if (!resolved) continue;
      hops.push({
        route,
        credentials,
        target: resolved.target,
        authHeaders: resolved.authHeaders,
        egress: credentials.egressScope?.chain ?? null,
        urlSecurity: {
          overridden: resolved.resolved.overridden,
          allowPrivate: resolved.resolved.allowPrivate,
        },
      });
    }
    return { hops, virtualModel };
  }

  /**
   * The routes a `model` names: an enabled virtual model of this agent with
   * that name (case-insensitive) contributes its own routes that have
   * credentials, in order; otherwise the explicit model as the chat routes
   * resolve it. Availability is by credential, not by discovery.
   */
  private async resolveRoutes(
    input: { tenantId: string; agentId: string },
    model: string,
    defaultOutput?: ServiceOutput,
  ): Promise<{ routes: ModelRoute[]; virtualModel: { id: string; name: string } | null }> {
    if (defaultOutput && (!model || model.toLowerCase() === 'auto')) {
      const routes = await this.proxyService.serviceRoutes(
        input.agentId,
        input.tenantId,
        defaultOutput,
      );
      return { routes, virtualModel: null };
    }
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
    if (route) return { routes: [route], virtualModel: null };
    // A bare id of a model not listed yet (`text-embedding-3-small`,
    // `whisper-1`): the provider its name implies, when the agent reaches it.
    const implied = resolvePassthroughTarget(model);
    if (implied) {
      const credentials = await this.proxyService.resolvePassthroughCredentials(
        input.agentId,
        input.tenantId,
        implied.provider,
      );
      if (credentials) {
        return {
          routes: [
            { provider: implied.provider, authType: credentials.authType, model: implied.model },
          ],
          virtualModel: null,
        };
      }
    }
    return { routes: [], virtualModel: null };
  }

  private async attempt<R extends ServiceRequest>(
    params: {
      attemptId: string;
      attemptNumber: number;
      requestId: string;
      input: ServiceExecutionInput<R>;
      route: ModelRoute;
      virtualModel: { id: string; name: string } | null;
      fallbackFromModel: string | null;
      fallbackIndex: number | null;
    },
    res: ExpressResponse,
  ): Promise<{ ok: true; cancelled?: boolean } | { ok: false; failure: AttemptFailure }> {
    const { attemptId, input, route } = params;
    const { def, request } = input;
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
        service_type: def.kind,
        caller_attribution: input.callerAttribution ?? null,
        request_params: request.params,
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

    let settled = false;
    const failAttempt = async (failure: AttemptFailure, thinkerOrigin: boolean) => {
      settled = true;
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

    const resolved = await this.resolveTarget(input.tenantId, route, credentials);
    const upstream = resolved ? def.upstream(resolved.target, request) : null;
    if (!resolved || !upstream) {
      return failAttempt(
        {
          status: 400,
          message: `Provider ${route.provider} has no ${def.label} route in Thinker.`,
        },
        true,
      );
    }
    const ctx: ServiceContext<R> = { target: resolved.target, request, upstream };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), def.timeoutMs ?? SERVICE_TIMEOUT_MS);
    timer.unref?.();
    const forwardAbort = () => controller.abort();
    input.signal?.addEventListener('abort', forwardAbort, { once: true });

    const cancelled = async () => {
      settled = true;
      await this.messageRepo.update(
        { id: attemptId, status: PENDING_STATUS },
        {
          status: CANCELLED_STATUS,
          duration_ms: Math.max(0, Date.now() - startedMs),
          ...egressColumns(),
        },
      );
    };

    try {
      let response: globalThis.Response;
      try {
        const headers: Record<string, string> = {
          ...resolved.authHeaders,
          ...(upstream.headers ?? {}),
        };
        let body: string | Buffer;
        if (typeof upstream.body === 'string' || Buffer.isBuffer(upstream.body)) {
          body = upstream.body;
        } else {
          // Sent as bytes: the pinned fetch of an overridden base (npm undici)
          // does not know the global FormData class and would stringify it.
          const encoded = new Response(upstream.body);
          for (const key of Object.keys(headers)) {
            if (key.toLowerCase() === 'content-type') delete headers[key];
          }
          headers['Content-Type'] = encoded.headers.get('content-type') ?? 'multipart/form-data';
          body = Buffer.from(await encoded.arrayBuffer());
        }
        const send = async () => {
          const init: RequestInit = {
            method: 'POST',
            headers: await authorizeCloudRequest(credentials.apiKey, {
              method: 'POST',
              url: upstream.url,
              headers,
              body,
              region: credentials.providerRegion,
            }),
            body: body as BodyInit,
            signal: controller.signal,
          };
          return resolved.resolved.overridden
            ? fetchProviderUrl(resolved.resolved, init, upstream.url)
            : outboundFetch(upstream.url, init);
        };
        response = egressScope ? await runWithOutboundScope(egressScope, send) : await send();
      } catch (err) {
        if (input.signal?.aborted) {
          await cancelled();
          return {
            ok: false,
            failure: { status: 499, message: 'Client disconnected.', stop: true },
          };
        }
        if (isProviderProxyFailedError(err)) {
          this.logger.warn(`${def.label} to ${route.provider} proxy failed: ${err.message}`);
          return failAttempt(
            {
              status: 502,
              code: PROVIDER_PROXY_FAILED_CODE,
              message: PROVIDER_PROXY_FAILED_MESSAGE,
            },
            false,
          );
        }
        if (err instanceof CloudCredentialError) {
          return failAttempt({ status: err.status, message: err.message }, false);
        }
        this.logger.warn(`${def.label} to ${route.provider} failed: ${(err as Error).message}`);
        return failAttempt(
          {
            status: isAbortError(err) ? 504 : 502,
            message: isAbortError(err)
              ? `Provider ${route.provider} did not answer in time.`
              : `Provider ${route.provider} did not answer.`,
          },
          false,
        );
      }

      const status = response.status;
      const contentType = response.headers.get('content-type') ?? 'application/json';

      if (status < 200 || status >= 300) {
        const text = await response.text().catch(() => '');
        let json: unknown;
        try {
          json = text ? JSON.parse(text) : undefined;
        } catch {
          json = undefined;
        }
        const body = json as
          | { error?: { message?: unknown } | string; message?: unknown; detail?: unknown }
          | undefined;
        // Tavily: `{detail: {error}}`.
        const detail = body?.detail as { error?: unknown } | string | undefined;
        const upstreamMessage =
          (typeof body?.error === 'object' ? body.error?.message : body?.error) ??
          body?.message ??
          (detail && typeof detail === 'object' ? detail.error : detail);
        return failAttempt(
          {
            status,
            message:
              typeof upstreamMessage === 'string'
                ? upstreamMessage
                : `Provider ${route.provider} answered HTTP ${status}.`,
            // Only the shape SDKs read; another one is rewritten as `{error}`.
            upstreamBody: json && typeof json === 'object' && 'error' in json ? json : undefined,
            // A malformed request fails on every route; auth, rate limits and
            // server errors may not.
            stop: status >= 400 && status < 500 && !RETRIED_4XX.includes(status),
          },
          false,
        );
      }

      let outcome: ServiceOutcome = {};
      let aborted = false;
      let streamError: unknown = null;

      if (/text\/event-stream/i.test(contentType)) {
        res.setHeader('X-Thinker-Provider', route.provider);
        outcome = await this.relayEventStream(response, res, def, ctx).catch((err) => {
          aborted = true;
          streamError = err;
          this.logger.warn(`${def.label} stream from ${route.provider} broke: ${String(err)}`);
          return {};
        });
      } else if (/json/i.test(contentType)) {
        let text: string;
        try {
          text = await response.text();
        } catch (err) {
          if (input.signal?.aborted) {
            await cancelled();
            return {
              ok: false,
              failure: { status: 499, message: 'Client disconnected.', stop: true },
            };
          }
          this.logger.warn(`${def.label} body from ${route.provider} failed: ${String(err)}`);
          return failAttempt(
            {
              status: isAbortError(err) ? 504 : 502,
              message: isAbortError(err)
                ? `Provider ${route.provider} timed out reading ${def.label} response.`
                : `Provider ${route.provider} interrupted ${def.label} response.`,
            },
            false,
          );
        }
        let json: unknown;
        try {
          json = text ? JSON.parse(text) : undefined;
        } catch {
          json = undefined;
        }
        if (json === undefined) {
          return failAttempt(
            {
              status: 502,
              message: `Provider ${route.provider} sent an unreadable ${def.label} response.`,
            },
            false,
          );
        }
        outcome = def.read ? def.read(json, ctx) : {};
        if (outcome.failure) return failAttempt(outcome.failure, false);
        res.setHeader('X-Thinker-Provider', route.provider);
        const cost = this.costOf(def, ctx, outcome, route);
        if (cost !== null) res.setHeader('X-Thinker-Cost-USD', formatCostHeader(cost));
        if (outcome.clientEvents) {
          res.status(status).setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          for (const event of outcome.clientEvents) res.write(`data: ${JSON.stringify(event)}\n\n`);
          res.end('data: [DONE]\n\n');
        } else if (outcome.clientBinary) {
          res.status(status).type(outcome.clientBinary.contentType).send(outcome.clientBinary.body);
        } else {
          res.status(status).type('application/json');
          if (outcome.clientBody !== undefined) res.json(outcome.clientBody);
          else res.send(text);
        }
      } else {
        res.setHeader('X-Thinker-Provider', route.provider);
        // What a binary answer bills (characters) is known before its bytes:
        // the cost header has to go out ahead of the body.
        if (def.readBinary) {
          const expected = this.costOf(def, ctx, def.readBinary(ctx), route);
          if (expected !== null) res.setHeader('X-Thinker-Cost-USD', formatCostHeader(expected));
        }
        await this.relayBinary(response, res, contentType).catch((err) => {
          aborted = true;
          streamError = err;
          this.logger.warn(`${def.label} body from ${route.provider} broke: ${String(err)}`);
        });
        if (!aborted) {
          outcome = def.readBinary ? def.readBinary(ctx) : {};
        }
      }

      if (aborted) {
        if (input.signal?.aborted) {
          await cancelled();
          return { ok: true, cancelled: true };
        }
        return failAttempt(
          {
            status: isAbortError(streamError) ? 504 : 502,
            message: isAbortError(streamError)
              ? `Provider ${route.provider} timed out during ${def.label} stream.`
              : `Provider ${route.provider} interrupted ${def.label} stream.`,
            stop: true,
          },
          false,
        );
      }

      const costUsd = this.costOf(def, ctx, outcome, route);
      settled = true;
      await this.messageRepo.update(
        { id: attemptId },
        {
          status: SUCCESS_STATUS,
          duration_ms: Math.max(0, Date.now() - startedMs),
          input_tokens: outcome.usage?.inputTokens ?? 0,
          output_tokens: outcome.usage?.outputTokens ?? 0,
          cost_usd: costUsd,
          served_model: outcome.servedModel?.slice(0, 200) ?? null,
          upstream_generation_id: outcome.upstreamId?.slice(0, 128) ?? null,
          ...egressColumns(),
          ...(outcome.description ? { description: outcome.description.slice(0, 500) } : {}),
        },
      );
      return { ok: true };
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener('abort', forwardAbort);
      if (!settled) {
        settled = true;
        await this.messageRepo
          .update(
            { id: attemptId, status: PENDING_STATUS },
            input.signal?.aborted
              ? {
                  status: CANCELLED_STATUS,
                  duration_ms: Math.max(0, Date.now() - startedMs),
                  ...egressColumns(),
                }
              : {
                  status: FAILED_STATUS,
                  duration_ms: Math.max(0, Date.now() - startedMs),
                  ...egressColumns(),
                  error_message: `Unexpected error while serving ${def.label}.`,
                  error_http_status: 500,
                  error_origin: 'request',
                  error_class: 'server_error',
                },
          )
          .catch(() => undefined);
      }
    }
  }

  private costOf<R extends ServiceRequest>(
    def: ServiceDefinition<R>,
    ctx: ServiceContext<R>,
    outcome: ServiceOutcome,
    route: ModelRoute,
  ): number | null {
    if (outcome.reportedCostUsd !== undefined && outcome.reportedCostUsd !== null) {
      return Math.round(outcome.reportedCostUsd * 1e10) / 1e10;
    }
    if (ctx.target.isLocal) return 0;
    const pricing = this.pricingCache.getByModel(route.model, route.provider);
    const own = def.cost?.({ ...ctx, outcome, pricing });
    if (own !== undefined) return own;
    const catalog = tokenCost(outcome.usage, pricing);
    if (catalog !== null) return catalog;
    const seed = servicePriceSeed(ctx.target.endpointKey, ctx.target.model);
    if (seed?.perMillionInputTokens === undefined && seed?.perMillionOutputTokens === undefined) {
      return null;
    }
    return tokenCost(outcome.usage, {
      input_price_per_token: (seed.perMillionInputTokens ?? 0) / 1_000_000,
      output_price_per_token: (seed.perMillionOutputTokens ?? 0) / 1_000_000,
    });
  }

  /** Relays an SSE answer event by event, reading usage on the way. */
  private async relayEventStream<R extends ServiceRequest>(
    response: globalThis.Response,
    res: ExpressResponse,
    def: ServiceDefinition<R>,
    ctx: ServiceContext<R>,
  ): Promise<ServiceOutcome> {
    res.status(response.status);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const outcome: ServiceOutcome = { usage: {} };
    const reader = response.body?.getReader();
    if (!reader) {
      res.end();
      return outcome;
    }
    const decoder = new TextDecoder();
    let buffer = '';
    const flushEvent = (event: string) => {
      if (!def.streamEvent) {
        res.write(`${event}\n\n`);
        return;
      }
      const lines = event.split('\n');
      const out: string[] = [];
      for (const line of lines) {
        if (!line.startsWith('data:')) {
          out.push(line);
          continue;
        }
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') {
          out.push(line);
          continue;
        }
        let json: unknown;
        try {
          json = JSON.parse(data);
        } catch {
          out.push(line);
          continue;
        }
        if (!json || typeof json !== 'object' || Array.isArray(json)) {
          out.push(line);
          continue;
        }
        const read = def.streamEvent(json as Record<string, unknown>, ctx);
        mergeUsage(outcome.usage!, read?.usage);
        if (read?.reportedCostUsd !== undefined) outcome.reportedCostUsd = read.reportedCostUsd;
        const id = (json as { id?: unknown }).id;
        if (typeof id === 'string' && !outcome.upstreamId) outcome.upstreamId = id;
        const model = (json as { model?: unknown }).model;
        if (typeof model === 'string' && !outcome.servedModel) outcome.servedModel = model;
        out.push(read?.client !== undefined ? `data: ${JSON.stringify(read.client)}` : line);
      }
      res.write(`${out.join('\n')}\n\n`);
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let idx: number;
        while ((idx = buffer.indexOf('\n\n')) >= 0) {
          flushEvent(buffer.slice(0, idx));
          buffer = buffer.slice(idx + 2);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) flushEvent(buffer.replace(/\n+$/, ''));
    } finally {
      res.end();
    }
    return outcome;
  }

  /** Relays a binary answer (audio, images) as it arrives. */
  private async relayBinary(
    response: globalThis.Response,
    res: ExpressResponse,
    contentType: string,
  ): Promise<void> {
    res.status(response.status);
    res.setHeader('Content-Type', contentType);
    const disposition = response.headers.get('content-disposition');
    if (disposition) res.setHeader('Content-Disposition', disposition);
    const reader = response.body?.getReader();
    if (!reader) {
      res.end();
      return;
    }
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
    } finally {
      res.end();
    }
  }

  /** The connection of a route, as the service definitions address it. */
  private async resolveTarget(
    tenantId: string,
    route: ModelRoute,
    credentials: RouteCredentials,
  ): Promise<ResolvedTarget | null> {
    if (CustomProviderService.isCustom(route.provider)) {
      const cp = await this.customProviderRepo.findOne({
        where: { id: CustomProviderService.extractId(route.provider), tenant_id: tenantId },
      });
      if (!cp) return null;
      const endpoint = buildCustomEndpoint(
        cp.base_url,
        cp.api_kind ?? 'openai',
        cp.local_type ? { localType: cp.local_type } : undefined,
        cp.auth_header,
      );
      const model = CustomProviderService.rawModelName(route.model);
      const base = versionlessBase(endpoint.baseUrl);
      return {
        target: {
          provider: route.provider,
          endpointKey: null,
          authType: route.authType,
          model,
          format: endpoint.format,
          base,
          apiRoot: openAiApiRoot(endpoint, model),
          isLocal: cp.local_type != null,
          streamUsage: endpoint.streamUsageReporting === 'openai_stream_options',
          custom: cp,
        },
        resolved: {
          url: endpoint.baseUrl,
          overridden: true,
          allowPrivate: allowsPrivateDestination(cp.allow_private_destination),
        },
        authHeaders: endpoint.buildHeaders(credentials.apiKey),
      };
    }

    const key = resolveEndpointKey(route.provider);
    const endpoint = key ? PROVIDER_ENDPOINTS[key] : undefined;
    if (!key || !endpoint) return null;
    // A subscription whose provider uses a separate subscription endpoint
    // (e.g. ChatGPT / Code Assist) must never send its OAuth token to the API-key host.
    if (route.authType === 'subscription' && resolveSubscriptionEndpointKey(key)) {
      return null;
    }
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
      target: {
        provider: route.provider,
        endpointKey: key,
        authType: route.authType,
        model: route.model,
        format: endpoint.format,
        base: versionlessBase(resolved.url),
        apiRoot: openAiApiRoot(endpoint, route.model, resolved.url),
        isLocal: route.authType === 'local' || LOCAL_PROVIDERS.has(route.provider.toLowerCase()),
        streamUsage: endpoint.streamUsageReporting === 'openai_stream_options',
        custom: null,
      },
      resolved,
      authHeaders: endpoint.buildHeaders(credentials.apiKey, route.authType),
    };
  }
}

export type { ServiceUpstream };
