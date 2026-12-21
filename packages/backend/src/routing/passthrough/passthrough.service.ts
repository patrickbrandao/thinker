import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import type { Request, Response as ExpressResponse } from 'express';
import { Readable } from 'stream';
import { Repository } from 'typeorm';
import {
  CANCELLED_STATUS,
  FAILED_STATUS,
  PENDING_STATUS,
  SUCCESS_STATUS,
  type AuthType,
} from 'thinker-shared';
import { formatThinkerError } from '../../common/errors/error-codes';
import { PROVIDER_BY_ID_OR_ALIAS } from '../../common/constants/providers';
import {
  childScope,
  isProviderProxyFailedError,
  outboundFetch,
  type OutboundScope,
  runWithOutboundScope,
  summarizeEgress,
} from '../../common/outbound/outbound-proxy';
import { computeTokenCost } from '../../common/utils/cost-calculator';
import { toSqlTimestamp } from '../../common/utils/postgres-sql';
import { allowsPrivateDestination } from '../../common/utils/private-url-policy';
import { AgentMessage } from '../../entities/agent-message.entity';
import { CustomProvider } from '../../entities/custom-provider.entity';
import { ThinkerRequest } from '../../entities/request.entity';
import { ModelPricingCacheService } from '../../model-prices/model-pricing-cache.service';
import { LimitCheckService } from '../../notifications/services/limit-check.service';
import { authorizeCloudRequest } from '../cloud-credentials/authorize-request';
import { CloudCredentialError, isCloudCredential } from '../cloud-credentials/cloud-credentials';
import {
  CustomProviderService,
  isLocalCustomProviderName,
} from '../custom-provider/custom-provider.service';
import { azureFoundryRoot } from '../proxy/azure-endpoint';
import type { CallerAttribution } from '../proxy/caller-classifier';
import { PROVIDER_PROXY_FAILED_MESSAGE } from '../proxy/proxy-error-sanitizer';
import { PROVIDER_PROXY_FAILED_CODE } from '../proxy/proxy-transport';
import {
  azureResourceRoot,
  buildCustomEndpoint,
  googleApiRoot,
  PROVIDER_ENDPOINTS,
  resolveEndpointKey,
} from '../proxy/provider-endpoints';
import { ProxyService } from '../proxy/proxy.service';
import type { StreamUsage } from '../proxy/stream-writer';
import {
  fetchProviderUrl,
  resolveProviderUrl,
  type ResolvedProviderUrl,
} from '../provider-urls/provider-urls';
import { versionlessBase } from '../services/service-wire';
import { parseVertexDeployment } from '../vertex-deployment';
import {
  passthroughRefusal,
  PassthroughRefusal,
  passthroughRequestHeaders,
  passthroughResponseHeaders,
  passthroughTargetUrl,
  type PassthroughPath,
  type PassthroughRules,
} from './passthrough-request';
import { modelFromPath, PassthroughUsageReader } from './passthrough-usage';

/** Bodies up to this size are read first, so an outbound proxy chain can retry them. */
const BUFFERED_BODY_BYTES = 1024 * 1024;
/** A signed request hashes its whole body, which therefore has to fit in memory. */
const SIGNED_BODY_LIMIT_BYTES = 64 * 1024 * 1024;
/** Answers larger than this are relayed without looking for usage. */
const USAGE_BODY_LIMIT_BYTES = 8 * 1024 * 1024;

export interface PassthroughInput {
  tenantId: string;
  agentId: string;
  agentName: string;
  userId: string | null;
  callerAttribution: CallerAttribution | null;
  target: PassthroughPath;
  signal: AbortSignal;
}

/** The connection a call uses. */
interface Connection {
  provider: string;
  authType: AuthType;
  rules: PassthroughRules;
  base: ResolvedProviderUrl;
  headers: Record<string, string>;
  apiKey: string;
  region: string | null;
  custom: CustomProvider | null;
  tenantProviderId: string | null;
  keyLabel: string;
  egressScope: Parameters<typeof runWithOutboundScope>[0];
}

/** Refused by Thinker itself, with the status and message the caller gets. */
class PassthroughFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

function errorClass(status: number): string {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  return status >= 500 ? 'server_error' : 'invalid_request';
}

async function readBody(req: Request, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new PassthroughFailure(413, 'Request body is too large.');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** The message inside a provider's error body, in any of the usual shapes. */
function upstreamMessage(text: string): string | null {
  try {
    const body = JSON.parse(text) as {
      error?: { message?: unknown } | string;
      message?: unknown;
      detail?: unknown;
    };
    const message =
      (typeof body.error === 'object' ? body.error?.message : body.error) ??
      body.message ??
      body.detail;
    return typeof message === 'string' ? message : null;
  } catch {
    return null;
  }
}

/**
 * `ANY /passthrough/{provider}/<path>`: a provider's native API with the
 * harness's own API-key connection. Nothing is translated: the body goes out
 * and the answer comes back byte for byte, while the request is limited,
 * recorded (`api_mode = 'passthrough'`) and costed like any other.
 */
@Injectable()
export class PassthroughService {
  private readonly logger = new Logger(PassthroughService.name);

  constructor(
    @InjectRepository(ThinkerRequest)
    private readonly requestRepo: Repository<ThinkerRequest>,
    @InjectRepository(AgentMessage)
    private readonly messageRepo: Repository<AgentMessage>,
    @InjectRepository(CustomProvider)
    private readonly customProviderRepo: Repository<CustomProvider>,
    private readonly proxyService: ProxyService,
    private readonly pricingCache: ModelPricingCacheService,
    @Optional()
    private readonly limitCheck: LimitCheckService | null = null,
  ) {}

  async execute(input: PassthroughInput, req: Request, res: ExpressResponse): Promise<void> {
    const { target } = input;
    const ids = { request: randomUUID(), attempt: randomUUID() };
    const startedMs = Date.now();
    const method = req.method.toUpperCase();
    const params = { method, path: target.path };
    const shared = {
      tenant_id: input.tenantId,
      agent_id: input.agentId,
      user_id: input.userId,
      agent_name: input.agentName,
      timestamp: toSqlTimestamp(new Date(startedMs)),
      duration_ms: null,
      status: PENDING_STATUS,
      caller_attribution: input.callerAttribution,
      request_params: params,
    };
    const pathModel = modelFromPath(target.decoded);
    await this.requestRepo.save(
      this.requestRepo.create({
        ...shared,
        id: ids.request,
        requested_model: pathModel,
        api_mode: 'passthrough',
      }),
    );
    res.setHeader('X-Thinker-Request-Id', ids.request);

    const elapsed = () => Math.max(0, Date.now() - startedMs);
    let attempted = false;
    let attemptScope: OutboundScope | null = null;
    const egressColumns = () =>
      attemptScope && attemptScope.hops.length > 0
        ? { egress: summarizeEgress(attemptScope.hops), egress_hops: attemptScope.hops }
        : {};
    const finish = async (
      fields: Partial<Pick<ThinkerRequest, 'status' | 'error_message' | 'error_http_status'>> & {
        error_code?: string | null;
        error_origin?: string | null;
        error_class?: string | null;
      },
      usage: Partial<AgentMessage> = {},
    ) => {
      const done = { ...fields, duration_ms: elapsed() };
      if (attempted) {
        await this.messageRepo.update(
          { id: ids.attempt },
          { ...done, ...egressColumns(), ...usage },
        );
      }
      await this.requestRepo.update({ id: ids.request }, done);
    };
    const failed = (status: number, message: string, origin: string, code: string | null = null) =>
      finish({
        status: FAILED_STATUS,
        error_message: message.slice(0, 500),
        error_http_status: status,
        error_code: code && /^M\d{3}$/.test(code) ? code : null,
        error_origin: origin,
        error_class: errorClass(status),
      });
    const refuse = async (
      status: number,
      message: string,
      origin: string,
      code?: string | null,
    ) => {
      await failed(status, message, origin, code ?? null);
      if (res.headersSent || res.writableEnded) return;
      res.status(status).json({
        error: {
          message,
          type:
            code === PROVIDER_PROXY_FAILED_CODE
              ? PROVIDER_PROXY_FAILED_CODE
              : status >= 500
                ? 'server_error'
                : 'invalid_request_error',
          code: code ?? null,
        },
      });
    };

    try {
      await this.assertWithinLimits(input);
      const connection = await this.resolveConnection(input);
      const refusal = passthroughRefusal(method, target.decoded, connection.rules);
      if (refusal) throw new PassthroughFailure(403, refusal);
      const url = passthroughTargetUrl(connection.base.url, target);

      await this.messageRepo.save(
        this.messageRepo.create({
          ...shared,
          id: ids.attempt,
          request_id: ids.request,
          attempt_number: 1,
          input_tokens: 0,
          output_tokens: 0,
          cache_read_tokens: 0,
          cache_creation_tokens: 0,
          cost_usd: null,
          model: pathModel,
          provider: connection.provider,
          auth_type: connection.authType,
          tenant_provider_id: connection.tenantProviderId,
          provider_key_label: connection.keyLabel,
          service_type: 'passthrough',
        }),
      );
      attempted = true;
      attemptScope = connection.egressScope
        ? childScope(connection.egressScope, {
            requestId: ids.request,
            agentMessageId: ids.attempt,
          })
        : null;

      const response = await this.send(
        connection,
        method,
        url,
        req,
        input.signal,
        attemptScope ?? undefined,
      );
      res.setHeader('X-Thinker-Provider', connection.provider);
      const reader = await this.relay(response, res);
      if (!response.ok) {
        const message =
          upstreamMessage(reader.errorText) ??
          `Provider ${connection.provider} answered HTTP ${response.status}.`;
        await failed(response.status, message, 'provider');
        return;
      }
      // Only a POST generates: reading a stored answer or a batch again
      // repeats a usage that was billed once.
      const usage =
        method === 'POST' && !/\/cancel$/.test(target.decoded) ? reader.usage.result() : null;
      const model = pathModel ?? reader.usage.model;
      await finish(
        reader.broken
          ? {
              status: input.signal.aborted ? CANCELLED_STATUS : FAILED_STATUS,
              error_message: input.signal.aborted ? null : 'The provider answer broke off.',
            }
          : { status: SUCCESS_STATUS },
        {
          model,
          served_model: reader.usage.model?.slice(0, 200) ?? null,
          upstream_generation_id: reader.usage.id?.slice(0, 128) ?? null,
          ...(usage
            ? {
                input_tokens: usage.prompt_tokens,
                output_tokens: usage.completion_tokens,
                cache_read_tokens: usage.cache_read_tokens ?? 0,
                cache_creation_tokens: usage.cache_creation_tokens ?? 0,
                cost_usd: this.costOf(connection, model, reader.usage.model, usage),
              }
            : {}),
        },
      );
    } catch (err) {
      if (input.signal.aborted && res.destroyed) {
        await finish({ status: CANCELLED_STATUS });
      } else if (err instanceof PassthroughFailure) {
        await refuse(err.status, err.message, 'request', err.code);
      } else if (err instanceof PassthroughRefusal) {
        await refuse(err.status, err.message, 'request');
      } else if (err instanceof CloudCredentialError) {
        await refuse(err.status, err.message, 'provider');
      } else if (isProviderProxyFailedError(err)) {
        this.logger.warn(`passthrough to ${target.provider} proxy failed: ${err.message}`);
        await refuse(502, PROVIDER_PROXY_FAILED_MESSAGE, 'provider', PROVIDER_PROXY_FAILED_CODE);
      } else if (attempted) {
        const timedOut = input.signal.aborted;
        this.logger.warn(`passthrough to ${target.provider} failed: ${(err as Error).message}`);
        await refuse(
          timedOut ? 504 : 502,
          `Provider ${target.provider} did not answer${timedOut ? ' in time' : ''}.`,
          'provider',
        );
      } else {
        this.logger.error(`passthrough ${ids.request} failed: ${(err as Error).message}`);
        await refuse(500, 'Internal error while serving the passthrough.', 'request');
      }
    }
  }

  private async assertWithinLimits(input: PassthroughInput): Promise<void> {
    const exceeded = await this.limitCheck?.checkLimits(input.tenantId, input.agentName);
    if (!exceeded) return;
    throw new PassthroughFailure(
      429,
      formatThinkerError('M200', {
        metric: exceeded.metricType,
        used: exceeded.actual,
        threshold: exceeded.threshold,
        period: exceeded.period,
        dashboardUrl: '/limits',
      }),
      'M200',
    );
  }

  /**
   * The harness's connection for the provider named in the URL: a built-in
   * provider by id or alias, always with an API key (never a subscription), or
   * a custom provider or local server by its alias or `custom:<id>`.
   */
  private async resolveConnection(input: PassthroughInput): Promise<Connection> {
    const name = input.target.provider;
    // Local servers live in `custom_providers` (with tenant/agent scoping,
    // private-URL policy, and `isLocal: true` admin-path blocking), so never
    // match legacy local-only entries in SHARED_PROVIDERS (e.g. `ollama`).
    const matchedBuiltIn = PROVIDER_BY_ID_OR_ALIAS.get(name);
    const builtIn = matchedBuiltIn?.localOnly ? undefined : matchedBuiltIn;
    const custom = builtIn ? null : await this.findCustomProvider(input.tenantId, name);
    if (!builtIn && !custom) {
      throw new PassthroughFailure(
        404,
        `Unknown provider "${name}". Use a provider id, or the alias of a custom provider or local server.`,
      );
    }
    const provider = custom ? CustomProviderService.providerKey(custom.id) : builtIn!.id;
    const isLocalCustom = Boolean(
      custom && (custom.local_type != null || isLocalCustomProviderName(custom.name ?? '')),
    );
    const authType: AuthType = isLocalCustom ? 'local' : 'api_key';
    const credentials = await this.proxyService.resolveRouteCredentialsFor(
      input.agentId,
      input.tenantId,
      { provider, authType, model: '' },
    );
    if (!credentials.ok) {
      const code = credentials.reason === 'no_provider_key' ? 'M100' : 'M102';
      throw new PassthroughFailure(
        401,
        formatThinkerError(code, { provider: name, dashboardUrl: '/providers' }),
        code,
      );
    }
    const { apiKey } = credentials;
    // A Claude subscription token pasted as an API key is still a subscription.
    if (apiKey.startsWith('sk-ant-oat')) {
      throw new PassthroughFailure(403, 'The passthrough only uses API keys, not subscriptions.');
    }
    const common = {
      provider,
      authType,
      apiKey,
      region: credentials.providerRegion ?? null,
      custom,
      tenantProviderId: credentials.tenantProviderId,
      keyLabel: credentials.keyLabel,
      egressScope: credentials.egressScope,
    };

    if (custom) {
      const endpoint = buildCustomEndpoint(
        custom.base_url,
        custom.api_kind ?? 'openai',
        custom.local_type ? { localType: custom.local_type } : undefined,
        custom.auth_header,
      );
      const headers = endpoint.buildHeaders(apiKey);
      // Claude on Azure reads the Anthropic header, everything else `api-key`.
      if (custom.api_kind === 'azure' && !custom.auth_header) headers['x-api-key'] = apiKey;
      return {
        ...common,
        rules: { provider: null, isLocal: isLocalCustom },
        base: {
          url:
            custom.api_kind === 'azure'
              ? // Claude and the partner models answer on the resource's Foundry host.
                /^\/(?:anthropic|providers|models)\//i.test(input.target.decoded)
                ? azureFoundryRoot(custom.base_url)
                : azureResourceRoot(custom.base_url)
              : custom.api_kind === 'google'
                ? googleApiRoot(custom.base_url)
                : versionlessBase(custom.base_url),
          overridden: true,
          allowPrivate: allowsPrivateDestination(custom.allow_private_destination),
        },
        headers,
      };
    }

    const key = resolveEndpointKey(provider);
    // The runtime host serves Bedrock's own API next to the compatible ones.
    const endpoint = key ? PROVIDER_ENDPOINTS[key === 'bedrock' ? 'bedrock-runtime' : key] : null;
    if (!key || !endpoint) {
      throw new PassthroughFailure(400, `Provider "${name}" has no passthrough.`);
    }
    const resolved = resolveProviderUrl(
      {
        provider,
        authType,
        region: credentials.providerRegion ?? null,
        urlOverrides: credentials.providerUrlOverrides ?? null,
        urlOverridesPrivate: credentials.providerUrlOverridesPrivate ?? null,
        baseUrl: credentials.providerBaseUrl ?? null,
        allowPrivate: credentials.providerBaseUrlAllowsPrivate,
      },
      key === 'bedrock' ? 'inference_runtime' : 'inference',
    ) ?? { url: endpoint.baseUrl, overridden: false, allowPrivate: true };
    return {
      ...common,
      rules: {
        provider,
        isLocal: false,
        vertex: key === 'vertex' ? parseVertexDeployment(credentials.providerRegion) : null,
      },
      // The caller writes the path as the provider documents it, from the host
      // on; a base the user typed keeps the prefix it is mounted under.
      base: resolved.overridden
        ? { ...resolved, url: versionlessBase(resolved.url) }
        : { ...resolved, url: new URL(resolved.url).origin },
      headers: endpoint.buildHeaders(apiKey, authType),
    };
  }

  private async findCustomProvider(tenantId: string, name: string): Promise<CustomProvider | null> {
    const rows = await this.customProviderRepo.find({ where: { tenant_id: tenantId } });
    return (
      rows.find(
        (cp) =>
          cp.alias?.toLowerCase() === name ||
          CustomProviderService.providerKey(cp.id).toLowerCase() === name,
      ) ?? null
    );
  }

  private async send(
    connection: Connection,
    method: string,
    url: string,
    req: Request,
    signal: AbortSignal,
    scopeOverride?: OutboundScope,
  ): Promise<globalThis.Response> {
    const length = Number(req.headers['content-length'] ?? NaN);
    const hasBody =
      method !== 'GET' &&
      method !== 'HEAD' &&
      (length > 0 || req.headers['transfer-encoding'] !== undefined);
    const signed = isCloudCredential(connection.apiKey);
    let headers = passthroughRequestHeaders(req.headers, connection.headers, hasBody);
    let body: Buffer | ReadableStream | undefined;
    if (hasBody && (signed || length <= BUFFERED_BODY_BYTES)) {
      body = await readBody(req, SIGNED_BODY_LIMIT_BYTES);
    } else if (hasBody) {
      body = Readable.toWeb(req) as ReadableStream;
      // Without it the body goes out chunked, which upload endpoints may refuse.
      if (Number.isFinite(length)) headers['content-length'] = String(length);
    }
    return runWithOutboundScope(scopeOverride ?? connection.egressScope, async () => {
      if (signed) {
        headers = await authorizeCloudRequest(connection.apiKey, {
          method,
          url,
          headers,
          body: Buffer.isBuffer(body) ? body : '',
          region: connection.region,
        });
      }
      const init = {
        method,
        headers,
        ...(body !== undefined ? { body: body as BodyInit, duplex: 'half' } : {}),
        signal,
        // A redirect would carry the key to wherever the answer points.
        redirect: 'error' as const,
      } as RequestInit;
      return connection.base.overridden
        ? fetchProviderUrl(connection.base, init, url)
        : outboundFetch(url, init);
    });
  }

  /** Writes the answer to the caller as it arrives, reading model and usage on the way. */
  private async relay(
    response: globalThis.Response,
    res: ExpressResponse,
  ): Promise<{ usage: PassthroughUsageReader; errorText: string; broken: boolean }> {
    const usage = new PassthroughUsageReader();
    const type = response.headers.get('content-type') ?? '';
    const streamed = /event-stream|ndjson|jsonl/i.test(type);
    const whole = !streamed && /json/i.test(type);
    res.status(response.status);
    for (const [name, value] of Object.entries(passthroughResponseHeaders(response.headers))) {
      res.setHeader(name, value);
    }
    if (streamed) {
      // `no-transform` keeps the compression middleware from holding events back.
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
    }
    const decoder = new TextDecoder();
    const chunks: Uint8Array[] = [];
    let size = 0;
    let broken = false;
    const reader = response.body?.getReader();
    try {
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        if (streamed) usage.push(decoder.decode(value, { stream: true }));
        else if (whole && (size += value.byteLength) <= USAGE_BODY_LIMIT_BYTES) chunks.push(value);
        if (!res.write(value) && !res.destroyed) {
          await new Promise<void>((resolve) => {
            const go = () => {
              res.off('drain', go);
              res.off('close', go);
              resolve();
            };
            res.once('drain', go);
            res.once('close', go);
          });
        }
      }
      res.end();
    } catch (err) {
      // The status line is already out: cut the connection, so a truncated
      // answer is not taken for a complete one.
      broken = true;
      this.logger.warn(`passthrough answer broke: ${(err as Error).message}`);
      res.destroy();
    }
    usage.end();
    const text = whole && size <= USAGE_BODY_LIMIT_BYTES ? Buffer.concat(chunks).toString() : '';
    if (text) {
      try {
        usage.read(JSON.parse(text));
      } catch {
        // Announced as JSON but is not: nothing to read.
      }
    }
    return { usage, errorText: text, broken };
  }

  private costOf(
    connection: Connection,
    model: string | null,
    served: string | null,
    usage: StreamUsage,
  ): number | null {
    if (!model) return null;
    const priced = [model, served].flatMap((id) => {
      if (!id) return [];
      const key = connection.custom ? this.customPriceKey(connection.custom, id) : id;
      const entry =
        key &&
        this.pricingCache.getByModel(key, connection.provider, 'chat', {
          estimateFromBaseModel: true,
        });
      return entry ? [entry] : [];
    })[0];
    return computeTokenCost({
      model,
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      cacheReadTokens: usage.cache_read_tokens ?? 0,
      cacheCreationTokens: usage.cache_creation_tokens ?? 0,
      cacheCreation1hTokens: usage.cache_creation_1h_tokens ?? 0,
      reportedCostUsd: usage.reported_cost_usd,
      pricing: priced,
      isLocalProvider: connection.authType === 'local',
      provider: connection.provider,
    });
  }

  /** An Azure answer names the model it served (`gpt-5-mini-2025-08-07`), not the deployment. */
  private customPriceKey(cp: CustomProvider, model: string): string {
    const entry =
      cp.models?.find((m) => m.model_name === model) ??
      cp.models?.find(
        (m) => m.base_model && (model === m.base_model || model.startsWith(`${m.base_model}-20`)),
      );
    return CustomProviderService.modelKey(cp.id, entry?.model_name ?? model);
  }
}
