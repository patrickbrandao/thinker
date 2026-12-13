import type { IncomingHttpHeaders } from 'http';
import type { ModelFacts } from '../proxy/model-list-facts';

/**
 * Input protocols: clients that speak another vendor's native wire format.
 * Each one is a thin edge translation onto an existing `/v1` route, so keys,
 * limits, virtual models, fallbacks, recording and costs are those of that
 * route. Nothing here calls a provider.
 */

export type Json = Record<string, unknown>;
export type Out = string | Buffer;

/** Turns the route's SSE events into the client's own stream. */
export interface StreamTranslator {
  event(data: Json, eventName?: string): Out[];
  end(): Out[];
}

/** What a call becomes once its body is known. */
export interface PreparedCall {
  /** Body for the `/v1` route; undefined leaves the parsed one alone. */
  body?: Json;
  /** Another `/v1` route than the one the URL alone suggested. */
  path?: string;
  /** Answer right away, without any model (Ollama's load and unload). */
  reply?: unknown;
  /** Successful JSON answer, translated. Absent = sent as it is. */
  json?: (body: Json) => unknown;
  stream?: () => StreamTranslator;
  streamContentType?: string;
  headers?: Record<string, string>;
}

export interface ProtocolError {
  body: unknown;
  headers?: Record<string, string>;
}

/** The slice of a `/v1/models` entry the native listings are built from. */
export interface ListedModel {
  entry: {
    id: string;
    owned_by: string;
    context_length?: number;
    architecture?: { output_modalities: readonly string[] };
  };
  displayName: string;
  facts: ModelFacts;
  notChat?: boolean;
}

export type ModelListing = (entries: readonly ListedModel[]) => unknown;

/** A request recognized as one of the foreign routes. */
export interface ProtocolCall {
  /** The `/v1` route that serves it. */
  path: string;
  prepare?: (body: Json, headers: IncomingHttpHeaders) => PreparedCall;
  /** Multipart fields, renamed to the ones the `/v1` route reads. */
  form?: (fields: Json) => Json;
  /** Served by `GET /v1/models`, rendered in the client's own list shape. */
  listing?: ModelListing;
  error: (status: number, message: string, body: unknown) => ProtocolError;
}

export interface ProtocolRequest {
  method: string;
  /** Path without the query string nor a per-client prefix. */
  pathname: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  /** The per-client prefix the path came with (`gemini`, `ollama`...). */
  client: string | null;
}

export type ProtocolMatcher = (req: ProtocolRequest) => ProtocolCall | null;

/** A request the gateway cannot represent: answered in the client's own error shape. */
export class UnsupportedRequest extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export const isRecord = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export const records = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];
export const text = (value: unknown): string => (typeof value === 'string' ? value : '');
export const numberOf = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Copies the defined values only, so no `undefined` reaches a provider body. */
export function compact(values: Json): Json {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
}

export function parseArgs(raw: string): Json {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function requireModel(body: Json): string {
  const model = text(body.model) || text(body.name);
  if (!model) throw new UnsupportedRequest('model is required');
  return model;
}

/** Thinking budget in tokens as the closest effort level, the field every route maps. */
export function effortFromBudget(budget: number): string | undefined {
  if (budget < 0) return undefined;
  if (budget === 0) return 'none';
  if (budget <= 4096) return 'low';
  return budget <= 16384 ? 'medium' : 'high';
}

/** The message of any error body a `/v1` route answers. */
export function errorMessage(body: unknown, fallback: string): string {
  if (typeof body === 'string' && body) return body;
  if (!isRecord(body)) return fallback;
  if (isRecord(body.error)) return text(body.error.message) || fallback;
  return text(body.message) || text(body.error) || fallback;
}
