import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { Repository } from 'typeorm';
import {
  CANCELLED_STATUS,
  FAILED_STATUS,
  PENDING_STATUS,
  SUCCESS_STATUS,
  getDecisionProviderEligibility,
  inferProviderFromModel,
  isDecisionEmulationVetoed,
  type AuthType,
  type DecisionAttemptMetadata,
  type DecisionCapabilities,
  type DecisionEscalationPolicy,
  type DecisionWireFormat,
  type ModelRoute,
} from 'thinker-shared';
import { AgentMessage } from '../../entities/agent-message.entity';
import { CustomProvider } from '../../entities/custom-provider.entity';
import { ThinkerRequest } from '../../entities/request.entity';
import type { VirtualModel } from '../../entities/virtual-model.entity';
import { VirtualModelService } from '../virtual-models/virtual-model.service';
import { toSqlTimestamp } from '../../common/utils/postgres-sql';
import { allowsPrivateDestination } from '../../common/utils/private-url-policy';
import { validatePublicUrl } from '../../common/utils/url-validation';
import {
  childScope,
  type EgressHop,
  isProviderProxyFailedError,
  outboundFetch,
  type OutboundScope,
  runWithOutboundScope,
  summarizeEgress,
} from '../../common/outbound/outbound-proxy';
import { ProxyEgressService } from '../../proxy-servers/proxy-egress.service';
import { authorizeCloudRequest } from '../cloud-credentials/authorize-request';
import { CloudCredentialError } from '../cloud-credentials/cloud-credentials';
import { PROVIDER_PROXY_FAILED_MESSAGE } from '../proxy/proxy-error-sanitizer';
import { PROVIDER_PROXY_FAILED_CODE } from '../proxy/proxy-transport';
import { ModelDiscoveryService } from '../../model-discovery/model-discovery.service';
import {
  isDecisionOnlyModel,
  supportsDecisionModality,
} from '../../model-discovery/model-capabilities';
import { ModelPricingCacheService } from '../../model-prices/model-pricing-cache.service';
import { LimitCheckService } from '../../notifications/services/limit-check.service';
import {
  ProviderKeyService,
  SYNTHETIC_OLLAMA_PROVIDER_ID,
} from '../routing-core/provider-key.service';
import {
  customAuthHeaders,
  PROVIDER_ENDPOINTS,
  resolveDecisionEndpoint,
  resolveEndpointKey,
  type DecisionProviderEndpoint,
} from '../proxy/provider-endpoints';
import { applyParamPolicy } from '../proxy/param-policy';
import { resolveSubscriptionEndpointKey } from '../proxy/provider-hooks';
import { openAiModelId } from '../routing-core/public-model-id';
import { normalizeTypeSafeModelSlug, stripModelPrefix } from '../proxy/model-prefix';
import type { CallerAttribution } from '../proxy/caller-classifier';
import type { ProxyApiMode } from '../proxy/proxy-types';
import { matchDecisionCapabilities } from './decision-capability-matcher';
import {
  classifyUpstreamDecisionError,
  DecisionHttpError,
  formatDecisionErrorResponse,
  isBedrockUnknownOperationBody,
} from './decision-error-mapper';
import type {
  DecisionIngressDialect,
  DecisionIrRequest,
  DecisionIrResponse,
  DecisionIrUsage,
} from './decision-ir.types';
import {
  parseSystemOneResponse,
  serializeSystemOneRequest,
  serializeSystemOneResponse,
} from './decision-dialects/systemone.codec';
import {
  parseOpenAiDecisionsResponse,
  serializeOpenAiDecisionsRequest,
  serializeOpenAiDecisionsResponse,
} from './decision-dialects/openai-decisions.codec';
import {
  parseGeminiDecisionsResponse,
  serializeGeminiDecisionsRequest,
} from './decision-dialects/gemini-decisions.codec';
import { serializeVercelEvaluateResponse } from './decision-dialects/vercel-evaluate.codec';
import {
  assertEmulationAllowed,
  buildEmulationChatBody,
  type EmulationWireFormat,
  parseEmulatedChatResponse,
} from './emulation/llm-decision-emulator';
import { evaluateEscalationPolicy } from './escalation-policy';
import { getProviderDecisionCapabilities } from './local-decision-profiles';
import { formatThinkerError } from '../../common/errors/error-codes';

export interface DecisionExecutionInput {
  requestId: string;
  tenantId: string;
  agentId: string;
  agentName: string;
  userId: string | null;
  ir: DecisionIrRequest;
  callerAttribution?: CallerAttribution | null;
  signal?: AbortSignal;
}

export interface DecisionExecutionOutput {
  requestId: string;
  status: number;
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

interface CandidateRoute {
  provider: string;
  authType: AuthType;
  model: string;
  keyLabel?: string | null;
  emulation?: boolean;
  customProvider?: CustomProvider;
}

const DEFAULT_HOSTED_DECISION_TIMEOUT_MS = 3_000;
export const DEFAULT_EMULATED_DECISION_TIMEOUT_MS = 30_000;
const MAX_INTERNAL_RETRIES = 1;

function emptyUsage(): DecisionIrUsage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cachedTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
  };
}

function addUsage(acc: DecisionIrUsage, next: DecisionIrUsage): void {
  acc.inputTokens += next.inputTokens;
  acc.outputTokens += next.outputTokens;
  acc.cachedTokens = (acc.cachedTokens ?? 0) + (next.cachedTokens ?? 0);
  acc.cacheWriteTokens = (acc.cacheWriteTokens ?? 0) + (next.cacheWriteTokens ?? 0);
  acc.reasoningTokens = (acc.reasoningTokens ?? 0) + (next.reasoningTokens ?? 0);
  acc.totalTokens += next.totalTokens;
  if (typeof next.reportedCostUsd === 'number' && Number.isFinite(next.reportedCostUsd)) {
    acc.reportedCostUsd = (acc.reportedCostUsd ?? 0) + next.reportedCostUsd;
  }
}

/** The server's own name of a custom provider model (`custom:<uuid>/<name>` → `<name>`). */
function rawCustomModel(provider: string, model: string): string {
  return model.startsWith(`${provider}/`) ? model.slice(provider.length + 1) : model;
}

/** A registered local server serves decisions per model: the others need emulation. */
function localEmulation(server: CustomProvider, model: string): { emulation?: boolean } {
  if (!server.local_type || server.decision_api_format) return {};
  const name = rawCustomModel(`custom:${server.id}`, model);
  const entry = server.models?.find((m) => m.model_name === name);
  return { emulation: !entry?.output_modalities?.includes('decisions') };
}

/** A custom provider's key travels in these calls: same checks as the chat proxy. */
async function assertCustomUrlAllowed(url: string, allowPrivate: boolean): Promise<void> {
  try {
    await validatePublicUrl(url, { allowPrivate });
  } catch (err) {
    throw new DecisionHttpError({
      status: 400,
      detail: `Refusing to forward to disallowed URL: ${(err as Error).message}`,
      code: 'invalid_request',
      noCooldown: true,
    });
  }
}

function dialectToApiMode(dialect: DecisionIngressDialect): ProxyApiMode {
  if (dialect === 'openai_decisions') return 'decisions';
  if (dialect === 'vercel_evaluate') return 'evaluate';
  return 'systemone';
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: string };
  return e.name === 'AbortError' || e.code === 'ABORT_ERR';
}

function roundCost10(cost: number): number {
  return Math.round(cost * 1e10) / 1e10;
}

@Injectable()
export class DecisionProxyService {
  private readonly logger = new Logger(DecisionProxyService.name);

  constructor(
    @InjectRepository(ThinkerRequest)
    private readonly requestRepo: Repository<ThinkerRequest>,
    @InjectRepository(AgentMessage)
    private readonly messageRepo: Repository<AgentMessage>,
    private readonly virtualModelService: VirtualModelService,
    @InjectRepository(CustomProvider)
    private readonly customProviderRepo: Repository<CustomProvider>,
    private readonly providerKeyService: ProviderKeyService,
    private readonly modelDiscovery: ModelDiscoveryService,
    private readonly pricingCache: ModelPricingCacheService,
    @Optional()
    private readonly limitCheck?: LimitCheckService,
    @Optional()
    private readonly egress?: ProxyEgressService,
  ) {}

  async execute(input: DecisionExecutionInput): Promise<DecisionExecutionOutput> {
    const startedAtMs = Date.now();
    const startedAtIso = toSqlTimestamp(new Date(startedAtMs));
    const apiMode = dialectToApiMode(input.ir.ingressDialect);
    const requestId = input.requestId || randomUUID();

    // 1. Open ThinkerRequest in `pending`
    await this.requestRepo.save(
      this.requestRepo.create({
        id: requestId,
        tenant_id: input.tenantId,
        agent_id: input.agentId,
        user_id: input.userId,
        agent_name: input.agentName,
        timestamp: startedAtIso,
        duration_ms: null,
        status: PENDING_STATUS,
        requested_model: input.ir.requestedModel,
        api_mode: apiMode,
        caller_attribution: input.callerAttribution ?? null,
      }),
    );

    const activeAttemptIds: string[] = [];
    const onAbort = () => {
      void this.markCancelled(requestId, activeAttemptIds, startedAtMs);
    };
    input.signal?.addEventListener('abort', onAbort, { once: true });

    try {
      // 2. Enforce usage limits (#589: decisions count toward token & cost limits)
      if (this.limitCheck) {
        const exceeded = await this.limitCheck.checkLimits(input.tenantId, input.agentName);
        if (exceeded) {
          throw new DecisionHttpError({
            status: 429,
            detail: formatThinkerError('M200', {
              metric: exceeded.metricType,
              used: exceeded.actual,
              threshold: exceeded.threshold,
              period: exceeded.period,
              dashboardUrl: '/limits',
            }),
            code: 'M200',
            retryAfterSec: 60,
            noFallback: true,
            thinkerReason: 'limit_exceeded',
          });
        }
      }

      // 3. Resolve candidate route chain + virtual model settings
      const { candidates, virtualModel, emulationAllowed, escalationPolicy } =
        await this.resolveCandidates(input);

      if (candidates.length === 0) {
        throw new DecisionHttpError({
          status: 404,
          detail: formatThinkerError('M302', {
            model: input.ir.requestedModel,
            dashboardUrl: '/providers',
          }),
          code: 'M302',
          noFallback: true,
          thinkerReason: 'model_not_available',
        });
      }

      // 4. Execute stage 1 with fallback on transient/upstream errors
      let attemptNumber = 0;
      let stage1Resp: DecisionIrResponse | null = null;
      let stage1Route: CandidateRoute | null = null;
      let stage1CostUsd: number | null = null;
      let lastError: DecisionHttpError | null = null;
      let fallbackFromModel: string | null = null;
      const failedAttemptIds: string[] = [];

      for (const candidate of candidates) {
        if (input.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        attemptNumber += 1;
        const attemptId = randomUUID();
        activeAttemptIds.push(attemptId);

        const attemptResult = await this.executeSingleAttempt({
          attemptId,
          attemptNumber,
          requestId,
          input,
          candidate,
          virtualModel,
          emulationAllowed,
          fallbackFromModel,
          escalationStage: 1,
        });

        const idx = activeAttemptIds.indexOf(attemptId);
        if (idx >= 0) activeAttemptIds.splice(idx, 1);

        if (attemptResult.ok) {
          stage1Resp = attemptResult.response;
          stage1Route = candidate;
          stage1CostUsd = attemptResult.costUsd;
          // Mark earlier failed attempts as superseded
          if (failedAttemptIds.length > 0) {
            await this.markAttemptsSuperseded(failedAttemptIds);
          }
          break;
        }

        lastError = attemptResult.error;
        failedAttemptIds.push(attemptId);
        fallbackFromModel = candidate.model;

        // Validation / capacity / noFallback errors stop immediately
        if (attemptResult.error.noFallback) {
          break;
        }
      }

      if (!stage1Resp || !stage1Route) {
        throw (
          lastError ??
          new DecisionHttpError({
            status: 502,
            detail: 'All decision routes failed.',
            code: 'all_routes_failed',
          })
        );
      }

      // 5. Optional Stage-2 uncertainty escalation (max 2 stages; both billed!)
      let finalResp = stage1Resp;
      let finalRoute = stage1Route;
      let totalCostUsd = stage1CostUsd ?? 0;
      const responseHeaders: Record<string, string> = {
        'x-typesafe-request-id': requestId,
      };

      const effectiveEscalation = input.ir.escalationPolicy ?? escalationPolicy;
      const escalationEval = evaluateEscalationPolicy(effectiveEscalation, stage1Resp.answers);
      if (escalationEval.triggered && effectiveEscalation?.targetModel) {
        const stage2Target = await this.resolveStage2Route(input, effectiveEscalation);
        if (stage2Target) {
          attemptNumber += 1;
          const stage2AttemptId = randomUUID();
          activeAttemptIds.push(stage2AttemptId);

          const stage2Result = await this.executeSingleAttempt({
            attemptId: stage2AttemptId,
            attemptNumber,
            requestId,
            input,
            candidate: stage2Target,
            virtualModel,
            emulationAllowed: emulationAllowed || effectiveEscalation.allowEmulation === true,
            fallbackFromModel: null, // Uncertainty escalation is NOT a failure fallback
            escalationStage: 2,
            escalationRule: escalationEval.rule,
            triggeringQuestions: escalationEval.triggeringQuestions,
          });

          const idx = activeAttemptIds.indexOf(stage2AttemptId);
          if (idx >= 0) activeAttemptIds.splice(idx, 1);

          if (stage2Result.ok) {
            finalResp = stage2Result.response;
            finalRoute = stage2Target;
            totalCostUsd = roundCost10(totalCostUsd + (stage2Result.costUsd ?? 0));
            responseHeaders['x-thinker-decision-fallback-triggered'] = 'true';
            responseHeaders['x-thinker-decision-fallback-primary-model'] = stage1Resp.servedModel;
            responseHeaders['x-thinker-decision-fallback-final-model'] = finalResp.servedModel;
            responseHeaders['x-thinker-decision-fallback-triggering-questions'] =
              escalationEval.triggeringQuestions.join(',');
          }
        }
      }

      if (finalResp.emulated) {
        responseHeaders['x-thinker-decision-emulated'] = 'true';
      }
      if (totalCostUsd > 0 || stage1CostUsd === 0) {
        responseHeaders['X-Thinker-Cost-USD'] = totalCostUsd
          .toFixed(10)
          .replace(/0+$/, '')
          .replace(/\.$/, '');
      }

      // 6. Serialize response in the exact ingress dialect
      const wireBody = this.serializeIngressResponse(input.ir, finalResp, {
        costUsd: totalCostUsd,
        generationId: requestId,
        provider: finalResp.servedProvider ?? finalRoute.provider,
      });

      // 7. Close ThinkerRequest as `success`
      await this.requestRepo.update(
        { id: requestId },
        {
          status: SUCCESS_STATUS,
          duration_ms: Math.max(0, Date.now() - startedAtMs),
        },
      );

      return {
        requestId,
        status: 200,
        body: wireBody,
        headers: responseHeaders,
      };
    } catch (err) {
      if (input.signal?.aborted || isAbortError(err)) {
        await this.markCancelled(requestId, activeAttemptIds, startedAtMs);
        return {
          requestId,
          status: 499,
          body: { detail: 'Client disconnected' },
          headers: { 'x-typesafe-request-id': requestId },
        };
      }

      const httpErr =
        err instanceof DecisionHttpError
          ? err
          : new DecisionHttpError({
              status: 500,
              detail: (err as Error)?.message ?? 'Internal server error',
              code: 'M500',
              thinkerReason: 'thinker_internal_error',
            });

      const formatted = formatDecisionErrorResponse(input.ir.ingressDialect, httpErr);
      await this.requestRepo.update(
        { id: requestId },
        {
          status: FAILED_STATUS,
          duration_ms: Math.max(0, Date.now() - startedAtMs),
          error_message: httpErr.message.slice(0, 500),
          error_http_status: formatted.status,
          error_code: httpErr.code && /^M\d{3}$/.test(httpErr.code) ? httpErr.code : null,
          error_origin: httpErr.thinkerReason ? 'request' : 'provider',
          error_class:
            httpErr.status === 429
              ? 'rate_limit'
              : httpErr.status >= 500
                ? 'server_error'
                : 'invalid_request',
        },
      );

      return {
        requestId,
        status: formatted.status,
        body: formatted.body,
        headers: {
          'x-typesafe-request-id': requestId,
          ...formatted.headers,
        },
      };
    } finally {
      input.signal?.removeEventListener('abort', onAbort);
    }
  }

  /**
   * Build the TypeSafe `GET /v1/models` and `GET /typesafe/v1/models` catalog
   * for an agent: `{"models": [{"name", "description", "release_date"}]}`.
   */
  async listTypeSafeModels(
    tenantId: string,
    agentId: string,
  ): Promise<{ models: Array<{ name: string; description: string; release_date: string }> }> {
    const models = await this.modelDiscovery.getModelsForAgent(tenantId, agentId);
    const virtualModels = (await this.virtualModelService.list(agentId)).filter(
      (v) => v.enabled && v.tenant_id === tenantId,
    );

    const entries = new Map<string, { name: string; description: string; release_date: string }>();
    const defaultDate = '2026-10-14';

    for (const vm of virtualModels) {
      if (vm.output_modality !== 'decisions') continue;
      entries.set(vm.name, {
        name: vm.name,
        description: `Virtual decision model (${vm.name})`,
        release_date: defaultDate,
      });
    }

    for (const m of models) {
      if (!supportsDecisionModality(m)) continue;
      entries.set(m.id, {
        name: m.id,
        description: m.displayName || m.id,
        release_date: defaultDate,
      });
    }

    // Ensure TypeSafe aliases appear whenever a TypeSafe connection is active
    if (models.some((m) => m.provider.toLowerCase() === 'typesafe')) {
      for (const alias of ['jev-latest', 'jev-preview']) {
        if (!entries.has(alias)) {
          entries.set(alias, {
            name: alias,
            description: `TypeSafe ${alias} decision model`,
            release_date: defaultDate,
          });
        }
      }
    }

    return { models: Array.from(entries.values()) };
  }

  private async resolveCandidates(input: DecisionExecutionInput): Promise<{
    candidates: CandidateRoute[];
    virtualModel: VirtualModel | null;
    emulationAllowed: boolean;
    escalationPolicy: DecisionEscalationPolicy | null;
  }> {
    const requested = input.ir.requestedModel;
    const emulationFromHeader = input.ir.emulationOptIn === true;

    // 1. Check virtual models for this agent (including overlaid global virtual models)
    const virtualModels = (await this.virtualModelService.list(input.agentId)).filter(
      (v) => v.enabled && v.tenant_id === input.tenantId,
    );
    const vm = virtualModels.find((v) => v.name.toLowerCase() === requested.toLowerCase()) ?? null;
    if (vm) {
      const chain: ModelRoute[] = [];
      if (vm.override_route) chain.push(vm.override_route);
      if (Array.isArray(vm.fallback_routes)) chain.push(...vm.fallback_routes);
      const candidates: CandidateRoute[] = [];
      for (const r of chain) {
        if (r.disabled === true) continue;
        const customProvider = r.provider.startsWith('custom:')
          ? await this.customProviderRepo.findOne({
              where: { id: r.provider.slice('custom:'.length), tenant_id: input.tenantId },
            })
          : null;
        candidates.push({
          provider: r.provider,
          authType: r.authType,
          model: r.model,
          keyLabel: r.keyLabel,
          ...(customProvider ? { customProvider, ...localEmulation(customProvider, r.model) } : {}),
        });
      }
      return {
        candidates,
        virtualModel: vm,
        emulationAllowed: emulationFromHeader || vm.decision_emulation_enabled === true,
        escalationPolicy: vm.decision_escalation_policy ?? null,
      };
    }

    // 2. Check custom provider direct prefix (`custom:<uuid>/<model>`)
    if (requested.startsWith('custom:')) {
      const slash = requested.indexOf('/');
      const cpId =
        slash > 0 ? requested.slice('custom:'.length, slash) : requested.slice('custom:'.length);
      const cpModel = slash > 0 ? requested.slice(slash + 1) : requested;
      const cp = await this.customProviderRepo.findOne({
        where: { id: cpId, tenant_id: input.tenantId },
      });
      if (cp) {
        return {
          candidates: [
            {
              provider: `custom:${cp.id}`,
              authType: cp.local_type ? 'local' : 'api_key',
              model: cpModel,
              customProvider: cp,
              ...localEmulation(cp, cpModel),
            },
          ],
          virtualModel: null,
          emulationAllowed: emulationFromHeader,
          escalationPolicy: null,
        };
      }
    }

    // 3. Check discovered catalog for this agent
    const catalog = await this.modelDiscovery.getModelsForAgent(input.tenantId, input.agentId);
    const exactCatalogMatches = catalog.filter(
      (m) =>
        m.id === requested ||
        `${m.provider}/${m.id}` === requested ||
        openAiModelId(m) === requested ||
        (m.provider === 'typesafe' && normalizeTypeSafeModelSlug(requested) === m.id),
    );
    if (exactCatalogMatches.length > 0) {
      // Prefer native-decision-eligible connections over unsupported ones (e.g. api_key over subscription for openai/gemini)
      const sorted = [...exactCatalogMatches].sort((a, b) => {
        const aElig = getDecisionProviderEligibility(a.provider, a.authType ?? 'api_key')
          .nativeSupported
          ? 0
          : 1;
        const bElig = getDecisionProviderEligibility(b.provider, b.authType ?? 'api_key')
          .nativeSupported
          ? 0
          : 1;
        return aElig - bElig;
      });
      const candidates: CandidateRoute[] = [];
      for (const m of sorted) {
        const customProvider = m.provider.startsWith('custom:')
          ? await this.customProviderRepo.findOne({
              where: { id: m.provider.slice('custom:'.length), tenant_id: input.tenantId },
            })
          : null;
        candidates.push({
          provider: m.provider,
          authType: m.authType ?? 'api_key',
          model: m.id,
          // A custom endpoint says it serves decisions in its settings, not per model.
          emulation: !supportsDecisionModality(m) && !customProvider?.decision_api_format,
          ...(customProvider ? { customProvider } : {}),
        });
      }
      return {
        candidates,
        virtualModel: null,
        emulationAllowed: emulationFromHeader,
        escalationPolicy: null,
      };
    }

    // 4. Infer provider from model ID / prefix
    const inferredProvider = inferProviderFromModel(requested);
    if (inferredProvider) {
      const hasApiKey = await this.providerKeyService.hasActiveProvider(
        input.tenantId,
        inferredProvider,
        input.agentId,
      );
      if (hasApiKey) {
        const authType = (await this.providerKeyService.getAuthType(
          input.tenantId,
          inferredProvider,
          undefined,
          input.agentId,
        )) as AuthType | null;
        return {
          candidates: [
            {
              provider: inferredProvider,
              authType: authType ?? 'api_key',
              model: requested,
            },
          ],
          virtualModel: null,
          emulationAllowed: emulationFromHeader,
          escalationPolicy: null,
        };
      }
    }

    return {
      candidates: [],
      virtualModel: null,
      emulationAllowed: emulationFromHeader,
      escalationPolicy: null,
    };
  }

  private async resolveStage2Route(
    input: DecisionExecutionInput,
    policy: DecisionEscalationPolicy,
  ): Promise<CandidateRoute | null> {
    if (!policy.targetModel) return null;
    const provider = policy.targetProvider ?? inferProviderFromModel(policy.targetModel);
    if (!provider) return null;
    const authType = ((await this.providerKeyService.getAuthType(
      input.tenantId,
      provider,
      undefined,
      input.agentId,
    )) ?? 'api_key') as AuthType;
    const elig = getDecisionProviderEligibility(provider, authType);
    return {
      provider,
      authType,
      model: policy.targetModel,
      emulation: !elig.nativeSupported,
    };
  }

  private async executeSingleAttempt(params: {
    attemptId: string;
    attemptNumber: number;
    requestId: string;
    input: DecisionExecutionInput;
    candidate: CandidateRoute;
    virtualModel: VirtualModel | null;
    emulationAllowed: boolean;
    fallbackFromModel: string | null;
    escalationStage: 1 | 2;
    escalationRule?: string;
    triggeringQuestions?: string[];
  }): Promise<
    | { ok: true; response: DecisionIrResponse; costUsd: number | null }
    | { ok: false; error: DecisionHttpError }
  > {
    const {
      attemptId,
      attemptNumber,
      requestId,
      input,
      candidate,
      virtualModel,
      emulationAllowed,
      fallbackFromModel,
      escalationStage,
      escalationRule,
      triggeringQuestions,
    } = params;
    const startedMs = Date.now();
    const isCustom = candidate.provider.startsWith('custom:');

    // Enforce tenant/agent provider scope and active credentials BEFORE
    // eligibility or emulation checks, so disabled or unassigned providers
    // cannot be probed via M305/M306 or accessed via synthetic ollama keys.
    const isLegacyOllama = candidate.provider.toLowerCase() === 'ollama';
    const hasOllamaAccess = isLegacyOllama
      ? await this.providerKeyService.hasActiveProvider(
          input.tenantId,
          candidate.provider,
          input.agentId,
        )
      : true;
    const keys = hasOllamaAccess
      ? await this.providerKeyService.getProviderKeys(
          input.tenantId,
          candidate.provider,
          candidate.authType,
          input.agentId,
        )
      : [];
    const selectedKeys = candidate.keyLabel
      ? keys.filter((k) => k.label === candidate.keyLabel)
      : keys;
    if (selectedKeys.length === 0) {
      return {
        ok: false,
        error: new DecisionHttpError({
          status: 401,
          detail: formatThinkerError('M100', {
            provider: candidate.provider,
            dashboardUrl: '/providers',
          }),
          code: 'M100',
          noFallback: false,
          noCooldown: true,
          thinkerReason: 'no_provider_key',
        }),
      };
    }

    // Check `(provider, authType)` eligibility BEFORE contacting upstream
    const eligibility = isCustom
      ? {
          provider: candidate.provider,
          authType: candidate.authType,
          status: 'supported' as const,
          // Ollama, LM Studio and llama-server all serve /v1/systemone.
          nativeSupported:
            candidate.customProvider?.decision_api_format != null ||
            candidate.customProvider?.local_type != null,
          wireFormat:
            candidate.customProvider?.decision_api_format === 'openai_decisions'
              ? ('openai_decisions' as DecisionWireFormat)
              : ('typesafe_systemone' as DecisionWireFormat),
          emulationVetoed: false,
          reason: undefined,
        }
      : getDecisionProviderEligibility(candidate.provider, candidate.authType);

    const willEmulate = Boolean(candidate.emulation || !eligibility.nativeSupported);

    if (willEmulate) {
      if (!emulationAllowed) {
        if (!eligibility.nativeSupported) {
          return {
            ok: false,
            error: new DecisionHttpError({
              status: 400,
              detail: formatThinkerError('M305', {
                provider: candidate.provider,
                authType: candidate.authType,
                detail: eligibility.reason ? ` ${eligibility.reason}` : '',
              }),
              code: 'M305',
              isCapacityError: true,
              noFallback: false,
              noCooldown: true,
              thinkerReason: 'decision_provider_unsupported',
            }),
          };
        }
        return {
          ok: false,
          error: new DecisionHttpError({
            status: 400,
            detail: formatThinkerError('M306', { model: candidate.model }),
            code: 'M306',
            noFallback: true,
            noCooldown: true,
            thinkerReason: 'decision_emulation_required',
          }),
        };
      }
      // Check Terms of Service veto (sub-byteplus, sub-xiaomi) and box restriction
      assertEmulationAllowed(input.ir, candidate.provider, candidate.authType, true);
    }

    const primaryKey = selectedKeys[0];
    const primaryProviderId =
      primaryKey?.id && primaryKey.id !== SYNTHETIC_OLLAMA_PROVIDER_ID ? primaryKey.id : null;

    // Open Provider Attempt row in `agent_messages` with status `pending`
    await this.messageRepo.save(
      this.messageRepo.create({
        id: attemptId,
        request_id: requestId,
        attempt_number: attemptNumber,
        tenant_id: input.tenantId,
        agent_id: input.agentId,
        agent_name: input.agentName,
        timestamp: toSqlTimestamp(new Date(startedMs)),
        duration_ms: null,
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
        cache_creation_tokens: 0,
        cost_usd: null,
        status: PENDING_STATUS,
        model: candidate.model,
        provider: candidate.provider,
        auth_type: candidate.authType,
        tenant_provider_id: primaryProviderId,
        provider_key_label: primaryKey?.label ?? null,
        virtual_model_id: virtualModel?.id ?? null,
        virtual_model_name: virtualModel?.name ?? null,
        fallback_from_model: fallbackFromModel,
        service_type: 'decision',
      }),
    );

    let servedProviderId: string | null = primaryProviderId;
    let servedKeyLabel: string | null = primaryKey?.label ?? null;
    const recordedHops: EgressHop[] = [];
    const accumulatedUsage = emptyUsage();
    const egressColumns = () =>
      recordedHops.length > 0
        ? { egress: summarizeEgress(recordedHops), egress_hops: recordedHops }
        : {};

    try {
      let response: DecisionIrResponse;
      if (willEmulate) {
        response = await this.executeEmulatedAttempt(
          input,
          candidate,
          primaryKey?.apiKey ?? '',
          primaryKey?.baseUrl ?? candidate.customProvider?.base_url ?? null,
          primaryKey?.baseUrlAllowsPrivate,
          primaryProviderId,
          primaryKey?.region ?? null,
          requestId,
          attemptId,
          recordedHops,
          accumulatedUsage,
        );
      } else {
        response = await this.executeNativeAttempt(
          input,
          candidate,
          eligibility.wireFormat ?? 'typesafe_systemone',
          selectedKeys.map((k) => ({
            id: k.id && k.id !== SYNTHETIC_OLLAMA_PROVIDER_ID ? k.id : null,
            label: k.label ?? null,
            apiKey: k.apiKey ?? '',
            baseUrl: k.baseUrl ?? null,
            allowPrivate: k.baseUrlAllowsPrivate,
            region: k.region ?? null,
          })),
          (used) => {
            servedProviderId = used.id;
            servedKeyLabel = used.label;
          },
          requestId,
          attemptId,
          recordedHops,
        );
      }

      // Compute cost:
      // - Native: input-only (`outputPricePerToken = 0`), keyed by `(provider, servedModel, 'decisions')`
      //   or provider-reported `usage.cost` (OpenRouter, Kilo, Eden, OpenCode).
      // - Emulated: full chat pricing (input + output + reasoning).
      const costUsd = this.computeAttemptCostUsd(candidate, response);

      const refusalCount = response.answers.filter((a) => a.type === 'refusal').length;
      const syntheticUniformCount = response.answers.filter(
        (a) => (a.type === 'choice' || a.type === 'score') && a.syntheticUniform,
      ).length;
      const decisionMetadata: DecisionAttemptMetadata = {
        questionCount: input.ir.questions.length,
        nativeConfidenceFormula: response.nativeConfidenceFormula,
        ...(response.emulated ? { emulated: true, emulationMode: response.emulationMode } : {}),
        ...(escalationStage === 2
          ? { escalationStage: 2, escalationRule, triggeringQuestions }
          : { escalationStage: 1 }),
        ...(refusalCount > 0 ? { refusalCount } : {}),
        ...(syntheticUniformCount > 0 ? { syntheticUniformCount } : {}),
      };

      await this.messageRepo.update(
        { id: attemptId },
        {
          status: SUCCESS_STATUS,
          duration_ms: Math.max(0, Date.now() - startedMs),
          tenant_provider_id: servedProviderId,
          provider_key_label: servedKeyLabel,
          input_tokens: response.usage.inputTokens,
          output_tokens: response.usage.outputTokens,
          cache_read_tokens: response.usage.cachedTokens ?? 0,
          cache_creation_tokens: response.usage.cacheWriteTokens ?? 0,
          cost_usd: costUsd,
          served_model: response.servedModel,
          served_provider: response.servedProvider ?? null,
          upstream_generation_id: response.upstreamRequestId ?? null,
          decision_metadata: decisionMetadata,
          ...egressColumns(),
        },
      );

      return { ok: true, response, costUsd };
    } catch (err) {
      if (input.signal?.aborted || isAbortError(err)) {
        if (recordedHops.length > 0) {
          await this.messageRepo.update({ id: attemptId }, egressColumns()).catch(() => undefined);
        }
        throw err;
      }
      const httpErr =
        err instanceof DecisionHttpError
          ? err
          : isProviderProxyFailedError(err)
            ? new DecisionHttpError({
                status: 502,
                detail: PROVIDER_PROXY_FAILED_MESSAGE,
                code: PROVIDER_PROXY_FAILED_CODE,
              })
            : err instanceof CloudCredentialError
              ? new DecisionHttpError({
                  status: err.status,
                  detail: err.message,
                  code: 'authentication_error',
                })
              : new DecisionHttpError({
                  status: 502,
                  detail: (err as Error)?.message ?? 'Upstream decision request failed',
                  code: 'upstream_error',
                });

      const hasBilledUsage =
        accumulatedUsage.totalTokens > 0 ||
        accumulatedUsage.inputTokens > 0 ||
        accumulatedUsage.outputTokens > 0 ||
        (typeof accumulatedUsage.reportedCostUsd === 'number' &&
          accumulatedUsage.reportedCostUsd > 0);
      const failedCostUsd = hasBilledUsage
        ? this.computeAttemptCostUsd(candidate, {
            servedModel: candidate.model,
            answers: [],
            usage: accumulatedUsage,
            emulated: willEmulate,
            nativeConfidenceFormula: 'typesafe',
          })
        : null;

      await this.messageRepo.update(
        { id: attemptId },
        {
          status: FAILED_STATUS,
          duration_ms: Math.max(0, Date.now() - startedMs),
          tenant_provider_id: servedProviderId,
          provider_key_label: servedKeyLabel,
          ...(hasBilledUsage
            ? {
                input_tokens: accumulatedUsage.inputTokens,
                output_tokens: accumulatedUsage.outputTokens,
                cache_read_tokens: accumulatedUsage.cachedTokens ?? 0,
                cache_creation_tokens: accumulatedUsage.cacheWriteTokens ?? 0,
                cost_usd: failedCostUsd,
              }
            : {}),
          ...egressColumns(),
          error_message: httpErr.message.slice(0, 500),
          error_http_status: httpErr.status,
          error_code: httpErr.code && /^M\d{3}$/.test(httpErr.code) ? httpErr.code : null,
          error_origin: httpErr.thinkerReason ? 'request' : 'provider',
          error_class:
            httpErr.status === 429
              ? 'rate_limit'
              : httpErr.status === 401 || httpErr.status === 403
                ? 'auth'
                : httpErr.status >= 500
                  ? 'server_error'
                  : 'invalid_request',
        },
      );
      return { ok: false, error: httpErr };
    }
  }

  private async resolveEgressScope(
    tenantId: string,
    provider: string,
    connectionId: string | null,
    authType: AuthType,
    requestId: string,
    agentMessageId: string,
  ): Promise<OutboundScope> {
    if (this.egress) {
      return childScope(
        await this.egress.scopeForConnection(tenantId, provider, connectionId, authType),
        { requestId, agentMessageId },
      );
    }
    return {
      tenantId,
      sourceType: 'connection',
      sourceId: connectionId ?? provider,
      sourceLabel: provider,
      chain: null,
      requestId,
      agentMessageId,
      hops: [],
    };
  }

  private async executeNativeAttempt(
    input: DecisionExecutionInput,
    candidate: CandidateRoute,
    defaultWireFormat: DecisionWireFormat,
    credentials: Array<{
      id: string | null;
      label: string | null;
      apiKey: string;
      baseUrl: string | null;
      allowPrivate?: boolean;
      region?: string | null;
    }>,
    onKeySelected?: (used: { id: string | null; label: string | null }) => void,
    requestId = '',
    attemptId = '',
    recordedHops?: EgressHop[],
  ): Promise<DecisionIrResponse> {
    const isCustom = candidate.provider.startsWith('custom:');
    const caps: DecisionCapabilities = getProviderDecisionCapabilities(
      isCustom ? (candidate.customProvider?.local_type ?? 'custom') : candidate.provider,
      candidate.model,
    );

    // Check capability compatibility before calling upstream
    const capMatch = matchDecisionCapabilities(input.ir, caps);
    if (!capMatch.compatible) {
      throw new DecisionHttpError({
        status: 400,
        detail: capMatch.reasons.join(' '),
        code: 'capability_mismatch',
        isCapacityError: true,
        noFallback: false,
        noCooldown: true,
      });
    }

    const customPath =
      candidate.customProvider?.decision_path ||
      (defaultWireFormat === 'openai_decisions' ? '/v1/decisions' : '/v1/systemone');
    const customEndpoint: DecisionProviderEndpoint | null = isCustom
      ? {
          // The registered base usually ends in /v1, which the path repeats.
          baseUrl: (candidate.customProvider?.base_url ?? '')
            .replace(/\/+$/, '')
            .replace(/\/v1$/, customPath.startsWith('/v1/') ? '' : '/v1'),
          buildPath: () => customPath,
          buildHeaders: (key: string) => ({
            ...(key
              ? customAuthHeaders(candidate.customProvider?.auth_header || 'bearer', key)
              : {}),
            'Content-Type': 'application/json',
          }),
          wireFormat: defaultWireFormat,
          timeoutMs: candidate.customProvider?.local_type ? 30_000 : 10_000,
          requiresSsrfRevalidation: true,
          allowPrivateDestination: candidate.customProvider?.allow_private_destination,
        }
      : null;

    const resolveIterEndpoint = (cred: {
      baseUrl: string | null;
      allowPrivate?: boolean;
    }): DecisionProviderEndpoint | null =>
      isCustom
        ? customEndpoint
        : resolveDecisionEndpoint(candidate.provider, cred.baseUrl, cred.allowPrivate);

    const initialEndpoint = resolveIterEndpoint(credentials[0]!);
    if (!initialEndpoint) {
      throw new DecisionHttpError({
        status: 400,
        detail: `No decision endpoint configured for provider "${candidate.provider}".`,
        code: 'M305',
        isCapacityError: true,
        noCooldown: true,
      });
    }

    // Choose wire format: match ingress dialect when provider supports both
    let wireFormat: DecisionWireFormat = initialEndpoint.wireFormat;
    if (
      input.ir.ingressDialect === 'openai_decisions' &&
      initialEndpoint.alternateWireFormat === 'openai_decisions'
    ) {
      wireFormat = 'openai_decisions';
    } else if (
      (candidate.provider === 'opencode' || candidate.provider === 'opencode-go') &&
      candidate.model.includes('gpt-6-luna')
    ) {
      wireFormat = 'openai_decisions';
    } else if (candidate.provider === 'copilot' && candidate.model.includes('gpt-6-luna')) {
      wireFormat = 'openai_decisions';
    }

    const wireModel = isCustom
      ? rawCustomModel(candidate.provider, candidate.model)
      : stripModelPrefix(candidate.model, candidate.provider);
    let bodyPayload: Record<string, unknown>;
    let extraHeaders: Record<string, string> = {};

    if (wireFormat === 'openai_decisions') {
      bodyPayload = serializeOpenAiDecisionsRequest(input.ir, wireModel);
    } else if (wireFormat === 'gemini_decisions') {
      bodyPayload = serializeGeminiDecisionsRequest(input.ir, wireModel);
    } else {
      const serialized = serializeSystemOneRequest(input.ir, wireModel, caps);
      bodyPayload = serialized.body;
      extraHeaders = serialized.extraHeaders;
    }

    let keyIndex = 0;
    let retriesLeft = MAX_INTERNAL_RETRIES;

    while (true) {
      if (input.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const cred = credentials[keyIndex] ?? credentials[0]!;
      onKeySelected?.({ id: cred.id, label: cred.label });

      // Resolve endpoint, URL, and SSRF policy per connection so key rotation
      // never sends one connection's secret to another connection's baseUrl.
      const iterEndpoint = resolveIterEndpoint(cred);
      if (!iterEndpoint) {
        throw new DecisionHttpError({
          status: 400,
          detail: `No decision endpoint configured for provider "${candidate.provider}".`,
          code: 'M305',
          isCapacityError: true,
          noCooldown: true,
        });
      }
      const url = `${iterEndpoint.baseUrl}${iterEndpoint.buildPath(wireModel, wireFormat)}`;
      const timeoutMs = iterEndpoint.timeoutMs ?? DEFAULT_HOSTED_DECISION_TIMEOUT_MS;
      const needsSsrf = isCustom || iterEndpoint.requiresSsrfRevalidation === true;
      const allowPrivate = allowsPrivateDestination(iterEndpoint.allowPrivateDestination);
      if (needsSsrf) await assertCustomUrlAllowed(url, allowPrivate);

      const headers = {
        ...iterEndpoint.buildHeaders(cred.apiKey, candidate.authType),
        ...extraHeaders,
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const forwardAbort = () => controller.abort();
      input.signal?.addEventListener('abort', forwardAbort, { once: true });

      const egressScope = await this.resolveEgressScope(
        input.tenantId,
        candidate.provider,
        cred.id,
        candidate.authType,
        requestId || input.requestId,
        attemptId,
      );
      const bodyStr = JSON.stringify(bodyPayload);

      let res: Response;
      let rawText: string;
      try {
        res = await runWithOutboundScope(egressScope, async () => {
          const signedHeaders = await authorizeCloudRequest(cred.apiKey, {
            method: 'POST',
            url,
            headers,
            body: bodyStr,
            region: cred.region ?? null,
          });
          return outboundFetch(
            url,
            {
              method: 'POST',
              headers: signedHeaders,
              body: bodyStr,
              signal: controller.signal,
              ...(needsSsrf ? { redirect: 'error' as const } : {}),
            },
            needsSsrf ? { pinDestination: true, allowPrivateDestination: allowPrivate } : {},
          );
        });
        rawText = await res.text();
      } catch (err) {
        if (recordedHops && egressScope.hops.length > 0) recordedHops.push(...egressScope.hops);
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', forwardAbort);
        if (input.signal?.aborted) throw err;
        if (isProviderProxyFailedError(err)) {
          this.logger.warn(
            `Decision request to ${candidate.provider} proxy failed: ${err.message}`,
          );
          throw new DecisionHttpError({
            status: 502,
            detail: PROVIDER_PROXY_FAILED_MESSAGE,
            code: PROVIDER_PROXY_FAILED_CODE,
          });
        }
        if (err instanceof CloudCredentialError) {
          throw new DecisionHttpError({
            status: err.status,
            detail: err.message,
            code: 'authentication_error',
          });
        }
        if (retriesLeft > 0) {
          retriesLeft -= 1;
          continue;
        }
        throw new DecisionHttpError({
          status: 504,
          detail: `Upstream decision request timed out or failed: ${(err as Error).message}`,
          code: 'timeout',
        });
      } finally {
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', forwardAbort);
      }
      if (recordedHops && egressScope.hops.length > 0) recordedHops.push(...egressScope.hops);

      // Check Bedrock Runtime HTTP 200 UnknownOperationException
      if (res.ok && isBedrockUnknownOperationBody(rawText)) {
        const classified = classifyUpstreamDecisionError(
          candidate.provider,
          200,
          rawText,
          res.headers,
        );
        throw new DecisionHttpError({
          status: classified.httpStatus,
          detail: classified.message,
          code: classified.code,
          isCapacityError: true,
          noFallback: !classified.triggerFallback,
          noCooldown: true,
        });
      }

      if (!res.ok) {
        const classified = classifyUpstreamDecisionError(
          candidate.provider,
          res.status,
          rawText,
          res.headers,
        );
        // Key rotation on 401 or per-key 429 (NEVER rotate on 529)
        if (classified.rotateKey && keyIndex + 1 < credentials.length) {
          keyIndex += 1;
          continue;
        }
        // Retry at most once on retryable status (respecting abort)
        if (classified.retryable && retriesLeft > 0 && !input.signal?.aborted) {
          retriesLeft -= 1;
          const waitMs = Math.min(classified.retryAfterMs ?? 200, 1_000);
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw new DecisionHttpError({
          status: classified.httpStatus,
          detail: classified.message,
          code: classified.code,
          retryAfterMs: classified.retryAfterMs,
          isCapacityError: classified.isCapacityError,
          noFallback: !classified.triggerFallback,
          noCooldown: !classified.triggerCooldown,
        });
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        throw new DecisionHttpError({
          status: 500,
          detail: 'Upstream decision response was not valid JSON.',
          code: 'invalid_upstream_response',
        });
      }

      const upstreamReqId =
        res.headers.get('x-typesafe-request-id') ??
        res.headers.get('x-request-id') ??
        (typeof (parsedJson as Record<string, unknown>)?.id === 'string'
          ? ((parsedJson as Record<string, unknown>).id as string)
          : undefined);

      if (wireFormat === 'openai_decisions') {
        return parseOpenAiDecisionsResponse(parsedJson, input.ir, wireModel, upstreamReqId);
      }
      if (wireFormat === 'gemini_decisions') {
        return parseGeminiDecisionsResponse(parsedJson, input.ir, wireModel, upstreamReqId);
      }
      return parseSystemOneResponse(parsedJson, input.ir, caps, wireModel, upstreamReqId);
    }
  }

  private async executeEmulatedAttempt(
    input: DecisionExecutionInput,
    candidate: CandidateRoute,
    apiKey: string,
    baseUrlOverride: string | null,
    baseUrlAllowsPrivate?: boolean,
    connectionId: string | null = null,
    region: string | null = null,
    requestId = '',
    attemptId = '',
    recordedHops?: EgressHop[],
    accumulatedUsage: DecisionIrUsage = emptyUsage(),
    timeoutMs: number = DEFAULT_EMULATED_DECISION_TIMEOUT_MS,
  ): Promise<DecisionIrResponse> {
    const isCustom = candidate.provider.startsWith('custom:');
    const baseEndpointKey = isCustom ? null : resolveEndpointKey(candidate.provider);
    const endpointKey =
      baseEndpointKey && candidate.authType === 'subscription'
        ? (resolveSubscriptionEndpointKey(baseEndpointKey) ?? baseEndpointKey)
        : baseEndpointKey;
    const template = endpointKey ? PROVIDER_ENDPOINTS[endpointKey] : undefined;

    let format: EmulationWireFormat;
    if (isCustom) {
      const apiKind = candidate.customProvider?.api_kind;
      if (apiKind === 'responses' || apiKind === 'azure') {
        throw new DecisionHttpError({
          status: 400,
          detail: `Cannot emulate decision on custom provider "${candidate.provider}": unsupported api_kind "${apiKind}".`,
          code: 'M305',
          noCooldown: true,
        });
      }
      format = apiKind === 'anthropic' ? 'anthropic' : apiKind === 'google' ? 'google' : 'openai';
    } else if (!template) {
      throw new DecisionHttpError({
        status: 400,
        detail: `Cannot emulate decision on provider "${candidate.provider}": no chat endpoint configured.`,
        code: 'M305',
        noCooldown: true,
      });
    } else if (
      template.codeAssistEnvelope ||
      (template.format !== 'openai' &&
        template.format !== 'anthropic' &&
        template.format !== 'google')
    ) {
      throw new DecisionHttpError({
        status: 400,
        detail: `Cannot emulate decision on provider "${candidate.provider}" (${candidate.authType}): unsupported chat format "${template.format}".`,
        code: 'M305',
        noCooldown: true,
      });
    } else {
      format = template.format;
    }

    const wireModel = isCustom
      ? rawCustomModel(candidate.provider, candidate.model)
      : stripModelPrefix(candidate.model, endpointKey ?? candidate.provider);
    const path = template
      ? template.buildPath(wireModel)
      : format === 'anthropic'
        ? '/v1/messages'
        : format === 'google'
          ? `/v1beta/models/${encodeURIComponent(wireModel).replace(/%40/gi, '@')}:generateContent`
          : '/v1/chat/completions';

    let baseUrl = (baseUrlOverride ?? template?.baseUrl ?? '').replace(/\/+$/, '');
    if (path.startsWith('/v1/') && baseUrl.endsWith('/v1')) {
      baseUrl = baseUrl.slice(0, -3);
    } else if (
      path.startsWith('/v1beta/') &&
      (baseUrl.endsWith('/v1beta') || baseUrl.endsWith('/v1'))
    ) {
      baseUrl = baseUrl.replace(/\/v1(?:beta)?$/, '');
    }
    if (!baseUrl) {
      throw new DecisionHttpError({
        status: 400,
        detail: `Cannot emulate decision on provider "${candidate.provider}": no chat endpoint configured.`,
        code: 'M305',
        noCooldown: true,
      });
    }

    const url = `${baseUrl}${path}`;
    const headers = template
      ? template.buildHeaders(apiKey, candidate.authType)
      : format === 'anthropic'
        ? {
            ...(apiKey
              ? customAuthHeaders(candidate.customProvider?.auth_header || 'x-api-key', apiKey)
              : {}),
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json',
          }
        : format === 'google'
          ? {
              ...(apiKey
                ? customAuthHeaders(
                    candidate.customProvider?.auth_header || 'x-goog-api-key',
                    apiKey,
                  )
                : {}),
              'Content-Type': 'application/json',
            }
          : {
              ...(apiKey
                ? customAuthHeaders(candidate.customProvider?.auth_header || 'bearer', apiKey)
                : {}),
              'Content-Type': 'application/json',
            };

    const needsSsrf = isCustom || Boolean(baseUrlOverride);
    const allowPrivate = allowsPrivateDestination(
      isCustom ? candidate.customProvider?.allow_private_destination : baseUrlAllowsPrivate,
    );
    if (needsSsrf) await assertCustomUrlAllowed(url, allowPrivate);

    const mode: 'json_schema' | 'tool_call' = format === 'anthropic' ? 'tool_call' : 'json_schema';

    const baseEgressScope = await this.resolveEgressScope(
      input.tenantId,
      candidate.provider,
      connectionId,
      candidate.authType,
      requestId || input.requestId,
      attemptId,
    );

    let correctiveError: string | undefined;
    let previousRawText: string | undefined;

    for (let attempt = 0; attempt <= 1; attempt += 1) {
      if (input.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const chatBody = buildEmulationChatBody(
        input.ir,
        wireModel,
        mode,
        correctiveError,
        previousRawText,
        format,
      );
      applyParamPolicy(chatBody, {
        endpointKey: endpointKey ?? candidate.provider,
        format,
        model: wireModel,
      });
      const attemptScope = childScope(baseEgressScope);
      const bodyStr = JSON.stringify(chatBody);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      timer.unref?.();
      const forwardAbort = () => controller.abort();
      input.signal?.addEventListener('abort', forwardAbort, { once: true });

      let res: Response;
      let rawText: string;
      try {
        res = await runWithOutboundScope(attemptScope, async () => {
          const signedHeaders = await authorizeCloudRequest(apiKey, {
            method: 'POST',
            url,
            headers,
            body: bodyStr,
            region,
          });
          return outboundFetch(
            url,
            {
              method: 'POST',
              headers: signedHeaders,
              body: bodyStr,
              signal: controller.signal,
              ...(needsSsrf ? { redirect: 'error' as const } : {}),
            },
            needsSsrf ? { pinDestination: true, allowPrivateDestination: allowPrivate } : {},
          );
        });
        rawText = await res.text();
      } catch (err) {
        if (recordedHops && attemptScope.hops.length > 0) recordedHops.push(...attemptScope.hops);
        if (input.signal?.aborted) throw err;
        if (isProviderProxyFailedError(err)) {
          this.logger.warn(
            `Decision request to ${candidate.provider} proxy failed: ${err.message}`,
          );
          throw new DecisionHttpError({
            status: 502,
            detail: PROVIDER_PROXY_FAILED_MESSAGE,
            code: PROVIDER_PROXY_FAILED_CODE,
          });
        }
        if (err instanceof CloudCredentialError) {
          throw new DecisionHttpError({
            status: err.status,
            detail: err.message,
            code: 'authentication_error',
          });
        }
        if (controller.signal.aborted || isAbortError(err)) {
          throw new DecisionHttpError({
            status: 504,
            detail: `Upstream emulated decision request timed out after ${timeoutMs}ms.`,
            code: 'timeout',
          });
        }
        throw err;
      } finally {
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', forwardAbort);
      }
      if (recordedHops && attemptScope.hops.length > 0) recordedHops.push(...attemptScope.hops);
      if (!res.ok) {
        const classified = classifyUpstreamDecisionError(
          candidate.provider,
          res.status,
          rawText,
          res.headers,
        );
        throw new DecisionHttpError({
          status: classified.httpStatus,
          detail: classified.message,
          code: classified.code,
          noFallback: !classified.triggerFallback,
        });
      }

      let chatJson: Record<string, unknown>;
      try {
        const rawParsed: unknown = JSON.parse(rawText);
        if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
          throw new Error('Not a JSON object');
        }
        chatJson = rawParsed as Record<string, unknown>;
      } catch {
        throw new DecisionHttpError({
          status: 502,
          detail: 'Upstream emulated decision response was not valid JSON.',
          code: 'invalid_upstream_response',
        });
      }

      const parsed = parseEmulatedChatResponse(chatJson, input.ir, wireModel, mode, format);
      if (parsed.ok) {
        addUsage(accumulatedUsage, parsed.response.usage);
        return { ...parsed.response, usage: { ...accumulatedUsage } };
      }
      addUsage(accumulatedUsage, parsed.usage);
      if (!parsed.retryable || attempt === 1) {
        throw new DecisionHttpError({
          status: 502,
          detail: parsed.error,
          code: 'emulation_parse_failed',
        });
      }
      correctiveError = parsed.error;
      previousRawText = parsed.rawText;
    }

    throw new DecisionHttpError({
      status: 502,
      detail: 'Emulated decision failed.',
      code: 'emulation_parse_failed',
    });
  }

  private computeAttemptCostUsd(
    candidate: CandidateRoute,
    response: DecisionIrResponse,
  ): number | null {
    // 1. Trust provider-reported cost when available (OpenRouter, Kilo, Eden, OpenCode)
    if (
      typeof response.usage.reportedCostUsd === 'number' &&
      Number.isFinite(response.usage.reportedCostUsd) &&
      response.usage.reportedCostUsd >= 0
    ) {
      return roundCost10(response.usage.reportedCostUsd);
    }

    // 2. Local providers cost $0
    if (
      candidate.authType === 'local' ||
      candidate.provider === 'ollama' ||
      candidate.provider === 'llamacpp' ||
      candidate.provider === 'lmstudio'
    ) {
      return 0;
    }

    // 3. Look up pricing by served_model (fallback to requested model) and endpointKind
    const endpointKind = response.emulated ? 'chat' : 'decisions';
    const pricing =
      this.pricingCache.getByModel(response.servedModel, candidate.provider, endpointKind) ??
      this.pricingCache.getByModel(candidate.model, candidate.provider, endpointKind);

    if (!pricing || pricing.input_price_per_token == null) {
      return null;
    }

    const inputRate = pricing.input_price_per_token;
    const outputRate = response.emulated ? (pricing.output_price_per_token ?? 0) : 0;
    const cacheReadRate = pricing.cache_read_price_per_token ?? inputRate;
    const cacheWriteRate = pricing.cache_write_price_per_token ?? inputRate;

    const cachedTokens = response.usage.cachedTokens ?? 0;
    const cacheWriteTokens = response.usage.cacheWriteTokens ?? 0;
    // Avoid double-counting cached tokens (cached_tokens is a subset of input_tokens in OpenAI)
    const uncachedInputTokens = Math.max(
      0,
      response.usage.inputTokens - cachedTokens - cacheWriteTokens,
    );

    const cost =
      uncachedInputTokens * inputRate +
      cachedTokens * cacheReadRate +
      cacheWriteTokens * cacheWriteRate +
      response.usage.outputTokens * outputRate;

    return roundCost10(cost);
  }

  private serializeIngressResponse(
    irReq: DecisionIrRequest,
    irResp: DecisionIrResponse,
    meta: { costUsd: number | null; generationId: string; provider: string },
  ): Record<string, unknown> {
    if (irReq.ingressDialect === 'openai_decisions') {
      return serializeOpenAiDecisionsResponse(irResp, irReq);
    }
    if (irReq.ingressDialect === 'vercel_evaluate') {
      return serializeVercelEvaluateResponse(irResp, irReq, meta);
    }
    return serializeSystemOneResponse(irResp, irReq);
  }

  private async markAttemptsSuperseded(ids: string[]): Promise<void> {
    for (const id of ids) {
      await this.messageRepo.update({ id }, { superseded: true });
    }
  }

  private async markCancelled(
    requestId: string,
    activeAttemptIds: readonly string[],
    startedAtMs: number,
  ): Promise<void> {
    try {
      await this.requestRepo.update(
        { id: requestId, status: PENDING_STATUS },
        { status: CANCELLED_STATUS, duration_ms: Math.max(0, Date.now() - startedAtMs) },
      );
      for (const attemptId of activeAttemptIds) {
        await this.messageRepo.update(
          { id: attemptId, status: PENDING_STATUS },
          { status: CANCELLED_STATUS, duration_ms: Math.max(0, Date.now() - startedAtMs) },
        );
      }
    } catch (err) {
      this.logger.warn(
        `Failed to mark cancelled state for ${requestId}: ${(err as Error).message}`,
      );
    }
  }
}
