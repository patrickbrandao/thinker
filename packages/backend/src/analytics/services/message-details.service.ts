import type { EgressHop, EgressSummary } from '../../common/outbound/outbound-proxy';
import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AgentMessage } from '../../entities/agent-message.entity';
import type { CallerAttribution } from '../../routing/proxy/caller-classifier';
import { isSuccessStatus, type RequestParamDefaults } from 'thinker-shared';
import { ThinkerRequest } from '../../entities/request.entity';
import type { RequestTimeline } from '../../routing/proxy/request-timeline';
import { tokensPerSecond } from './query-helpers';
import type { RecordingResponseBody } from '../../routing/proxy/attempt-recording.types';
import { RequestRecordingStorageService } from '../../common/services/request-recording-storage.service';

export interface MessageDetailResponse {
  message: {
    id: string;
    timestamp: string;
    agent_name: string | null;
    model: string | null;
    status: string;
    error_message: string | null;
    error_code: string | null;
    error_http_status: number | null;
    error_origin: string | null;
    error_class: string | null;
    superseded: boolean;
    description: string | null;
    service_type: string | null;
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_creation_tokens: number;
    cost_usd: number | null;
    /** Part of the cost was priced from the base model's rate (#763). */
    cost_estimated: boolean;
    duration_ms: number | null;
    /** Time to first token of the attempt shown (#756); null for a JSON answer. */
    ttft_ms: number | null;
    /** Output tokens per second after the first token (#756), derived. */
    tokens_per_second: number | null;
    trace_id: string | null;
    routing_tier: string | null;
    routing_reason: string | null;
    auth_type: string | null;
    provider_key_label: string | null;
    /** Connection of the attempt shown (`tenant_providers.id`), for a link. */
    tenant_provider_id: string | null;
    /** What the upstream says served the attempt (OpenRouter `provider`). */
    served_provider: string | null;
    upstream_generation_id: string | null;
    served_model: string | null;
    skill_name: string | null;
    fallback_from_model: string | null;
    fallback_index: number | null;
    session_key: string | null;
    /** Harness session (`requests.session_id`), for "Open session". */
    session_id: string | null;
    /** Main session when `session_id` is a subagent's. */
    parent_session_id: string | null;
    feedback_rating: string | null;
    feedback_tags: string[] | null;
    feedback_details: string | null;
    request_headers: Record<string, string> | null;
    request_params: RequestParamDefaults | null;
    caller_attribution: CallerAttribution | null;
    timeline: RequestTimeline | null;
    virtual_model_id: string | null;
    virtual_model_name: string | null;
    attempts?: Array<{
      id: string;
      model: string | null;
      provider: string | null;
      status: string;
      auth_type: string | null;
      /** The Connection used: its label as recorded and its id, for a link. */
      provider_key_label: string | null;
      tenant_provider_id: string | null;
      error_message: string | null;
      error_origin: string | null;
      error_class: string | null;
      error_http_status: number | null;
      duration_ms: number | null;
      ttft_ms: number | null;
      tokens_per_second: number | null;
      cost_usd: number | null;
      cost_estimated: boolean;
      input_tokens: number;
      output_tokens: number;
      fallback_from_model: string | null;
      fallback_index: number | null;
      request_headers: Record<string, string> | null;
      request_params: object | null;
      recording: AttemptRecordingDetail | null;
      /** Where the attempt went out (Proxy Servers) and the chain hops. */
      egress: EgressSummary | null;
      egress_hops: EgressHop[] | null;
      /** What the per-route param fit changed on the attempt (`effort xhigh→high`). */
      param_adjustments: string[] | null;
    }>;
  };
}

export interface AttemptRecordingDetail {
  request_body: Record<string, unknown>;
  response_body: RecordingResponseBody | null;
  wire_format: string;
}

const NETWORK_ATTRIBUTION_KEYS = [
  'clientIp',
  'clientIpSource',
  'peerIp',
  'peerPort',
  'userAgent',
] as const;

/**
 * Strips network origin and user-agent fields from `caller_attribution` when
 * the caller does not have permission to view request headers (same admin/owner
 * gate as `request_headers`).
 */
export function sanitizeCallerAttribution(
  attribution: CallerAttribution | null,
  includeHeaders: boolean,
): CallerAttribution | null {
  if (!attribution || includeHeaders) return attribution;
  const sanitized: Record<string, unknown> = { ...attribution };
  for (const key of NETWORK_ATTRIBUTION_KEYS) {
    delete sanitized[key];
  }
  return Object.keys(sanitized).length > 0 ? (sanitized as CallerAttribution) : null;
}

@Injectable()
export class MessageDetailsService {
  private readonly logger = new Logger(MessageDetailsService.name);

  constructor(
    @InjectRepository(AgentMessage)
    private readonly messageRepo: Repository<AgentMessage>,
    @Optional()
    @InjectRepository(ThinkerRequest)
    private readonly requestRepo?: Repository<ThinkerRequest>,
    @Optional()
    private readonly recordingStorage?: RequestRecordingStorageService,
  ) {}

  /**
   * `includeHeaders` gates the recorded request headers (they carry client IPs
   * and proxy hops): only organization admins and owners get them, so the
   * default leaves them out.
   */
  async getDetails(
    messageId: string,
    tenantId: string | null,
    { includeHeaders = false }: { includeHeaders?: boolean } = {},
  ): Promise<MessageDetailResponse> {
    // No tenant → no messages, so any id is unknown.
    if (!tenantId) throw new NotFoundException('Message not found');

    let request = this.requestRepo
      ? await this.requestRepo.findOne({ where: { id: messageId, tenant_id: tenantId } })
      : null;
    let attempts = request
      ? await this.messageRepo.find({
          where: { request_id: request.id, tenant_id: tenantId },
          order: { timestamp: 'ASC' },
        })
      : [];
    let message = request
      ? ([...attempts].reverse().find((attempt) => isSuccessStatus(attempt.status)) ??
        attempts[attempts.length - 1] ??
        null)
      : await this.messageRepo
          .createQueryBuilder('m')
          .where('m.id = :id', { id: messageId })
          .andWhere('m.tenant_id = :tenantId', { tenantId })
          .getOne();

    // A Messages row fetched before the online backfill may still link to its
    // old synthetic attempt id. If the user opens it after that row has been
    // grouped, follow request_id and render the complete request instead of a
    // misleading one-attempt detail.
    if (!request && message?.request_id && this.requestRepo) {
      request = await this.requestRepo.findOne({
        where: { id: message.request_id, tenant_id: tenantId },
      });
      if (request) {
        attempts = await this.messageRepo.find({
          where: { request_id: request.id, tenant_id: tenantId },
          order: { timestamp: 'ASC' },
        });
        message =
          [...attempts].reverse().find((attempt) => isSuccessStatus(attempt.status)) ??
          attempts[attempts.length - 1] ??
          message;
      }
    }
    if (!message && !request) throw new NotFoundException('Message not found');

    const recordingsByAttempt = await this.loadAttemptRecordings(attempts);

    const inputTokens = request
      ? attempts.reduce((sum, attempt) => sum + attempt.input_tokens, 0)
      : message!.input_tokens;
    const outputTokens = request
      ? attempts.reduce((sum, attempt) => sum + attempt.output_tokens, 0)
      : message!.output_tokens;
    const cacheReadTokens = request
      ? attempts.reduce((sum, attempt) => sum + attempt.cache_read_tokens, 0)
      : message!.cache_read_tokens;
    const cacheCreationTokens = request
      ? attempts.reduce((sum, attempt) => sum + attempt.cache_creation_tokens, 0)
      : message!.cache_creation_tokens;
    const cost = request
      ? attempts.reduce((sum, attempt) => sum + Math.max(Number(attempt.cost_usd ?? 0), 0), 0)
      : message!.cost_usd;
    const duration = request
      ? attempts.length > 0
        ? attempts.reduce((sum, attempt) => sum + (attempt.duration_ms ?? 0), 0)
        : request.duration_ms
      : message!.duration_ms;

    const response: MessageDetailResponse = {
      message: {
        id: request?.id ?? message!.id,
        timestamp: request?.timestamp ?? message!.timestamp,
        agent_name: request?.agent_name ?? message?.agent_name ?? null,
        model: message?.model ?? request?.requested_model ?? null,
        status: request?.status ?? message!.status,
        error_message: request?.error_message ?? message?.error_message ?? null,
        error_code: request ? (request.error_code ?? null) : message!.error_code,
        error_http_status: request?.error_http_status ?? message?.error_http_status ?? null,
        error_origin: request?.error_origin ?? message?.error_origin ?? null,
        error_class: request?.error_class ?? message?.error_class ?? null,
        superseded: false,
        description: message?.description ?? null,
        service_type: message?.service_type ?? null,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        cache_read_tokens: cacheReadTokens,
        cache_creation_tokens: cacheCreationTokens,
        cost_usd: cost,
        cost_estimated: request
          ? attempts.some((attempt) => attempt.cost_estimated === true)
          : message!.cost_estimated === true,
        duration_ms: duration,
        ttft_ms: message?.ttft_ms ?? null,
        tokens_per_second: message
          ? tokensPerSecond(message.output_tokens, message.duration_ms, message.ttft_ms)
          : null,
        trace_id: request?.trace_id ?? message?.trace_id ?? null,
        routing_tier: message?.routing_tier ?? null,
        routing_reason: message?.routing_reason ?? null,
        auth_type: message?.auth_type ?? null,
        provider_key_label: message?.provider_key_label ?? null,
        tenant_provider_id: message?.tenant_provider_id ?? null,
        served_provider: message?.served_provider ?? null,
        upstream_generation_id: message?.upstream_generation_id ?? null,
        served_model: message?.served_model ?? null,
        skill_name: message?.skill_name ?? null,
        fallback_from_model: message?.fallback_from_model ?? null,
        fallback_index: message?.fallback_index ?? null,
        session_key: request?.session_key ?? message?.session_key ?? null,
        session_id: request?.session_id ?? message?.session_id ?? null,
        parent_session_id: request?.parent_session_id ?? null,
        feedback_rating: request?.feedback_rating ?? message?.feedback_rating ?? null,
        feedback_tags: (request?.feedback_tags ?? message?.feedback_tags)?.split(',') ?? null,
        feedback_details: request?.feedback_details ?? message?.feedback_details ?? null,
        request_headers: includeHeaders
          ? (request?.request_headers ?? message?.request_headers ?? null)
          : null,
        request_params: (request?.request_params ??
          message?.request_params) as RequestParamDefaults | null,
        caller_attribution: sanitizeCallerAttribution(
          request?.caller_attribution ?? message?.caller_attribution ?? null,
          includeHeaders,
        ),
        timeline: request?.timeline ?? null,
        virtual_model_id: message?.virtual_model_id ?? null,
        virtual_model_name: message?.virtual_model_name ?? null,
        ...(request
          ? {
              // The drawer renders each attempt's full story (details, error
              // card, fallback context cards, headers/params tabs) —
              // project the whole per-attempt surface, not just the summary.
              attempts: attempts.map((attempt) => ({
                id: attempt.id,
                model: attempt.model,
                provider: attempt.provider,
                status: attempt.status,
                auth_type: attempt.auth_type,
                provider_key_label: attempt.provider_key_label ?? null,
                tenant_provider_id: attempt.tenant_provider_id ?? null,
                error_message: attempt.error_message,
                error_origin: attempt.error_origin,
                error_class: attempt.error_class,
                error_http_status: attempt.error_http_status,
                duration_ms: attempt.duration_ms,
                ttft_ms: attempt.ttft_ms ?? null,
                tokens_per_second: tokensPerSecond(
                  attempt.output_tokens,
                  attempt.duration_ms,
                  attempt.ttft_ms,
                ),
                cost_usd: attempt.cost_usd,
                cost_estimated: attempt.cost_estimated === true,
                input_tokens: attempt.input_tokens,
                output_tokens: attempt.output_tokens,
                fallback_from_model: attempt.fallback_from_model,
                fallback_index: attempt.fallback_index,
                request_headers: includeHeaders ? attempt.request_headers : null,
                request_params: attempt.request_params,
                recording: recordingsByAttempt.get(attempt.id) ?? null,
                egress: attempt.egress ?? null,
                egress_hops: attempt.egress_hops ?? null,
                param_adjustments: attempt.param_adjustments ?? null,
              })),
            }
          : {}),
      },
    };
    return response;
  }

  private async loadAttemptRecordings(
    attempts: AgentMessage[],
  ): Promise<Map<string, AttemptRecordingDetail>> {
    const result = new Map<string, AttemptRecordingDetail>();
    if (!this.recordingStorage || attempts.length === 0) return result;

    await Promise.all(
      attempts.map(async (attempt) => {
        if (!attempt.recording_key) return;
        const payload = await this.loadRecording(attempt.id, attempt.recording_key);
        if (!payload) return;
        result.set(attempt.id, {
          request_body: payload.request_body,
          response_body: payload.response_body,
          wire_format: payload.wire_format,
        });
      }),
    );
    return result;
  }

  private async loadRecording(attemptId: string, storageKey: string) {
    if (!this.recordingStorage) return null;
    try {
      return await this.recordingStorage.loadRecording(storageKey);
    } catch (error) {
      this.logger.warn(
        `Failed to load Provider Attempt recording ${attemptId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }
}
