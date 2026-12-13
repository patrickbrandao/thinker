import type { ProviderEndpoint } from './provider-endpoints';
import { anthropicToolsetNames, hostedToolTypes, type AnthropicToolsetNames } from './client-tools';
import { customToolsToFunctions } from './chat-custom-tools';
import { rawCustomTools } from './cursor-chat';
import { hoistGeneratedImages, wantsImageOutput } from './media-parts';
import type { ProxyApiMode } from './proxy-types';

type JsonRecord = Record<string, unknown>;
export type EndpointFormat = ProviderEndpoint['format'];

/**
 * Endpoints that take Chat `custom` tools as they are. OpenRouter refuses them
 * ("Missing required parameter: 'tools[0].name'"), seen on 2026-12-13.
 */
const CUSTOM_TOOL_ENDPOINTS = new Set(['openai', 'openai-responses', 'openai-subscription']);

/**
 * Whether an endpoint gets the request's provider-typed tools untouched, which
 * is what running a hosted tool takes. A translated route drops them.
 */
export function keepsHostedTools(apiMode: ProxyApiMode, format: EndpointFormat): boolean {
  if (apiMode === 'messages') return format === 'anthropic';
  if (apiMode === 'responses') return format === 'chatgpt';
  return format === 'openai' || format === 'chatgpt';
}

/** Wire formats with no audio input at all. */
export function formatTakesAudio(format: EndpointFormat): boolean {
  return format !== 'anthropic' && format !== 'kiro';
}

export interface TranslatedRequest {
  body: JsonRecord;
  chatBody?: JsonRecord;
  /** Types of the hosted tools this route cannot run. */
  droppedTools: string[];
  /** What the answer needs to give the caller its own tool shapes back. */
  restore: {
    chatCustomTools?: ReadonlySet<string>;
    /** Same, but the calls stay functions with the bare input (Cursor). */
    rawCustomTools?: ReadonlySet<string>;
    anthropicToolsetNames?: AnthropicToolsetNames;
  };
  /** An image in the answer is one SSE event of several megabytes. */
  largeEvents: boolean;
}

/**
 * Last step before the adapters: what a Chat body holds that the resolved
 * endpoint does not take. A native Messages or Responses route comes back
 * untouched, and so does a Chat body without those features.
 */
export function prepareTranslatedRequest(req: {
  apiMode: ProxyApiMode;
  body: JsonRecord;
  /** Chat view of a Messages or Responses body on a cross-protocol route. */
  chatBody?: JsonRecord;
  format: EndpointFormat;
  endpointKey: string;
}): TranslatedRequest {
  const { apiMode, body, format, endpointKey } = req;
  const isChat = apiMode !== 'messages' && apiMode !== 'responses';
  const hostedImages =
    Array.isArray(body.tools) &&
    body.tools.some((tool) => (tool as { type?: unknown } | null)?.type === 'image_generation');
  const out: TranslatedRequest = {
    body,
    ...(req.chatBody ? { chatBody: req.chatBody } : {}),
    droppedTools: keepsHostedTools(apiMode, format) ? [] : hostedToolTypes(body, apiMode),
    restore: {},
    largeEvents: format === 'google' || hostedImages || wantsImageOutput(body),
  };
  if (!isChat && !req.chatBody) return out;

  // OpenRouter takes a caller's own assistant images back.
  let source = req.chatBody ?? body;
  if (!isChat || endpointKey !== 'openrouter') source = hoistGeneratedImages(source);
  const raw = isChat ? rawCustomTools(body) : undefined;
  if (raw) {
    out.restore.rawCustomTools = raw;
  } else if (isChat && !CUSTOM_TOOL_ENDPOINTS.has(endpointKey)) {
    const converted = customToolsToFunctions(source);
    source = converted.body;
    if (converted.names) out.restore.chatCustomTools = converted.names;
  }
  if (apiMode === 'messages') {
    const names = anthropicToolsetNames(body.tools);
    if (names.size > 0) out.restore.anthropicToolsetNames = names;
  }
  if (isChat) out.body = source;
  else out.chatBody = source;
  return out;
}

/** `x-thinker-dropped-tools`: tool types are short ASCII names; anything else is cut out. */
export function droppedToolsHeader(types: readonly string[] | undefined): string | null {
  if (!types?.length) return null;
  return types
    .map((type) => type.replace(/[^\x21-\x2b\x2d-\x7e]/g, ''))
    .filter(Boolean)
    .join(',')
    .slice(0, 1024);
}
