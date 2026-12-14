import type { CustomProvider } from '../../entities/custom-provider.entity';
import type { PricingEntry } from '../../model-prices/model-pricing-cache.service';
import type { ServiceOutput } from '../../model-discovery/service-models';
import type { ProviderEndpoint } from '../proxy/provider-endpoints';

/**
 * Non-chat routes served by the routed-service engine. The value is recorded
 * as the request's `api_mode` and the attempt's `service_type`.
 */
/** The request body of a provider call: JSON text, a multipart form or raw bytes. */
export type ServiceUpstreamBody = string | FormData | Buffer;

export type ServiceKind =
  | 'completions'
  | 'moderations'
  | 'ocr'
  | 'audio_translations'
  | 'embeddings'
  | 'transcriptions'
  | 'speech'
  | 'images'
  | 'classify'
  | 'segment'
  | 'search'
  | 'web_fetch'
  /** One turn of a realtime session (`routing/realtime/`), not a routed POST. */
  | 'realtime';

export interface ServiceRequest {
  /** Model as the caller named it (virtual model, catalog id or bare id); '' when left out. */
  model: string;
  stream: boolean;
  /** Small summary recorded with the attempt; never the content itself. */
  params: Record<string, unknown>;
}

/** Where one route's call goes: the connection, as far as a service needs it. */
export interface ServiceTarget {
  /** Route provider id (`mistral`, `custom:<uuid>`). */
  provider: string;
  /** Built-in endpoint key, or null for a custom provider. */
  endpointKey: string | null;
  authType: string;
  /** Model id as the provider expects it. */
  model: string;
  format: ProviderEndpoint['format'];
  /** Connection base without any API version (`https://api.openai.com`). */
  base: string;
  /** OpenAI-style API root (`https://api.openai.com/v1`); `base` for other formats. */
  apiRoot: string;
  isLocal: boolean;
  /** The endpoint sends a final usage chunk when asked with `stream_options`. */
  streamUsage: boolean;
  custom: CustomProvider | null;
}

export interface ServiceUpstream {
  url: string;
  body: ServiceUpstreamBody;
  /** Merged over the connection's auth headers. */
  headers?: Record<string, string>;
  /** Free tag the definition reads back in `read` and `streamEvent`. */
  dialect?: string;
}

export interface ServiceUsage {
  inputTokens?: number;
  outputTokens?: number;
}

export interface ServiceOutcome {
  usage?: ServiceUsage;
  /** Cost the provider itself reported (OpenRouter `usage.cost`). */
  reportedCostUsd?: number | null;
  servedModel?: string;
  upstreamId?: string;
  /** Billed units that are not tokens: pages, audio seconds, characters, images. */
  units?: number;
  /** Short note stored with the attempt (`3 page(s)`). */
  description?: string;
  /** JSON sent to the caller instead of the provider's own body. */
  clientBody?: unknown;
  /** Bytes sent to the caller instead of a JSON answer (audio decoded from JSON). */
  clientBinary?: { contentType: string; body: Buffer };
  /**
   * SSE `data:` payloads sent to a caller that asked for a stream when the
   * provider answered one JSON document; `[DONE]` is appended.
   */
  clientEvents?: unknown[];
  /** The provider answered 2xx with nothing usable: the next route is tried. */
  failure?: { status: number; message: string };
}

export interface ServiceContext<R extends ServiceRequest> {
  target: ServiceTarget;
  request: R;
  upstream: ServiceUpstream;
}

export interface ServiceCostContext<R extends ServiceRequest> extends ServiceContext<R> {
  outcome: ServiceOutcome;
  pricing: PricingEntry | undefined;
}

export interface ServiceDefinition<R extends ServiceRequest = ServiceRequest> {
  kind: ServiceKind;
  /** Name used in error messages (`OCR`, `text completions`). */
  label: string;
  timeoutMs?: number;
  /**
   * The service whose connected models serve a request without `model` (or with
   * `auto`), local ones first. Without it every request names a model.
   */
  defaultOutput?: ServiceOutput;
  /** The provider call of a route, or null when the provider has no such route. */
  upstream(target: ServiceTarget, request: R): ServiceUpstream | null;
  /** Usage (and an optional rewritten body) of a JSON answer. */
  read?(json: unknown, ctx: ServiceContext<R>): ServiceOutcome;
  /**
   * One parsed SSE `data:` payload of a streamed answer: its usage, and the
   * payload to relay when it must be rewritten for the caller.
   */
  streamEvent?(
    json: Record<string, unknown>,
    ctx: ServiceContext<R>,
  ): { usage?: ServiceUsage; reportedCostUsd?: number | null; client?: unknown } | null;
  /** Outcome of a binary answer (audio), from what was requested. */
  readBinary?(ctx: ServiceContext<R>): ServiceOutcome;
  /** Cost in USD; undefined falls back to token pricing. */
  cost?(ctx: ServiceCostContext<R>): number | null | undefined;
}

export type ServiceParseResult<R extends ServiceRequest> =
  { ok: true; request: R } | { ok: false; message: string };
