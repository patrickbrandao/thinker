import {
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseFilters,
  UseInterceptors,
  Logger,
  HttpException,
  Optional,
} from '@nestjs/common';
import {
  AnyFilesInterceptor,
  FileFieldsInterceptor,
  FileInterceptor,
} from '@nestjs/platform-express';
import {
  childScope,
  outboundFetch,
  runWithOutboundScope,
  summarizeEgress,
} from '../../common/outbound/outbound-proxy';
import { estimateRequestTokens } from './context-window-fit';
import { applyParamPolicy } from './param-policy';
import { countTokensBody, passthroughUrl, resolvePassthroughTarget } from './passthrough';
import { fetchProviderUrl, resolveProviderUrl } from '../provider-urls/provider-urls';
import { resolveEndpointKey } from './provider-endpoints';
import { resolveSubscriptionEndpointKey } from './provider-hooks';
import { Request, Response as ExpressResponse } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import { Public } from '../../common/decorators/public.decorator';
import { AgentKeyAuthGuard } from '../../otlp/guards/agent-key-auth.guard';
import { IngestionContext } from '../../otlp/interfaces/ingestion-context.interface';
import { ProxyService, type RoutingMeta } from './proxy.service';
import {
  isRateLimitChecked,
  markRateLimitChecked,
  ProxyRateLimiter,
  ProxyRateLimitGuard,
} from './proxy-rate-limiter';
import { ProviderClient } from './provider-client';
import { ProxyMessageRecorder, type ThinkerBlockedRequestReason } from './proxy-message-recorder';
import { ThoughtSignatureCache } from './thought-signature-cache';
import { ThinkingBlockCache } from './thinking-block-cache';
import { ReasoningContentCache } from './reasoning-content-cache';
import { ModelDiscoveryService } from '../../model-discovery/model-discovery.service';
import { servesChat } from '../../model-discovery/model-capabilities';
import { ModelsDevSyncService } from '../../database/models-dev-sync.service';
import { ProviderParamSpecService } from '../routing-core/provider-param-spec.service';
import type { ModelModality, ModelRoute } from 'thinker-shared';
import {
  anthropicCapabilities,
  openRouterFields,
  resolveCatalogFacts,
  routedFacts,
  type ModelFacts,
  type OpenRouterModelFields,
} from './model-list-facts';
import { classifyCaller } from './caller-classifier';
import { clientIpInfo } from '../../common/utils/client-ip';
import { requestReceivedAtMs } from '../../common/utils/request-received';
import { buildRequestTimeline, type TimelineAttempt } from './request-timeline';
import { azureDeployment } from '../../common/middleware/proxy-path-aliases';
import { nativeFormFields, nativeModelListing } from '../protocols/protocol-middleware';
import { recordedRequestHeaders } from './request-headers';
import { detectHarnessSession, stripHarnessPrivateFields } from './harness-session';
import { EgressAffinityInterceptor } from '../../proxy-servers/egress-affinity.interceptor';
import { buildProxySessionScope } from './proxy-session-scope';
import {
  buildMetaHeaders,
  buildOpenAiCompatibleError,
  PRIMARY_ATTEMPT_NUMBER,
  handleProviderError,
  recordFallbackFailures,
  handleStreamResponse,
  handleNonStreamResponse,
  nextResponsesSequenceNumber,
  recordSuccess,
  paramsAdjustedHeader,
} from './proxy-response-handler';
import { droppedToolsHeader } from './translated-request';
import { ProxyExceptionFilter, isChatRenderingClient } from './proxy-exception.filter';
import { sendFriendlyResponse, sendThinkerStubError } from './proxy-friendly-response';
import { formatThinkerError, type ThinkerErrorCode } from '../../common/errors/error-codes';
import {
  THINKER_CODE_TO_REASON,
  ThinkerError,
  isRecordableThinkerCode,
} from '../../common/errors/thinker-error';
import type {
  ProviderAttemptRef,
  ProviderAttemptStart,
  ProxyApiMode,
  StartProviderAttempt,
} from './proxy-types';
import { ResponsesSseError } from './chatgpt-adapter';
import { redactInlineImageDataUrls } from './inline-image-redaction';
import { scrubSecrets } from '../../common/utils/secret-scrub';
import { openAiModelCapabilities, type OpenAiModelCapabilities } from './openai-model-capabilities';
import { publishedContextWindow } from '../virtual-models/published-context';
import { StreamFailure, partialUsageOf } from './stream-writer';
import { proxyMetrics } from '../../metrics/proxy-metrics';
import { AgentRecordingConfigService } from '../../common/services/agent-recording-config.service';
import { AttemptRecordingService } from './attempt-recording.service';
import { safeJsonStringify } from '../../common/utils/safe-json';
import {
  createAttemptRecordingCapture,
  recordingResponseFromText,
} from './attempt-recording-capture';
import {
  ModelListRoutingService,
  type ModelListRouting,
} from '../virtual-models/model-list-routing.service';
import { listedCatalogModels } from '../virtual-models/model-list';
import { LiveSessionHubService } from '../../live-session/live-session-hub.service';
import { DecisionProxyService } from '../decisions/decision-proxy.service';
import { anthropicWorkspaceHeaders } from '../anthropic-workspace';
import { RerankProxyService } from '../rerank/rerank-proxy.service';
import { codexModelCatalog } from './codex-model-catalog';
import { AsyncJobsService } from '../responses-state/async-jobs.service';
import {
  type ConnectionMemory,
  ownerOf,
  type ProxyRequest,
  type ProxyRunner,
  ResponsesStateService,
} from '../responses-state/responses-state.service';
import { ResponsesStoreService } from '../responses-state/responses-store.service';
import { DetachedResponse, detachedRequest } from '../responses-state/detached-response';
import { tapChatCompletion } from '../responses-state/stored-chat';
import { normalizeCursorChat } from './cursor-chat';
import { ExtractionError, extractionFromChat, extractionToChat } from './extraction';
import {
  LimitCheckService,
  limitWindowMinutes,
} from '../../notifications/services/limit-check.service';
import { ServiceProxyService } from '../services/service-proxy.service';
import type {
  ServiceDefinition,
  ServiceParseResult,
  ServiceRequest,
} from '../services/service-types';
import {
  completionsService,
  moderationsService,
  ocrService,
  parseCompletionsRequest,
  parseModerationsRequest,
  parseOcrRequest,
  classifyService,
  segmentService,
  parseClassifyRequest,
  parseSegmentRequest,
} from '../services/text-services';
import {
  parseSearchRequest,
  parseWebFetchRequest,
  searchService,
  webFetchService,
} from '../services/search-services';
import { embeddingsService, parseEmbeddingsRequest } from '../services/embedding-services';
import {
  imagesService,
  parseImageEditRequest,
  parseImageGenerationRequest,
  type UploadedImage,
} from '../services/image-services';
import { parseSpeechRequest, speechService } from '../services/speech-services';
import {
  audioTranslationsService,
  transcriptionsService,
  parseAudioFileRequest,
  type UploadedAudio,
} from '../services/audio-services';

const MAX_SEEN_TENANTS = 10_000;
const SEEN_TENANT_TTL_MS = 24 * 60 * 60 * 1000;
const MODEL_CREATED_UNKNOWN = 0;

interface OpenAiModelObject {
  id: string;
  object: 'model';
  created: number;
  owned_by: string;
  /**
   * Context window (tokens). For `auto` and virtual models, the smallest
   * among the routes the entry can be served by, omitted when any of those
   * windows is unknown (ADR 0004, section 7). For a real model, its own
   * window, omitted when only a stand-in default is known.
   */
  context_length?: number;
  /** OpenRouter's field for the model type; only on models that do not answer chat. */
  architecture?: {
    input_modalities: readonly ModelModality[];
    output_modalities: readonly ModelModality[];
  };
  provider_model_id?: string;
  auth_type?: string;
  capabilities?: OpenAiModelCapabilities;
  cost?: OpenAiModelCost;
  max_output_tokens?: number;
  top_provider?: OpenRouterModelFields['top_provider'];
  supported_parameters?: readonly string[];
  reasoning?: OpenRouterModelFields['reasoning'];
}

/** One `/v1/models` entry plus what its Anthropic shape needs. */
interface ModelListEntry {
  entry: OpenAiModelObject;
  displayName: string;
  facts: ModelFacts;
  /** Answers decisions, embeddings, rerank or transcription, never chat. */
  notChat?: boolean;
}

interface OpenAiModelCost {
  /** USD per million input tokens. */
  input?: number;
  /** USD per million output tokens. */
  output?: number;
}

interface OpenAiModelList {
  object: 'list';
  data: OpenAiModelObject[];
}

function openAiModelCost(
  inputPricePerToken: number | null,
  outputPricePerToken: number | null,
): OpenAiModelCost | undefined {
  const input =
    inputPricePerToken != null && Number.isFinite(inputPricePerToken) && inputPricePerToken >= 0
      ? inputPricePerToken * 1_000_000
      : undefined;
  const output =
    outputPricePerToken != null && Number.isFinite(outputPricePerToken) && outputPricePerToken >= 0
      ? outputPricePerToken * 1_000_000
      : undefined;
  if (input === undefined && output === undefined) return undefined;
  return {
    ...(input !== undefined ? { input } : {}),
    ...(output !== undefined ? { output } : {}),
  };
}

/** The virtual model a Thinker-authored row should name, when the request named one. */
function virtualModelRouting(meta: RoutingMeta | undefined): {
  routing?: { virtualModelId: string; virtualModelName?: string };
} {
  return meta?.virtual_model_id
    ? {
        routing: {
          virtualModelId: meta.virtual_model_id,
          virtualModelName: meta.virtual_model_name,
        },
      }
    : {};
}

/** OpenAI-style error body for the passthrough routes. */
function passthroughError(message: string, status: number) {
  return {
    error: {
      message,
      type: status >= 500 ? 'server_error' : 'invalid_request_error',
      code: null,
    },
  };
}

/** The Anthropic SDKs send `anthropic-version` on every call. */
function isAnthropicCaller(req: Request): boolean {
  return typeof req.headers['anthropic-version'] === 'string';
}

/** TypeSafe SDKs send `X-TypeSafe-SDK` or `User-Agent: typesafe-sdk/...` (or explicit override). */
function isTypeSafeCaller(req: Request): boolean {
  const sdkHeader = req.headers['x-typesafe-sdk'];
  if (typeof sdkHeader === 'string' && sdkHeader.trim().length > 0) return true;
  if (Array.isArray(sdkHeader) && sdkHeader.length > 0) return true;
  const ua = req.headers['user-agent'];
  if (typeof ua === 'string' && /^typesafe-sdk\//i.test(ua.trim())) return true;
  const fmt = req.headers['x-thinker-models-format'];
  if (typeof fmt === 'string' && fmt.trim().toLowerCase() === 'systemone') return true;
  return false;
}

/** One `/v1/models` entry in Anthropic's `ModelInfo` shape. */
function toAnthropicModel({ entry, displayName, facts }: ModelListEntry) {
  return {
    type: 'model',
    id: entry.id,
    display_name: displayName,
    created_at: new Date(entry.created * 1000).toISOString(),
    max_input_tokens: entry.context_length ?? null,
    max_tokens: facts.maxOutputTokens,
    capabilities: anthropicCapabilities(facts),
  };
}

/** `/v1/models` in Anthropic's list shape (harness-anthropic-sdk G2). */
function toAnthropicModelList(entries: ModelListEntry[]) {
  // Claude Code offers every entry for chat.
  const models = entries.filter((e) => !e.notChat).map(toAnthropicModel);
  return {
    data: models,
    has_more: false,
    first_id: models[0]?.id ?? null,
    last_id: models[models.length - 1]?.id ?? null,
  };
}

/** Upper bound for a passthrough call (embeddings, transcription, count_tokens). */
export const PASSTHROUGH_TIMEOUT_MS = 300_000;

/**
 * Abort signal for a passthrough call: fires when the client disconnects or
 * after PASSTHROUGH_TIMEOUT_MS, so an abandoned request never pins the
 * upstream connection.
 */
function passthroughAbort(res: ExpressResponse): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) controller.abort();
  };
  res.once('close', onClose);
  const timer = setTimeout(() => controller.abort(), PASSTHROUGH_TIMEOUT_MS);
  timer.unref?.();
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer);
      res.off('close', onClose);
    },
  };
}

@Controller('v1')
@Public()
@UseGuards(AgentKeyAuthGuard)
@UseInterceptors(EgressAffinityInterceptor)
@UseFilters(ProxyExceptionFilter)
@SkipThrottle()
export class ProxyController {
  private readonly logger = new Logger(ProxyController.name);
  private readonly seenTenants = new Map<string, number>();

  constructor(
    private readonly proxyService: ProxyService,
    private readonly rateLimiter: ProxyRateLimiter,
    private readonly providerClient: ProviderClient,
    private readonly recorder: ProxyMessageRecorder,
    private readonly signatureCache: ThoughtSignatureCache,
    private readonly thinkingCache: ThinkingBlockCache,
    private readonly reasoningCache: ReasoningContentCache,
    private readonly modelDiscovery: ModelDiscoveryService,
    private readonly providerParamSpecs: ProviderParamSpecService,
    private readonly modelsDevSync: ModelsDevSyncService,
    @Optional()
    private readonly recordingConfig?: AgentRecordingConfigService,
    @Optional()
    private readonly attemptRecording?: AttemptRecordingService,
    // Always provided by ProxyModule (VirtualModelsModule). Optional only so
    // unit tests that build the controller by hand keep the plain listing.
    @Optional()
    private readonly modelListRouting?: ModelListRoutingService,
    // The live session window's hub (live-session/). Optional for hand-built
    // controllers in unit tests.
    @Optional()
    private readonly liveSessions?: LiveSessionHubService,
    @Optional()
    private readonly decisionProxy?: DecisionProxyService,
    @Optional()
    private readonly rerankProxy?: RerankProxyService,
    @Optional()
    private readonly serviceProxy?: ServiceProxyService,
    @Optional()
    private readonly limitCheck?: LimitCheckService,
    @Optional()
    private readonly responsesState?: ResponsesStateService,
    @Optional()
    private readonly stateStore?: ResponsesStoreService,
    @Optional()
    private readonly asyncJobs?: AsyncJobsService,
  ) {}

  /**
   * The calling key describes itself (like OpenRouter's GET /api/v1/key): its
   * harness, name and expiry. No secret and no other key is exposed.
   */
  @Get('key')
  key(@Req() req: Request & { ingestionContext: IngestionContext }) {
    const ctx = req.ingestionContext;
    return {
      object: 'key',
      id: ctx.keyId ?? null,
      name: ctx.keyName ?? null,
      harness: ctx.agentName,
      is_primary: ctx.keyIsPrimary ?? null,
      expires_at: ctx.keyExpiresAt ?? null,
    };
  }

  @Get('models')
  async models(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Query('capabilities') capabilities?: string,
    @Query('cost') cost?: string,
    @Query('route_metadata') routeMetadata?: string,
    @Query('client_version') clientVersion?: string,
  ): Promise<OpenAiModelList> {
    if (isTypeSafeCaller(req) && this.decisionProxy) {
      const { tenantId, agentId } = req.ingestionContext;
      return (await this.decisionProxy.listTypeSafeModels(
        tenantId,
        agentId,
      )) as unknown as OpenAiModelList;
    }
    const entries = await this.modelEntries(req, {
      capabilities: capabilities === 'true',
      cost: cost === 'true',
      routeMetadata: routeMetadata === 'true',
    });
    const native = nativeModelListing(req);
    if (native) return native(entries) as OpenAiModelList;
    // Only Codex sends `client_version`, and it takes only its own catalog shape.
    if (clientVersion) {
      return codexModelCatalog(
        entries
          .filter((e) => !e.notChat)
          .map((e) => ({
            id: e.entry.id,
            displayName: e.displayName,
            contextLength: e.entry.context_length ?? null,
            facts: e.facts,
            ...(e.entry.owned_by !== 'thinker' ? { group: e.entry.owned_by } : {}),
          })),
      ) as unknown as OpenAiModelList;
    }
    if (isAnthropicCaller(req) && req.method === 'GET' && !req.params?.id) {
      return toAnthropicModelList(entries) as unknown as OpenAiModelList;
    }
    return {
      object: 'list',
      data: entries.map((e) => e.entry),
    };
  }

  /**
   * The harness's spend in the current calendar month, in the shape Codex
   * reads from a gateway's `usage_url` and shows in `/status`.
   */
  @Get('usage/me')
  async usageMe(@Req() req: Request & { ingestionContext: IngestionContext }) {
    const { tenantId, agentName } = req.ingestionContext;
    const now = new Date();
    const month = this.limitCheck
      ? await this.limitCheck.monthlyCost(tenantId, agentName)
      : {
          used: 0,
          limit: null,
          periodStart: new Date(now.getFullYear(), now.getMonth(), 1),
          periodEnd: new Date(now.getFullYear(), now.getMonth() + 1, 1),
        };
    const usd = (amount: number) => ({ amount: Math.max(0, amount).toFixed(4), unit: 'usd' });
    return {
      reached: month.limit !== null && month.used >= month.limit,
      usage_periods: [
        {
          period: 'month',
          period_start: Math.floor(month.periodStart.getTime() / 1000),
          period_end: Math.floor(month.periodEnd.getTime() / 1000),
          current_usage_amount: usd(month.used),
          effective_usage_limit: month.limit !== null ? usd(month.limit) : null,
        },
      ],
    };
  }

  /**
   * Codex reads a provider's limits from `x-<id>-primary-*` headers of every
   * `/responses` answer: the harness's two most consumed hard limits go out
   * as the `thinker` family. Best effort; never fails the request.
   */
  private async setLimitHeaders(
    req: Request & { ingestionContext: IngestionContext },
    res: ExpressResponse,
  ): Promise<void> {
    if (!this.limitCheck || typeof req.headers['originator'] !== 'string') return;
    try {
      const { tenantId, agentName } = req.ingestionContext;
      const windows = await this.limitCheck.limitWindows(tenantId, agentName);
      windows.slice(0, 2).forEach((w, i) => {
        if (!(w.threshold > 0)) return;
        const slot = i === 0 ? 'primary' : 'secondary';
        const percent = Math.round((w.actual / w.threshold) * 1000) / 10;
        res.setHeader(`x-thinker-${slot}-used-percent`, String(percent));
        res.setHeader(`x-thinker-${slot}-window-minutes`, String(limitWindowMinutes(w.period)));
        res.setHeader(`x-thinker-${slot}-reset-at`, String(Math.floor(w.resetAt.getTime() / 1000)));
      });
      if (windows.length > 0) res.setHeader('x-thinker-limit-name', 'Thinker');
    } catch {
      // Status headers are informational.
    }
  }

  /**
   * Every `/v1/models` entry, with what the Anthropic shape needs besides the
   * OpenAI one. Real models publish what the param catalog, models.dev and
   * discovery know about them (output limit, supported params, effort
   * levels); `auto` and the virtual models publish only what every route they
   * can reach shares, and nothing when one of those routes is unknown.
   */
  private async modelEntries(
    req: Request & { ingestionContext: IngestionContext },
    flags: { capabilities: boolean; cost: boolean; routeMetadata: boolean },
  ): Promise<ModelListEntry[]> {
    const { tenantId, agentId } = req.ingestionContext;
    // One catalog snapshot per request: the real models and every
    // context_length below are judged from it (ADR 0004, section 7).
    const models = await this.modelDiscovery.getModelsForAgent(tenantId, agentId);
    const routing: ModelListRouting = this.modelListRouting
      ? await this.modelListRouting.forAgent(agentId, tenantId, models)
      : { autoContextLength: null, virtuals: [] };

    // Same resolution as the dashboard's model picker, so agents and the
    // routing UI report identical capability facts.
    const { resolved, factsOf } = await resolveCatalogFacts(
      models,
      this.providerParamSpecs,
      this.modelsDevSync,
    );

    // The synthetic `auto` route and the agent's virtual models never carry
    // capabilities, cost or route metadata: they resolve to a different
    // concrete model per request (availability, fallbacks). Their window and
    // the facts every reachable route shares are safe to publish.
    const routed = (
      id: string,
      contextLength: number | null,
      routes: readonly ModelRoute[] | undefined,
    ): ModelListEntry => {
      const shared = routedFacts(routes, models, factsOf);
      return {
        entry: {
          id,
          object: 'model',
          created: MODEL_CREATED_UNKNOWN,
          owned_by: 'thinker',
          ...(contextLength !== null ? { context_length: contextLength } : {}),
          ...openRouterFields(shared, contextLength),
        },
        displayName: id,
        facts: shared,
      };
    };
    const data: ModelListEntry[] = [
      routed('auto', routing.autoContextLength, routing.autoRoutes),
      ...routing.virtuals.map((v) => routed(v.name, v.context_length, v.routes)),
    ];
    for (const { id, model } of listedCatalogModels(models, routing)) {
      const entry: OpenAiModelObject = {
        id,
        object: 'model',
        created: MODEL_CREATED_UNKNOWN,
        // Custom providers own their models under the name the user gave
        // them, not the internal `custom:<uuid>` key.
        owned_by: model.providerName ?? model.provider,
      };
      // Every real model publishes its window (harness-hermes G3), judged from
      // the same snapshot as `auto`: a stand-in default is never published.
      const contextLength = publishedContextWindow(model, models);
      if (contextLength !== null) entry.context_length = contextLength;
      // Always typed, unlike chat models: a client must not offer it for chat.
      const chat = servesChat(model);
      if (!chat) {
        entry.architecture = {
          input_modalities: resolved.get(model)?.inputModalities ?? ['text'],
          output_modalities: model.outputModalities ?? [],
        };
      }
      Object.assign(entry, openRouterFields(factsOf(model), contextLength));
      if (flags.routeMetadata) {
        entry.provider_model_id = model.id;
        entry.auth_type = model.authType;
      }
      if (flags.capabilities) {
        const modelCapabilities = openAiModelCapabilities({ ...model, ...resolved.get(model) });
        if (modelCapabilities) entry.capabilities = modelCapabilities;
      }
      if (flags.cost) {
        const modelCost = openAiModelCost(model.inputPricePerToken, model.outputPricePerToken);
        if (modelCost) entry.cost = modelCost;
      }
      data.push({
        entry,
        displayName: model.displayName || id,
        facts: factsOf(model),
        ...(chat ? {} : { notChat: true }),
      });
    }
    return data;
  }

  /**
   * `GET /v1/models/{id}` (harness-anthropic-sdk G2): one entry of the list,
   * in Anthropic shape when the caller sends `anthropic-version`.
   */
  @Get('models/:id')
  async model(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
    @Param('id') id: string,
  ): Promise<void> {
    const entries = await this.modelEntries(req, {
      capabilities: false,
      cost: false,
      routeMetadata: false,
    });
    const found = entries.find((e) => e.entry.id === id);
    if (!found) {
      res.status(404).json(passthroughError(`Model "${id}" is not available for this agent.`, 404));
      return;
    }
    res.json(isAnthropicCaller(req) ? toAnthropicModel(found) : found.entry);
  }

  /**
   * `POST /v1/embeddings`: routed like rerank (virtual model or explicit
   * model, fallbacks, recorded with cost), translated for providers with
   * their own embedding shape (ADR 0016).
   */
  @Post('embeddings')
  async embeddings(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, embeddingsService, parseEmbeddingsRequest(req.body));
  }

  /**
   * `POST /v1/rerank` (Cohere/Jina shape, issue #768): routed by `model` like
   * chat (virtual model, then explicit model; never `auto`), recorded with
   * `api_mode = 'rerank'` and costed from the provider's usage.
   */
  @Post('rerank')
  async rerank(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    if (!this.rerankProxy) {
      res.status(404).json(passthroughError('Rerank is not available.', 404));
      return;
    }
    const { tenantId, agentId, agentName, userId } = req.ingestionContext;
    if (!isRateLimitChecked(req)) {
      this.rateLimiter.checkLimit(tenantId);
      this.rateLimiter.checkIpLimit(req.ip ?? '');
    }
    this.rateLimiter.acquireSlot(tenantId);
    const abort = passthroughAbort(res);
    try {
      const result = await this.rerankProxy.execute({
        tenantId,
        agentId,
        agentName,
        userId: userId ?? null,
        body: req.body,
        callerAttribution: classifyCaller(req.headers),
        signal: abort.signal,
      });
      if (res.writableEnded || res.destroyed) return;
      for (const [k, v] of Object.entries(result.headers)) res.setHeader(k, v);
      res.status(result.status).json(result.body);
    } finally {
      abort.dispose();
      this.rateLimiter.releaseSlot(tenantId);
    }
  }

  /**
   * Routed non-chat services: the model is resolved like `/v1/rerank` (a
   * virtual model of the agent, then the explicit model), with fallback, one
   * recorded request per call (`api_mode` = the service) and cost.
   */
  private async runService<R extends ServiceRequest>(
    req: Request & { ingestionContext: IngestionContext },
    res: ExpressResponse,
    def: ServiceDefinition<R>,
    parsed: ServiceParseResult<R>,
  ): Promise<void> {
    if (!this.serviceProxy) {
      res.status(404).json(passthroughError(`${def.label} is not available.`, 404));
      return;
    }
    if (!parsed.ok) {
      res.status(400).json(passthroughError(parsed.message, 400));
      return;
    }
    const { tenantId, agentId, agentName, userId } = req.ingestionContext;
    if (!isRateLimitChecked(req)) {
      this.rateLimiter.checkLimit(tenantId);
      this.rateLimiter.checkIpLimit(req.ip ?? '');
    }
    this.rateLimiter.acquireSlot(tenantId);
    const abort = passthroughAbort(res);
    try {
      await this.serviceProxy.execute(
        {
          tenantId,
          agentId,
          agentName,
          userId: userId ?? null,
          def,
          request: parsed.request,
          callerAttribution: classifyCaller(req.headers),
          signal: abort.signal,
        },
        res,
      );
    } finally {
      abort.dispose();
      this.rateLimiter.releaseSlot(tenantId);
    }
  }

  /**
   * `POST /v1/completions`: text completions and fill-in-the-middle, on
   * providers with a real route for them. Never emulated through chat.
   */
  @Post('completions')
  async completions(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, completionsService, parseCompletionsRequest(req.body));
  }

  /** `POST /v1/moderations` (OpenAI shape). */
  @Post('moderations')
  async moderations(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, moderationsService, parseModerationsRequest(req.body));
  }

  /** `POST /v1/ocr` (Mistral OCR shape). */
  @Post('ocr')
  async ocr(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, ocrService, parseOcrRequest(req.body));
  }

  /** `POST /v1/audio/translations` (multipart): speech to English text. */
  @Post('audio/translations')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }))
  async audioTranslations(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
    @UploadedFile() file?: UploadedAudio,
  ): Promise<void> {
    const fields = (req.body ?? {}) as Record<string, unknown>;
    await this.runService(
      req,
      res,
      audioTranslationsService,
      parseAudioFileRequest(fields, file, azureDeployment(req)),
    );
  }

  /**
   * `POST /v1/audio/transcriptions` (multipart): routed like embeddings; a
   * `stream=true` answer is relayed event by event (ADR 0016).
   */
  @Post('audio/transcriptions')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }))
  async transcriptions(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
    @UploadedFile() file?: UploadedAudio,
  ): Promise<void> {
    const fields = nativeFormFields(req, (req.body ?? {}) as Record<string, unknown>);
    // Multipart is parsed here, after the middleware that applies an Azure
    // deployment to JSON bodies.
    await this.runService(
      req,
      res,
      transcriptionsService,
      parseAudioFileRequest(fields, file, azureDeployment(req)),
    );
  }

  /** `POST /v1/audio/speech`: text to speech; the audio is relayed as it arrives. */
  @Post('audio/speech')
  async audioSpeech(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, speechService, parseSpeechRequest(req.body));
  }

  /** `POST /v1/images/generations`: text to image. */
  @Post('images/generations')
  async imageGenerations(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, imagesService, parseImageGenerationRequest(req.body));
  }

  /** `POST /v1/images/edits` (multipart): one or more source images and a prompt. */
  @Post('images/edits')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'image', maxCount: 16 },
        { name: 'image[]', maxCount: 16 },
        { name: 'mask', maxCount: 1 },
      ],
      { limits: { fileSize: 50 * 1024 * 1024 } },
    ),
  )
  async imageEdits(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
    @UploadedFiles()
    files?: { image?: UploadedImage[]; 'image[]'?: UploadedImage[]; mask?: UploadedImage[] },
  ): Promise<void> {
    const fields = (req.body ?? {}) as Record<string, unknown>;
    await this.runService(
      req,
      res,
      imagesService,
      parseImageEditRequest(
        fields,
        [...(files?.image ?? []), ...(files?.['image[]'] ?? [])],
        files?.mask?.[0],
        azureDeployment(req),
      ),
    );
  }

  /** `POST /v1/classify` (Jina shape): zero-shot classification. */
  @Post('classify')
  async classify(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, classifyService, parseClassifyRequest(req.body));
  }

  /** `POST /v1/search` (Perplexity shape): web search. */
  @Post('search')
  async search(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, searchService, parseSearchRequest(req.body));
  }

  /** `POST /v1/web/fetch`: the readable content of web pages. */
  @Post('web/fetch')
  async webFetch(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, webFetchService, parseWebFetchRequest(req.body));
  }

  /** `POST /v1/segment` (Jina shape): splits a text into chunks. */
  @Post('segment')
  async segment(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.runService(req, res, segmentService, parseSegmentRequest(req.body));
  }

  /**
   * `POST /v1/messages/count_tokens` (harness-anthropic-sdk G1): forwarded to
   * Anthropic when the model is a Claude the agent can reach, estimated for
   * everything else (`auto`, virtual models, other providers).
   */
  @Post('messages/count_tokens')
  @HttpCode(200)
  async countTokens(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    const body = (req.body ?? {}) as Record<string, unknown>;
    await this.countInputTokens(req, res, body, 'count_tokens', (count) => ({
      input_tokens: count,
    }));
  }

  /** Counts a prompt at its provider, or estimates it when that can't be done. */
  private async countInputTokens(
    req: ProxyRequest,
    res: ExpressResponse,
    body: Record<string, unknown>,
    kind: 'count_tokens' | 'input_tokens',
    answer: (count: number) => Record<string, unknown>,
  ): Promise<void> {
    const target = resolvePassthroughTarget(body.model);
    const defaultUrl = target ? passthroughUrl(target, kind) : null;
    const { agentId, tenantId } = req.ingestionContext;
    const credentials =
      target && defaultUrl
        ? await this.proxyService.resolvePassthroughCredentials(agentId, tenantId, target.provider)
        : null;
    const endpointKey = target ? resolveEndpointKey(target.provider) : null;
    if (
      !target ||
      !defaultUrl ||
      !credentials ||
      (credentials.authType === 'subscription' &&
        endpointKey &&
        resolveSubscriptionEndpointKey(endpointKey))
    ) {
      res.json(answer(estimateRequestTokens(body)));
      return;
    }
    const resolved = resolveProviderUrl(
      {
        provider: target.provider,
        authType: credentials.authType,
        region: credentials.providerRegion ?? null,
        urlOverrides: credentials.providerUrlOverrides ?? null,
        urlOverridesPrivate: credentials.providerUrlOverridesPrivate ?? null,
        baseUrl: credentials.providerBaseUrl ?? null,
        allowPrivate: credentials.providerBaseUrlAllowsPrivate,
      },
      kind === 'input_tokens' ? 'inference_responses' : 'inference',
    );
    const url = passthroughUrl(target, kind, resolved?.url) ?? defaultUrl;
    const upstreamBody = countTokensBody(body, target.model, kind);
    applyParamPolicy(upstreamBody, {
      endpointKey: target.provider,
      format: target.endpoint.format,
      model: target.model,
    });
    const abort = passthroughAbort(res);
    const requestId = randomUUID();
    const startedAt = Date.now();
    const scopedEgress = credentials.egressScope
      ? childScope(credentials.egressScope, { requestId })
      : undefined;
    const recordCall = (
      status: 'ok' | 'error' | 'cancelled',
      errorHttpStatus?: number | null,
      errorMessage?: string | null,
    ) => {
      if (!this.recorder?.recordPassthroughCall) return;
      const hops = scopedEgress?.hops ?? [];
      void this.recorder
        .recordPassthroughCall(req.ingestionContext, {
          requestId,
          kind,
          provider: target.provider,
          model: target.model,
          authType: credentials.authType,
          tenantProviderId: credentials.tenantProviderId ?? null,
          providerKeyLabel: credentials.keyLabel ?? null,
          status,
          durationMs: Date.now() - startedAt,
          errorHttpStatus: errorHttpStatus ?? null,
          errorMessage: errorMessage ?? null,
          egress: hops.length > 0 ? summarizeEgress(hops) : null,
          egressHops: hops.length > 0 ? hops : null,
        })
        .catch((recordErr) => {
          this.logger.warn(
            `Failed to record ${kind} passthrough call: ${
              recordErr instanceof Error ? recordErr.message : String(recordErr)
            }`,
          );
        });
    };
    try {
      const init: RequestInit = {
        method: 'POST',
        headers: {
          ...target.endpoint.buildHeaders(credentials.apiKey, credentials.authType),
          ...anthropicWorkspaceHeaders(
            target.provider,
            credentials.authType,
            credentials.providerRegion,
          ),
        },
        body: JSON.stringify(upstreamBody),
        signal: abort.signal,
      };
      const upstream = await runWithOutboundScope(scopedEgress, () =>
        resolved?.overridden ? fetchProviderUrl(resolved, init, url) : outboundFetch(url, init),
      );
      if (!upstream.ok) {
        recordCall('error', upstream.status, `Upstream ${kind} returned HTTP ${upstream.status}`);
        // An estimate beats a failed count: clients use it to plan compaction.
        res.json(answer(estimateRequestTokens(body)));
        return;
      }
      const responseText = await upstream.text();
      recordCall('ok');
      res.status(upstream.status).type('application/json').send(responseText);
    } catch (err) {
      recordCall(
        abort.signal.aborted ? 'cancelled' : 'error',
        null,
        err instanceof Error ? err.message : String(err),
      );
      if (!res.headersSent && !res.writableEnded) {
        res.json(answer(estimateRequestTokens(body)));
      }
    } finally {
      abort.dispose();
    }
  }

  @Post('chat/completions')
  async chatCompletions(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    if (req.body && typeof req.body === 'object') req.body = normalizeCursorChat(req.body);
    this.storeCompletion(req, res);
    await this.handleProxyRequest(req, res, 'chat_completions');
  }

  /** `POST /v1/extraction`: typed fields out of a text or images, answered by a chat model. */
  @Post('extraction')
  @HttpCode(200)
  async extraction(@Req() req: ProxyRequest, @Res() res: ExpressResponse): Promise<void> {
    const body = (req.body ?? {}) as Record<string, unknown>;
    let chat: Record<string, unknown>;
    try {
      chat = extractionToChat(body);
    } catch (err) {
      if (!(err instanceof ExtractionError)) throw err;
      res.status(400).json(passthroughError(err.message, 400));
      return;
    }
    let text = '';
    const answer = new DetachedResponse(req, {
      onHead: (status, headers) => {
        res.status(status);
        for (const [name, value] of Object.entries(headers)) {
          if (name.startsWith('x-') || name === 'retry-after') res.setHeader(name, value);
        }
      },
      onChunk: (chunk) => (text += chunk),
    });
    res.on('close', () => answer.cancel());
    const chatReq = detachedRequest(req, chat);
    if (isRateLimitChecked(req)) markRateLimitChecked(chatReq);
    await this.handleProxyRequest(chatReq, answer.asExpress(), 'chat_completions');
    if (res.writableEnded || res.destroyed) return;
    let completion: Record<string, unknown> | null = null;
    try {
      completion = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Not JSON: reported below as an unusable answer.
    }
    if (completion && res.statusCode >= 400) {
      res.json(completion);
      return;
    }
    const result = completion && extractionFromChat(body, completion);
    if (!result) {
      res
        .status(502)
        .json(passthroughError('The model did not answer with the requested fields.', 502));
      return;
    }
    res.json(result);
  }

  /** Keeps a `store: true` chat completion readable by id (ADR 0021). */
  private storeCompletion(
    req: Request & { ingestionContext: IngestionContext },
    res: ExpressResponse,
  ): void {
    const body = req.body as Record<string, unknown> | undefined;
    if (body?.store !== true || !this.stateStore) return;
    const owner = ownerOf(req);
    const { messages, metadata } = body;
    tapChatCompletion(res, (completion) => {
      void this.stateStore!.save(owner, {
        id: String(completion.id),
        kind: 'chat',
        status: 'completed',
        model: typeof completion.model === 'string' ? completion.model : null,
        metadata,
        input: Array.isArray(messages) ? (messages as Record<string, unknown>[]) : [],
        response: { ...completion, metadata: metadata ?? {} },
      });
    });
  }

  @Post('responses')
  async responses(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.setLimitHeaders(req, res);
    await this.runResponses(req, res);
  }

  /** A Responses request with the state it names resolved (ADR 0021). */
  async runResponses(
    req: ProxyRequest,
    res: ExpressResponse,
    memory?: ConnectionMemory,
  ): Promise<void> {
    const run = this.responsesRunner;
    await (this.responsesState?.handle(req, res, run, memory) ?? run(req, res));
  }

  private readonly responsesRunner = (req: ProxyRequest, res: ExpressResponse): Promise<void> =>
    this.handleProxyRequest(req, res, 'responses');

  /** `POST /v1/responses/compact`: a conversation in, its compacted form out. */
  @Post('responses/compact')
  async compactResponses(@Req() req: ProxyRequest, @Res() res: ExpressResponse): Promise<void> {
    if (!this.responsesState) {
      res.status(404).json(passthroughError('Compaction is not available.', 404));
      return;
    }
    await this.responsesState.compactRoute(req, res, this.responsesRunner);
  }

  /**
   * `POST /v1/responses/input_tokens`: counted by OpenAI when the model is one
   * of its own the agent can reach, estimated for everything else.
   */
  @Post('responses/input_tokens')
  @HttpCode(200)
  async responsesInputTokens(@Req() req: ProxyRequest, @Res() res: ExpressResponse): Promise<void> {
    const body = (await this.responsesState?.expand(req)) ?? (req.body as Record<string, unknown>);
    await this.countInputTokens(req, res, body, 'input_tokens', (count) => ({
      object: 'response.input_tokens',
      input_tokens: count,
    }));
  }

  /**
   * `POST /v1/async/<route>`: the request runs behind a job id and its answer
   * is read later (`GET /v1/async/<route>/<id>` or `x-thinker-webhook`).
   */
  @Post('async/*path')
  @UseGuards(ProxyRateLimitGuard)
  @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 100 * 1024 * 1024, files: 17 } }))
  asyncRequest(
    @Req() req: ProxyRequest,
    @Res() res: ExpressResponse,
    @Param('path') path: string[],
    @UploadedFiles() files?: Array<UploadedAudio & UploadedImage & { fieldname: string }>,
  ): void {
    const { tenantId } = req.ingestionContext;
    if (!isRateLimitChecked(req)) {
      this.rateLimiter.checkLimit(tenantId);
      this.rateLimiter.checkIpLimit(req.ip ?? '');
      markRateLimitChecked(req);
    }
    const route = path.join('/');
    const acceptsFiles =
      route === 'audio/transcriptions' ||
      route === 'audio/translations' ||
      route === 'images/edits';
    // Clear Multer's req.files on JSON-only routes so detachedRequest(req) never
    // retains uploaded buffers across the async job's lifetime.
    if (!acceptsFiles) {
      files = undefined;
      delete (req as { files?: unknown }).files;
    }
    const routes: Record<string, ProxyRunner> = {
      'chat/completions': (rq, rs) => this.chatCompletions(rq, rs),
      responses: (rq, rs) => this.runResponses(rq, rs),
      messages: (rq, rs) => this.messages(rq, rs),
      completions: (rq, rs) => this.completions(rq, rs),
      embeddings: (rq, rs) => this.embeddings(rq, rs),
      rerank: (rq, rs) => this.rerank(rq, rs),
      moderations: (rq, rs) => this.moderations(rq, rs),
      ocr: (rq, rs) => this.ocr(rq, rs),
      classify: (rq, rs) => this.classify(rq, rs),
      extraction: (rq, rs) => this.extraction(rq, rs),
      'audio/speech': (rq, rs) => this.audioSpeech(rq, rs),
      'audio/transcriptions': (rq, rs) =>
        this.transcriptions(
          rq,
          rs,
          (files ?? []).find((file) => file.fieldname === 'file'),
        ),
      'audio/translations': (rq, rs) =>
        this.audioTranslations(
          rq,
          rs,
          (files ?? []).find((file) => file.fieldname === 'file'),
        ),
      'images/generations': (rq, rs) => this.imageGenerations(rq, rs),
      'images/edits': (rq, rs) =>
        this.imageEdits(rq, rs, {
          image: (files ?? []).filter(
            (file) => file.fieldname === 'image' || file.fieldname === 'image[]',
          ),
          mask: (files ?? []).filter((file) => file.fieldname === 'mask'),
        }),
    };
    const run = Object.hasOwn(routes, route) ? routes[route] : undefined;
    if (!run || !this.asyncJobs) {
      res.status(404).json(passthroughError(`No async route for /v1/${route}.`, 404));
      return;
    }
    const uploadBytes = acceptsFiles
      ? (files ?? []).reduce((sum, f) => sum + (f.buffer?.length ?? 0), 0)
      : 0;
    this.asyncJobs.start(req, res, route, run, uploadBytes);
  }

  @Post('messages')
  async messages(
    @Req() req: Request & { ingestionContext: IngestionContext },
    @Res() res: ExpressResponse,
  ): Promise<void> {
    await this.handleProxyRequest(req, res, 'messages');
  }

  private async handleProxyRequest(
    req: Request & { ingestionContext: IngestionContext },
    res: ExpressResponse,
    apiMode: ProxyApiMode,
  ): Promise<void> {
    const { agentId, tenantId } = req.ingestionContext;
    const body = req.body as Record<string, unknown>;
    stripHarnessPrivateFields(body);
    const sessionScope = buildProxySessionScope(
      tenantId,
      agentId,
      detectHarnessSession(req.headers)?.id,
    );
    const { sessionKey } = sessionScope;
    const traceId = this.extractTraceId(req);
    const requestId = randomUUID();
    const { clientIp, source: clientIpSource, peerIp } = clientIpInfo(req);
    const callerAttribution = {
      ...classifyCaller(req.headers),
      clientIp,
      clientIpSource,
      peerIp,
      peerPort: req.socket?.remotePort,
    };
    const requestHeaders = recordedRequestHeaders(req);
    const isStream = body.stream === true;
    let routingBody = body;
    let headersSent = false;
    let slotAcquired = false;
    let currentMeta: RoutingMeta | undefined;
    let recordingEnabled = false;
    let currentAttempt: ProviderAttemptRef | undefined;
    let currentAttemptStart: ProviderAttemptStart | undefined;

    const startTime = Date.now();
    // Enforce per-tenant, per-IP, and concurrency limits BEFORE persisting a
    // pending Request row, attaching timeline persistence, or loading recording
    // config, so M201/M202/M203 bursts cannot amplify DB writes.
    try {
      if (!isRateLimitChecked(req)) {
        this.rateLimiter.checkLimit(tenantId);
        this.rateLimiter.checkIpLimit(req.ip ?? '');
      }
      this.rateLimiter.acquireSlot(tenantId);
      slotAcquired = true;
    } catch (err) {
      await this.handleProxyError(
        err,
        req,
        res,
        new AbortController(),
        false,
        requestId,
        traceId,
        callerAttribution,
        requestHeaders,
        apiMode,
        undefined,
        startTime,
      );
      return;
    }

    let live: ReturnType<LiveSessionHubService['openRequest']> | null = null;
    try {
      const timelineAttempts: TimelineAttempt[] = [];
      const timelineRouting: { limitSkippedModels?: string[] } = {};
      // Kick off the pending Request write in parallel with routing so it does
      // not add a DB round-trip before the first token. Every child/terminal
      // writer chains on `pendingRequestWrite` to keep parent -> attempt order.
      const pendingRequestWrite: Promise<void> = this.recorder
        .recordPendingRequest(req.ingestionContext, {
          requestId,
          timestamp: new Date(startTime).toISOString(),
          traceId,
          sessionKey,
          requestedModel: this.extractRequestedModel(body),
          callerAttribution,
          requestHeaders,
          apiMode,
        })
        .catch((e) => {
          this.logger.warn(`Failed to record pending Request: ${e}`);
        });

      const saveTimeline = this.trackTimeline(
        req,
        res,
        requestId,
        tenantId,
        startTime,
        timelineAttempts,
        timelineRouting,
        pendingRequestWrite,
      );
      const clientAbort = new AbortController();
      res.once('close', () => {
        clientAbort.abort();
        saveTimeline();
      });

      if (this.recordingConfig && this.attemptRecording) {
        try {
          recordingEnabled =
            this.attemptRecording.available &&
            (await this.recordingConfig.isRecording(req.ingestionContext.agentId));
        } catch (e) {
          recordingEnabled = false;
          this.logger.warn(`Failed to resolve attempt recording config: ${e}`);
        }
      }

      // Live session window: only requests that name a harness session get a
      // capture; without one every `live?.` call below is a no-op.
      live =
        this.liveSessions?.openRequest({
          tenantId,
          agentName: req.ingestionContext.agentName ?? null,
          headers: req.headers,
          requestId,
          apiMode,
          body,
          recording: recordingEnabled,
        }) ?? null;

      let attemptSequence = 0;
      // Every attempt that inserted a pending row, so a caller disconnect can
      // finish the ones no terminal writer will reach.
      const startedAttempts: ProviderAttemptRef[] = [];
      const startProviderAttempt: StartProviderAttempt = (start) => {
        const startedAtMs = Date.now();
        const attempt: ProviderAttemptRef = {
          id: randomUUID(),
          attemptNumber: ++attemptSequence,
          startedAtMs,
          startedAt: new Date(startedAtMs).toISOString(),
          pendingWrite: Promise.resolve(false),
        };
        currentAttempt = attempt;
        currentAttemptStart = start;
        timelineAttempts.push({ ref: attempt, start });
        live?.attemptStarted(attempt, start);
        // Cooldown skips still need a unique position in the routing chain, but
        // must not look like an in-flight provider call or trigger provider-call
        // accounting before their terminal policy row is written.
        if (start.providerCallStarted === false) return attempt;

        let recordingFinished = false;
        // The request half is stored as soon as it is known, so the dashboard
        // shows the request while the provider is still answering. The final
        // save waits for it, so the complete recording always lands last.
        let requestSaved: Promise<void> = Promise.resolve();
        attempt.startRecording = ({ requestBody, wireFormat }) => {
          if (!recordingEnabled || !this.attemptRecording || attempt.recordingCapture) {
            return;
          }
          const capture = createAttemptRecordingCapture(requestBody, wireFormat);
          attempt.recordingCapture = capture;
          const recordingService = this.attemptRecording;
          requestSaved = attempt.pendingWrite
            .catch(() => false)
            .then(async (written) => {
              if (!written || recordingFinished) return;
              await recordingService.save(
                tenantId,
                requestId,
                attempt.id,
                capture.buildRecording(),
              );
            })
            .catch((e) => this.logger.warn(`Failed to save Provider Attempt request: ${e}`));
        };
        attempt.finishRecording = async (response) => {
          if (recordingFinished) return;
          const capture = attempt.recordingCapture;
          if (!capture || !this.attemptRecording) return;
          if (response?.type === 'stream') {
            capture.setRaw(response.raw_sse ?? '');
          } else if (response?.type === 'json') {
            capture.setJson(response.body);
          }
          recordingFinished = true;
          await requestSaved;
          if (!(await attempt.pendingWrite.catch(() => false))) return;
          await this.attemptRecording
            .save(tenantId, requestId, attempt.id, capture.buildRecording())
            .catch((e) => this.logger.warn(`Failed to finish Provider Attempt recording: ${e}`));
        };
        if (live) {
          const activeLive = live;
          const startRecording = attempt.startRecording;
          attempt.startRecording = (recording) => {
            activeLive.attemptRequest(attempt, recording);
            startRecording(recording);
          };
          const finishRecording = attempt.finishRecording;
          attempt.finishRecording = (response) => {
            activeLive.attemptResponse(attempt, response);
            return finishRecording(response);
          };
        }
        attempt.pendingWrite = pendingRequestWrite.then(() =>
          this.recorder
            .recordPendingProviderAttempt(req.ingestionContext, requestId, attempt, start)
            .catch((e) => {
              this.logger.warn(`Failed to record pending Provider Attempt: ${e}`);
              return false;
            }),
        );
        startedAttempts.push(attempt);
        attempt.completeFailure = ({ status, errorBody, superseded }) =>
          this.recorder
            .completePendingProviderFailure(attempt, status, errorBody, superseded)
            .catch((e) => this.logger.warn(`Failed to complete Provider Attempt: ${e}`));
        return attempt;
      };

      try {
        routingBody = redactInlineImageDataUrls(body);
        const { forward, meta, failedFallbacks } = await this.proxyService.proxyRequest({
          agentId: req.ingestionContext.agentId,
          tenantId,
          // Attribution only — the recorder writes it to agent_messages.user_id.
          userId: req.ingestionContext.userId,
          body,
          routingBody,
          sessionKey,
          sessionCacheKey: sessionScope.cacheKey,
          providerCacheKey: sessionScope.providerCacheKey,
          agentName: req.ingestionContext.agentName,
          signal: clientAbort.signal,
          headers: req.headers,
          apiMode,
          startProviderAttempt,
        });
        currentMeta = meta;
        timelineRouting.limitSkippedModels = meta.limit_skipped_models;

        this.trackFirstProxyRequest(tenantId);

        const metaHeaders = buildMetaHeaders(meta);
        const adjustedHeader = paramsAdjustedHeader(forward.attempt?.paramAdjustments);
        if (adjustedHeader) metaHeaders['X-Thinker-Params-Adjusted'] = adjustedHeader;
        const droppedHeader = droppedToolsHeader(forward.attempt?.droppedTools);
        if (droppedHeader) metaHeaders['X-Thinker-Dropped-Tools'] = droppedHeader;
        const providerResponse = forward.response;
        const responseCapture = live
          ? live.responseCapture(forward.attempt, forward.attempt?.recordingCapture)
          : forward.attempt?.recordingCapture;

        // A routing stub (no key, no model, model unavailable, usage limit) is a
        // 200 assistant message only for chat UIs. Tools and pipelines get the
        // real status so the error text is never taken for the model's answer.
        if (meta.thinker_error_code && !isChatRenderingClient(req)) {
          await providerResponse.body?.cancel().catch(() => undefined);
          const httpStatus = sendThinkerStubError(
            res,
            meta.thinker_error_code,
            meta.thinker_error_message ?? formatThinkerError(meta.thinker_error_code),
            apiMode as 'chat_completions' | 'responses' | 'messages',
            metaHeaders,
          );
          headersSent = true;
          await pendingRequestWrite;
          this.recordThinkerStub(
            req,
            meta,
            requestId,
            traceId,
            sessionKey,
            callerAttribution,
            requestHeaders,
            Date.now() - startTime,
            apiMode,
            httpStatus,
          );
          return;
        }

        if (!providerResponse.ok) {
          const errorBody = await providerResponse.text();
          await forward.attempt?.finishRecording?.(recordingResponseFromText(errorBody));
          live?.failed(forward.attempt ?? meta.attempt, providerResponse.status, errorBody);
          await pendingRequestWrite;
          await handleProviderError(
            res,
            req.ingestionContext,
            meta,
            metaHeaders,
            providerResponse.status,
            errorBody,
            failedFallbacks,
            this.recorder,
            traceId,
            callerAttribution,
            requestHeaders,
            requestId,
            Date.now() - startTime,
            apiMode,
          );
          return;
        }

        if (meta.fallbackFromModel) await pendingRequestWrite;
        const fallbackSuccessTs = recordFallbackFailures(
          req.ingestionContext,
          meta,
          failedFallbacks,
          this.recorder,
          callerAttribution,
          requestHeaders,
          requestId,
        );

        let streamUsage = null;

        const shouldStreamResponse = isStream || meta.response_mode === 'stream';

        if (shouldStreamResponse && providerResponse.body) {
          headersSent = true;
          streamUsage = await handleStreamResponse(
            res,
            forward,
            meta,
            metaHeaders,
            this.providerClient,
            this.signatureCache,
            sessionScope.cacheKey,
            this.thinkingCache,
            apiMode,
            this.reasoningCache,
            responseCapture,
          ).catch((err: unknown) => {
            // A stream that fails after the 200 must not keep its session pinned.
            if (err instanceof StreamFailure) forward.onStreamFailure?.();
            throw err;
          });
        } else {
          streamUsage = await handleNonStreamResponse(
            res,
            forward,
            meta,
            metaHeaders,
            this.providerClient,
            this.signatureCache,
            sessionScope.cacheKey,
            this.thinkingCache,
            apiMode,
            this.reasoningCache,
            responseCapture,
          );
        }

        await forward.attempt?.finishRecording?.();
        if (live && !meta.thinker_error_code) {
          const ref = meta.attempt ?? forward.attempt;
          const start = timelineAttempts.find((t) => t.ref === ref)?.start;
          live.completed(
            ref,
            streamUsage,
            ref && start && streamUsage
              ? this.recorder.estimateAttemptCost(
                  req.ingestionContext,
                  start,
                  streamUsage,
                  ref.startedAt,
                )
              : null,
          );
        }

        // A friendly stub (no provider key, no providers, usage limit) leaves the
        // proxy as an HTTP 200 assistant message, so it lands here — but it is a
        // Thinker failure, not a completion. Record it as one.
        await pendingRequestWrite;
        if (meta.thinker_error_code) {
          this.recordThinkerStub(
            req,
            meta,
            requestId,
            traceId,
            sessionKey,
            callerAttribution,
            requestHeaders,
            Date.now() - startTime,
            apiMode,
          );
        } else {
          recordSuccess(
            req.ingestionContext,
            meta,
            streamUsage,
            fallbackSuccessTs,
            this.recorder,
            traceId,
            sessionKey,
            startTime,
            callerAttribution,
            requestHeaders,
            requestId,
            PRIMARY_ATTEMPT_NUMBER +
              (meta.fallbackFromModel ? (failedFallbacks?.length ?? 0) + 1 : 0),
            apiMode,
          );
        }
      } catch (err: unknown) {
        if (live) {
          const ref = currentMeta?.attempt ?? currentAttempt;
          if (clientAbort.signal.aborted) live.cancelled(ref, partialUsageOf(err));
          else live.failed(ref, this.errorStatusOf(err), this.extractErrorMessage(err));
        }
        await pendingRequestWrite;
        await this.handleProxyError(
          err,
          req,
          res,
          clientAbort,
          headersSent,
          requestId,
          traceId,
          callerAttribution,
          requestHeaders,
          apiMode,
          currentMeta,
          startTime,
          currentAttempt,
          currentAttemptStart,
        );
        await (currentMeta?.attempt ?? currentAttempt)?.finishRecording?.();
        if (clientAbort.signal.aborted) {
          // recordCancelledRequest completes only the last attempt. Earlier ones
          // (a failed primary, failed fallback hops) were
          // carried in the chain's local state, which the abort threw away. The
          // last one is included too: the pending guard makes it a no-op unless
          // recordCancelledRequest failed to write it.
          await this.recorder.cancelPendingProviderAttempts(startedAttempts);
        } else if (startedAttempts.length > 0 && this.recorder.failPendingProviderAttempts) {
          // Any attempt still `pending` after an unexpected exception must be
          // closed as `failed` so no orphan pending rows survive in the DB.
          await this.recorder.failPendingProviderAttempts(
            startedAttempts,
            this.errorStatusOf(err),
            this.extractErrorMessage(err),
          );
        }
      } finally {
        live?.close();
      }
    } finally {
      if (slotAcquired) this.rateLimiter.releaseSlot(tenantId);
    }
  }

  /** HTTP status a thrown proxy error reports (as handleProxyError reads it). */
  private errorStatusOf(err: unknown): number {
    return err instanceof StreamFailure
      ? err.status
      : err instanceof ResponsesSseError
        ? err.status
        : err instanceof HttpException
          ? err.getStatus()
          : 500;
  }

  /**
   * Collects the response-side marks (headers written, last byte flushed) and
   * returns the writer the close handler calls to store the whole Request
   * timeline. Writing at close means every provider mark is already final.
   */
  private trackTimeline(
    req: Request,
    res: ExpressResponse,
    requestId: string,
    tenantId: string,
    startTime: number,
    attempts: TimelineAttempt[],
    routing: { limitSkippedModels?: string[] } = {},
    pendingRequestWrite: Promise<void> = Promise.resolve(),
  ): () => void {
    let responseStartedAtMs: number | undefined;
    let responseCompletedAtMs: number | undefined;
    const writeHead = res.writeHead;
    if (typeof writeHead === 'function') {
      res.writeHead = function (this: ExpressResponse, ...args: unknown[]) {
        responseStartedAtMs ??= Date.now();
        return (writeHead as (...a: unknown[]) => ExpressResponse).apply(this, args);
      } as typeof res.writeHead;
    }
    res.once('finish', () => {
      responseCompletedAtMs = Date.now();
    });
    return () => {
      const timeline = buildRequestTimeline({
        receivedAtMs: requestReceivedAtMs(req, startTime),
        attempts,
        responseStartedAtMs,
        responseCompletedAtMs,
        limitSkippedModels: routing.limitSkippedModels,
      });
      void pendingRequestWrite
        .then(() => this.recorder.recordRequestTimeline(tenantId, requestId, timeline))
        .catch((e) => this.logger.warn(`Failed to record Request timeline: ${e}`));
    };
  }

  /**
   * Record the HTTP-200 friendly stub Thinker returned in place of a completion.
   * `meta.thinker_error_message` is the rendered `[🦚 Thinker M100] …` text the
   * caller actually saw — persisting it verbatim (rather than a generic
   * "Provider API key missing") is what makes the row debuggable.
   */
  private recordThinkerStub(
    req: Request & { ingestionContext: IngestionContext },
    meta: RoutingMeta,
    requestId: string,
    traceId: string | undefined,
    sessionKey: string | undefined,
    callerAttribution: ReturnType<typeof classifyCaller>,
    requestHeaders: ReturnType<typeof recordedRequestHeaders>,
    durationMs: number,
    apiMode: ProxyApiMode,
    httpStatus?: number,
  ): void {
    const code = meta.thinker_error_code;
    if (!code || !isRecordableThinkerCode(code)) return;
    this.recorder
      .recordThinkerBlockedRequest(req.ingestionContext, {
        requestId,
        ...(httpStatus ? { httpStatus } : {}),
        errorMessage: meta.thinker_error_message ?? formatThinkerError(code),
        errorCode: code,
        reason: THINKER_CODE_TO_REASON[code],
        model: this.extractRequestedModel(req.body as Record<string, unknown> | undefined),
        traceId,
        sessionKey,
        callerAttribution,
        requestHeaders,
        durationMs,
        apiMode,
        // Stubs carry no routing decision, but a stub raised for a virtual
        // model (M301, or a credential failure in its chain) names it.
        ...virtualModelRouting(meta),
      })
      .catch((e) => this.logger.warn(`Failed to record Thinker stub: ${e}`));
  }

  private async handleProxyError(
    err: unknown,
    req: Request & { ingestionContext: IngestionContext },
    res: ExpressResponse,
    clientAbort: AbortController,
    headersSent: boolean,
    requestId: string,
    traceId: string | undefined,
    callerAttribution: ReturnType<typeof classifyCaller>,
    requestHeaders: ReturnType<typeof recordedRequestHeaders>,
    apiMode: ProxyApiMode,
    meta?: RoutingMeta,
    startTime?: number,
    currentAttempt?: ProviderAttemptRef,
    currentAttemptStart?: ProviderAttemptStart,
  ): Promise<void> {
    const capture = (meta?.attempt ?? currentAttempt)?.recordingCapture;
    if (clientAbort.signal.aborted) {
      await this.recorder
        .recordCancelledRequest(req.ingestionContext, {
          requestId,
          attempt: meta?.attempt ?? currentAttempt,
          attemptStart: currentAttemptStart,
          requestDurationMs: startTime == null ? undefined : Date.now() - startTime,
          traceId,
          apiMode,
          usage: partialUsageOf(err),
        })
        .catch((e) => this.logger.warn(`Failed to record cancelled Request: ${e}`));
      if (!res.writableEnded) res.end();
      return;
    }

    const message = this.extractErrorMessage(err);
    if (err instanceof StreamFailure) {
      proxyMetrics.recordStreamFailure(err.reason);
    }
    const status =
      err instanceof StreamFailure
        ? err.status
        : err instanceof ResponsesSseError
          ? err.status
          : err instanceof HttpException
            ? err.getStatus()
            : 500;
    const providerErrorBody = err instanceof ResponsesSseError ? err.body : message;
    // `message` is the raw upstream body for a ResponsesSseError, so scrub it
    // before it reaches stdout (the recorded/returned copies already are).
    this.logger.error(`Proxy error: ${scrubSecrets(message)}`);

    // Who failed? A ThinkerError says so explicitly. Pre-response dead sockets
    // and timeouts become synthetic 503/504 responses in proxy-transport. A
    // socket that dies after streaming starts is thrown as StreamFailure.
    // Other non-HTTP throws are Thinker's own bugs (M500).
    //
    // An unrecordable ThinkerError (M001–M003, M005, M006) writes NOTHING: it has no
    // tenant to attribute, and falling through to recordProviderError would blame
    // the provider for someone presenting a bad key.
    if (err instanceof ThinkerError) {
      if (isRecordableThinkerCode(err.code)) {
        this.recordThinkerBlockedRequest(
          err,
          req,
          requestId,
          traceId,
          callerAttribution,
          requestHeaders,
          THINKER_CODE_TO_REASON[err.code],
          apiMode,
          status,
          err.code,
          startTime == null ? undefined : Date.now() - startTime,
          meta,
        );
      }
    } else if (
      !(err instanceof StreamFailure) &&
      !(err instanceof ResponsesSseError) &&
      !(err instanceof HttpException)
    ) {
      // A non-HTTP throw is Thinker's own bug, never a provider fault.
      this.recordThinkerBlockedRequest(
        err,
        req,
        requestId,
        traceId,
        callerAttribution,
        requestHeaders,
        THINKER_CODE_TO_REASON.M500,
        apiMode,
        status,
        'M500',
        startTime == null ? undefined : Date.now() - startTime,
        meta,
      );
    } else {
      this.recorder
        .recordProviderError(req.ingestionContext, status, providerErrorBody, {
          requestId,
          ...(meta
            ? {
                attempt: meta.attempt,
                attemptNumber: meta.attempt?.attemptNumber,
                skipAttempt: meta.providerCallStarted === false,
                model: meta.model,
                provider: meta.provider,
                tier: meta.tier,
                fallbackFromModel: meta.fallbackFromModel,
                fallbackIndex: meta.fallbackIndex,
                authType: meta.auth_type,
                reason: meta.reason,
                providerKeyLabel: meta.provider_key_label,
                tenantProviderId: meta.tenantProviderId,
                requestParams: meta.request_params,
                virtualModelId: meta.virtual_model_id,
                virtualModelName: meta.virtual_model_name,
              }
            : {}),
          traceId,
          callerAttribution,
          requestHeaders,
          requestDurationMs: startTime == null ? undefined : Date.now() - startTime,
          apiMode,
          // A stream that broke off after the provider reported usage was billed.
          usage: partialUsageOf(err),
        })
        .catch((e) => this.logger.warn(`Failed to record provider error: ${e}`));
    }

    if (headersSent) {
      if (!res.writableEnded) {
        if (err instanceof StreamFailure) {
          this.writeStreamError(res, apiMode, err, meta);
        } else {
          res.end();
        }
      }
      return;
    }

    if (err instanceof ResponsesSseError) {
      const responseBody = {
        error: buildOpenAiCompatibleError(
          err.status,
          err.body,
          meta ? { provider: meta.provider, model: meta.model } : {},
        ),
      };
      capture?.setJson(responseBody);
      res.status(err.status).json(responseBody);
      return;
    }

    // Rate limit errors stay as HTTP 429 so clients can backoff
    if (status === 429) {
      // Never return the exception response object itself: framework and
      // provider exceptions can carry stack traces or markup. Thinker's
      // rate-limit messages come from our static catalogue; provider failures
      // use a stable public message.
      const rateLimitMessage =
        err instanceof ThinkerError
          ? formatThinkerError(err.code)
          : 'Rate limited by upstream provider';
      const responseBody = {
        error: { message: rateLimitMessage, type: 'rate_limit_error' },
      };
      capture?.setJson(responseBody);
      res.status(429).json(responseBody);
      return;
    }

    const isStream = (req.body as Record<string, unknown>)?.stream === true;
    const lostState = err instanceof ThinkerError && err.code === 'M303';
    if (isChatRenderingClient(req) && !lostState) {
      const clientMessage = status >= 500 ? formatThinkerError('M500') : message;
      sendFriendlyResponse(res, clientMessage, isStream);
      return;
    }

    // Tool/monitor caller — surface the real HTTP status with a structured
    // envelope so CI pipelines can detect failures instead of treating the
    // friendly stub as success.
    const errorMessage =
      status >= 500 ? 'Thinker encountered an internal error. Try again shortly.' : message;
    const responseBody = {
      error: {
        message: errorMessage,
        type: status >= 500 ? 'server_error' : 'invalid_request_error',
        // What clients look for to resend the whole conversation instead.
        ...(lostState
          ? { code: 'previous_response_not_found', param: 'previous_response_id' }
          : {}),
      },
    };
    capture?.setJson(responseBody);
    res.status(status).json(responseBody);
  }

  private writeStreamError(
    res: ExpressResponse,
    apiMode: ProxyApiMode,
    streamError: StreamFailure,
    meta: RoutingMeta | undefined,
  ): void {
    const error = buildOpenAiCompatibleError(streamError.status, streamError.message, {
      source: 'provider',
      code: streamError.reason,
      provider: meta?.provider,
      model: meta?.model,
    });
    error.message = streamError.message;

    if (!res.headersSent) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
    }

    if (apiMode === 'messages') {
      res.write(
        `event: error\ndata: ${safeJsonStringify({
          type: 'error',
          error: { type: 'api_error', message: streamError.message },
        })}\n\n`,
      );
    } else if (apiMode === 'responses') {
      res.write(
        `event: error\ndata: ${safeJsonStringify({
          type: 'error',
          code: error.code ?? 'server_error',
          message: streamError.message,
          param: null,
          sequence_number: nextResponsesSequenceNumber(res),
        })}\n\n`,
      );
    } else {
      res.write(`data: ${safeJsonStringify({ error })}\n\ndata: [DONE]\n\n`);
    }
    res.end();
  }

  private extractTraceId(req: Request): string | undefined {
    const header = req.headers['traceparent'] as string | undefined;
    if (!header) return undefined;
    const parts = header.split('-');
    return parts.length >= 2 ? parts[1] : undefined;
  }

  private extractSessionKey(req: Request & { ingestionContext: IngestionContext }): string {
    return buildProxySessionScope(
      req.ingestionContext.tenantId,
      req.ingestionContext.agentId,
      detectHarnessSession(req.headers)?.id,
    ).sessionKey;
  }

  private extractRequestedModel(body: Record<string, unknown> | undefined): string | undefined {
    const model = body?.model;
    return typeof model === 'string' && model.length > 0 ? model : undefined;
  }

  private extractErrorMessage(err: unknown): string {
    if (err instanceof ResponsesSseError) return err.body;
    if (err instanceof HttpException) {
      const response = err.getResponse();
      if (typeof response === 'string') return response;
      if (response && typeof response === 'object') {
        const record = response as Record<string, unknown>;
        const message = record.message;
        if (typeof message === 'string') return message;
        if (Array.isArray(message)) return message.filter((m) => typeof m === 'string').join(', ');
        const error = record.error;
        if (typeof error === 'string') return error;
        if (error && typeof error === 'object') {
          const nested = (error as Record<string, unknown>).message;
          if (typeof nested === 'string') return nested;
        }
        const code = record.code;
        if (typeof code === 'string') return code;
      }
    }
    return err instanceof Error ? err.message : String(err);
  }

  private recordThinkerBlockedRequest(
    err: unknown,
    req: Request & { ingestionContext: IngestionContext },
    requestId: string,
    traceId: string | undefined,
    callerAttribution: ReturnType<typeof classifyCaller>,
    requestHeaders: ReturnType<typeof recordedRequestHeaders>,
    reason: ThinkerBlockedRequestReason,
    apiMode: ProxyApiMode,
    httpStatus?: number,
    errorCode?: ThinkerErrorCode,
    durationMs?: number,
    meta?: RoutingMeta,
  ): void {
    const body = req.body as Record<string, unknown> | undefined;
    this.recorder
      .recordThinkerBlockedRequest(req.ingestionContext, {
        requestId,
        httpStatus: httpStatus ?? (err instanceof HttpException ? err.getStatus() : 500),
        // The raw internal message, not the friendly M500 text the caller saw —
        // the dashboard row is where you go to find out what actually broke.
        errorMessage: this.extractErrorMessage(err),
        errorCode,
        reason,
        model: this.extractRequestedModel(body),
        traceId,
        sessionKey: this.extractSessionKey(req),
        callerAttribution,
        requestHeaders,
        durationMs,
        apiMode,
        // A friendly stub's meta is a placeholder (provider 'thinker', tier
        // 'default'), not a routing decision, so only a real route stamps tiers.
        // The virtual model the caller named is real either way.
        ...(meta && meta.provider !== 'thinker'
          ? {
              routing: {
                tier: meta.tier,
                virtualModelId: meta.virtual_model_id,
                virtualModelName: meta.virtual_model_name,
              },
            }
          : virtualModelRouting(meta)),
      })
      .catch((e) => this.logger.warn(`Failed to record Thinker-blocked request: ${e}`));
  }

  private trackFirstProxyRequest(tenantId: string): void {
    const now = Date.now();
    if (this.seenTenants.has(tenantId)) return;
    this.evictExpiredTenants(now);
    if (this.seenTenants.size >= MAX_SEEN_TENANTS) {
      const oldest = this.seenTenants.keys().next().value as string;
      this.seenTenants.delete(oldest);
    }
    this.seenTenants.set(tenantId, now);
  }

  private evictExpiredTenants(now: number): void {
    for (const [key, timestamp] of this.seenTenants) {
      if (now - timestamp > SEEN_TENANT_TTL_MS) {
        this.seenTenants.delete(key);
      } else {
        break;
      }
    }
  }
}
