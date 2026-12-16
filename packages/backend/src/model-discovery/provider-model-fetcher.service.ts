import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  DiscoveredModel,
  FetcherConfig,
  LongContextPricing,
  contextWindowFields,
} from './model-fetcher';
import { parseModalities } from './model-capabilities';
import {
  parseCohere,
  parseDeepgram,
  parseElevenLabs,
  parseJina,
  tavilyModels,
  voyageModels,
} from './media-provider-parsers';
import {
  asServiceModel,
  providerServes,
  SERVICE_OUTPUTS,
  serviceOutputFromId,
  serviceOutputOf,
  type ServiceOutput,
} from './service-models';
import { OLLAMA_CLOUD_HOST, OLLAMA_HOST } from '../common/constants/ollama';
import {
  CODEX_CLI_ORIGINATOR,
  CODEX_CLI_USER_AGENT,
  CODEX_CLI_VERSION,
  COPILOT_EDITOR_VERSION,
  COPILOT_PLUGIN_VERSION,
  GROK_CLI_HEADERS,
  GROK_CLI_PROXY_BASE,
  OPENCODE_FREE_KEY,
  OPENCODE_USER_AGENT,
  buildClaudeCodeSubscriptionHeaders,
} from '../common/constants/subscription-clients';
import {
  normalizeMinimaxSubscriptionBaseUrl,
  normalizeProviderBaseUrl,
} from '../routing/provider-base-url';
import {
  getQwenCompatibleBaseUrl,
  isQwenResolvedEndpoint,
  normalizeQwenCompatibleBaseUrl,
} from '../routing/qwen-region';
import { errorMessageFrom } from '../live-session/live-wire';
import { anthropicWorkspaceHeaders } from '../routing/anthropic-workspace';
import {
  getBedrockControlPlaneBaseUrl,
  getBedrockMantleBaseUrl,
  isBedrockProvider,
  isBedrockRegion,
  normalizeBedrockMantleBaseUrl,
} from '../routing/bedrock-region';
import { authorizeCloudRequest } from '../routing/cloud-credentials/authorize-request';
import {
  cloudSafeHeaders,
  isCloudCredential,
} from '../routing/cloud-credentials/cloud-credentials';
import { getBedrockRuntimeSupportedEndpoints } from '../routing/bedrock-runtime-capabilities';
import {
  getXiaomiTokenPlanBaseUrl,
  isXiaomiProviderId,
  isXiaomiTokenPlanRegion,
  normalizeXiaomiTokenPlanBaseUrl,
} from '../routing/xiaomi-region';
import { getZaiCodingPlanBaseUrl, normalizeZaiCodingPlanBaseUrl } from '../routing/zai-region';
import { buildLocalServerHeaders, getLocalServerBaseUrl } from '../common/constants/local-servers';
import { MINIMAX_BASE_URLS } from '../routing/oauth/minimax/minimax-oauth-helpers';
import {
  OPENCODE_CATALOG_URLS,
  OpencodeCatalogService,
  parseOpencodeCatalog,
  type OpencodeCatalogEntry,
  type OpencodeCatalogProvider,
} from './opencode-catalog.service';
import {
  ATLAS_CLOUD_BASE,
  EDEN_AI_BASE,
  PROVIDER_ENDPOINTS,
  REQUESTY_BASE,
} from '../routing/proxy/provider-endpoints';
import {
  buildKiroHeaders,
  KIRO_BASE_URL,
  KIRO_MODELS_TARGET,
  parseKiroModels,
} from '../routing/proxy/kiro-adapter';
import {
  getSubscriptionCapabilities,
  getSubscriptionKnownModels,
  knownModelRetirement,
  normalizeRetiresAt,
  META_MODEL_API_CONTEXT_WINDOW,
  META_MODEL_API_MODEL_BY_ID,
  type ModelCapability,
  type ModelModality,
} from 'thinker-shared';
import {
  builtInProviderUrl,
  fetchProviderUrl,
  type ResolvedProviderUrl,
} from '../routing/provider-urls/provider-url-scope';
import {
  MAX_MODELS_BODY_BYTES,
  MAX_REFUSAL_BODY_BYTES,
  readJsonCapped,
  readTextCapped,
} from './read-capped-body';

export const FETCH_TIMEOUT_MS = 5000;
export { MAX_MODELS_BODY_BYTES };
const ANTHROPIC_DEFAULT_CONTEXT = 200000;
const BYTEPLUS_CODING_MODELS_URL = 'https://ark.ap-southeast.bytepluses.com/api/coding/v3/models';
const GEMINI_DEFAULT_CONTEXT = 1000000;
const MINIMAX_SUBSCRIPTION_MODELS_URL = 'https://api.minimax.io/anthropic/v1/models?limit=100';
const COMMAND_CODE_MODELS_URL = 'https://api.commandcode.ai/provider/v1/models';
const XIAOMI_MIMO_MODELS_URL = 'https://api.xiaomimimo.com/v1/models';
const XIAOMI_TOKEN_PLAN_MODELS_URL = `${getXiaomiTokenPlanBaseUrl()}/v1/models`;
const QWEN_TOKEN_PLAN_MODELS_URL =
  'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models';
const QWEN_TOKEN_PLAN_CONTEXT_WINDOW = 991000;
const KILO_GATEWAY_BASE = 'https://api.kilo.ai/api/gateway';
const FIREWORKS_MODELS_URL = 'https://api.fireworks.ai/v1/accounts/fireworks/models';
const HUGGING_FACE_MODELS_URL = 'https://router.huggingface.co/v1/models';
const FIREWORKS_MODELS_PAGE_SIZE = 200;
const FIREWORKS_MODELS_MAX_PAGES = 20;
const NOUS_PORTAL_MODELS_URL = 'https://inference-api.nousresearch.com/v1/models';
const PIONEER_MODELS_URL = 'https://api.fastino.ai/v1/models';
const PIONEER_BASE_MODELS_URL = 'https://api.fastino.ai/v1/base-models';
const META_MODELS_URL = 'https://api.meta.ai/v1/models';
// Same host the ClinePass inference endpoint uses, so discovery only talks to
// the provider the operator configured (ADR 0003).
const CLINE_PASS_RECOMMENDED_MODELS_URL = `${PROVIDER_ENDPOINTS['cline-pass'].baseUrl}/api/v1/ai/cline/recommended-models`;
const COPILOT_AI_CREDIT_USD = 0.01;

/* ── Generic parser factory ── */

interface ModelParserConfig<T> {
  arrayKey: string;
  filter: (entry: T) => boolean;
  getId: (entry: T) => string;
  getDisplayName: (entry: T, id: string) => string;
  contextWindow?: number | ((entry: T) => number | null | undefined);
  contextWindowSource?: (entry: T) => DiscoveredModel['contextWindowSource'];
  inputPricePerToken?: number | null;
  outputPricePerToken?: number | null;
  capabilityReasoning?: boolean;
  capabilityCode?: boolean | ((entry: T) => boolean);
  inputModalities?: PerEntry<T, readonly ModelModality[] | undefined>;
  outputModalities?: PerEntry<T, readonly ModelModality[] | undefined>;
  supportedEndpoints?: (entry: T) => readonly string[] | undefined;
  /** Announced retirement date the listing reports (any form normalizeRetiresAt reads). */
  retiresAt?: (entry: T) => unknown;
  qualityScore?: number;
}

type PerEntry<T, V> = V | ((entry: T) => V);

function resolvePerEntry<T, V>(value: PerEntry<T, V>, entry: T): V {
  return typeof value === 'function' ? (value as (entry: T) => V)(entry) : value;
}

function createModelParser<T>(
  config: ModelParserConfig<T>,
): (body: unknown, provider: string) => DiscoveredModel[] {
  return (body: unknown, provider: string): DiscoveredModel[] => {
    const arr = (body as Record<string, unknown>)?.[config.arrayKey];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((m: unknown) => config.filter(m as T))
      .map((m: unknown) => {
        const entry = m as T;
        const id = config.getId(entry);
        const ctxVal = config.contextWindow;
        const ctx = contextWindowFields(typeof ctxVal === 'function' ? ctxVal(entry) : ctxVal);
        const contextWindowSource = ctx.contextWindowSource ?? config.contextWindowSource?.(entry);
        const supportedEndpoints = config.supportedEndpoints?.(entry);
        const inputModalities = resolvePerEntry(config.inputModalities, entry);
        const outputModalities = resolvePerEntry(config.outputModalities, entry);
        const retiresAt = config.retiresAt ? normalizeRetiresAt(config.retiresAt(entry)) : null;
        return {
          id,
          displayName: config.getDisplayName(entry, id),
          provider,
          contextWindow: ctx.contextWindow,
          ...(contextWindowSource ? { contextWindowSource } : {}),
          inputPricePerToken: config.inputPricePerToken ?? null,
          outputPricePerToken: config.outputPricePerToken ?? null,
          capabilityReasoning: config.capabilityReasoning ?? false,
          capabilityCode:
            typeof config.capabilityCode === 'function'
              ? config.capabilityCode(entry)
              : (config.capabilityCode ?? false),
          ...(inputModalities ? { inputModalities } : {}),
          ...(outputModalities ? { outputModalities } : {}),
          ...(supportedEndpoints && supportedEndpoints.length > 0 ? { supportedEndpoints } : {}),
          ...(retiresAt ? { retiresAt } : {}),
          qualityScore: config.qualityScore ?? 3,
        };
      });
  };
}

function getStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const strings = value.filter((entry): entry is string => typeof entry === 'string');
  return strings.length > 0 ? strings : undefined;
}

/* ── Shared OpenAI-compatible parser ── */

interface OpenAIModelEntry {
  id: string;
  object?: string;
  owned_by?: string;
  supported_endpoints?: unknown;
  /** Non-standard, but sent by some OpenAI-compatible providers (e.g. Groq). */
  input_modalities?: unknown;
  output_modalities?: unknown;
  /** Sent by llama.cpp (since b11361) and OpenRouter-style gateways. */
  architecture?: {
    input_modalities?: unknown;
    output_modalities?: unknown;
  };
}

interface PioneerModelEntry extends OpenAIModelEntry {
  display_name?: string;
  context_length?: number;
}

interface PioneerBaseModelEntry {
  id: string;
  label?: string;
  context_window?: number;
  input_price_per_million?: number | null;
  output_price_per_million?: number | null;
  supports_inference?: boolean;
  is_chat_model?: boolean;
  /** `decoder` (chat), `encoder`, `systemone`, ... */
  task_type?: string;
  supports_image_input?: boolean;
}

interface CommandCodeModelEntry extends OpenAIModelEntry {
  name?: string;
  context_length?: number;
}

interface HuggingFaceProviderEntry {
  status?: string;
  context_length?: number;
  pricing?: {
    input?: number;
    output?: number;
  };
  supports_tools?: boolean;
  throughput?: number;
}

interface HuggingFaceModelEntry extends OpenAIModelEntry {
  architecture?: {
    input_modalities?: unknown;
    output_modalities?: unknown;
  };
  providers?: unknown;
}

const parseOpenAI = createModelParser<OpenAIModelEntry>({
  arrayKey: 'data',
  filter: (entry) => typeof entry.id === 'string' && entry.id.length > 0,
  getId: (entry) => entry.id,
  getDisplayName: (_entry, id) => id,
  inputModalities: (entry) =>
    parseModalities(entry.input_modalities ?? entry.architecture?.input_modalities),
  outputModalities: (entry) =>
    parseModalities(entry.output_modalities ?? entry.architecture?.output_modalities),
});

interface BedrockInferenceProfileEntry {
  inferenceProfileId: string;
  status: string;
}

/**
 * CRIS profiles Bedrock Runtime serves (catalogued or verified Claude): exactly
 * those with at least one supported Thinker endpoint.
 */
const isBedrockRuntimeProfile = (id: string): boolean =>
  getBedrockRuntimeSupportedEndpoints(id).length > 0;

/** Active CRIS profiles from `ListInferenceProfiles` that Bedrock Runtime serves. */
const parseBedrockCrisProfiles = createModelParser<BedrockInferenceProfileEntry>({
  arrayKey: 'inferenceProfileSummaries',
  filter: (entry) => entry.status === 'ACTIVE' && isBedrockRuntimeProfile(entry.inferenceProfileId),
  getId: (entry) => entry.inferenceProfileId,
  getDisplayName: (_entry, id) => id,
  supportedEndpoints: (entry) => getBedrockRuntimeSupportedEndpoints(entry.inferenceProfileId),
});

const parsePioneer = createModelParser<PioneerModelEntry>({
  arrayKey: 'data',
  filter: (entry) => typeof entry.id === 'string' && entry.id.length > 0,
  getId: (entry) => entry.id,
  getDisplayName: (entry, id) => entry.display_name || id,
  contextWindow: (entry) => entry.context_length,
});

function perMillionToPerToken(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value / 1_000_000
    : null;
}

function fastestLiveHuggingFaceProvider(value: unknown): HuggingFaceProviderEntry | undefined {
  if (!Array.isArray(value)) return undefined;
  const live = value.filter(
    (provider): provider is HuggingFaceProviderEntry =>
      !!provider && typeof provider === 'object' && provider.status === 'live',
  );
  return live.reduce<HuggingFaceProviderEntry | undefined>((fastest, provider) => {
    if (!fastest) return provider;
    const throughput =
      typeof provider.throughput === 'number' && Number.isFinite(provider.throughput)
        ? provider.throughput
        : -1;
    const fastestThroughput =
      typeof fastest.throughput === 'number' && Number.isFinite(fastest.throughput)
        ? fastest.throughput
        : -1;
    return throughput > fastestThroughput ? provider : fastest;
  }, undefined);
}

function parseHuggingFace(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown[] })?.data;
  if (!Array.isArray(data)) return [];

  return data.flatMap((raw): DiscoveredModel[] => {
    const entry = raw as HuggingFaceModelEntry;
    if (typeof entry.id !== 'string' || entry.id.length === 0) return [];
    const fastest = fastestLiveHuggingFaceProvider(entry.providers);
    if (!fastest) return [];
    // `:fastest` may land on a provider that publishes no price or context;
    // estimate from another live provider rather than show the model as free
    // (api-huggingface G2).
    const live = (Array.isArray(entry.providers) ? entry.providers : []).filter(
      (p): p is HuggingFaceProviderEntry => !!p && typeof p === 'object' && p.status === 'live',
    );
    const priced = fastest.pricing ? fastest : live.find((p) => p.pricing);
    const contextLength =
      fastest.context_length ??
      live.find((p) => typeof p.context_length === 'number')?.context_length;

    const inputModalities = parseModalities(entry.architecture?.input_modalities);
    const outputModalities = parseModalities(entry.architecture?.output_modalities);
    const capabilities: ModelCapability[] = [];
    for (const modality of [...(inputModalities ?? []), ...(outputModalities ?? [])]) {
      if (!capabilities.includes(modality)) capabilities.push(modality);
    }
    capabilities.push('stream');
    if (fastest.supports_tools === true) capabilities.push('tools');

    return [
      {
        id: entry.id,
        displayName: entry.id,
        provider,
        ...contextWindowFields(contextLength),
        inputPricePerToken: perMillionToPerToken(priced?.pricing?.input),
        outputPricePerToken: perMillionToPerToken(priced?.pricing?.output),
        capabilityReasoning: false,
        capabilityCode: fastest.supports_tools === true,
        capabilities,
        ...(inputModalities ? { inputModalities } : {}),
        ...(outputModalities ? { outputModalities } : {}),
        qualityScore: 3,
      },
    ];
  });
}

function parsePioneerBaseCatalog(body: unknown): Map<string, PioneerBaseModelEntry> {
  const models = (body as { models?: unknown[] })?.models;
  const byId = new Map<string, PioneerBaseModelEntry>();
  if (!Array.isArray(models)) return byId;
  for (const model of models) {
    const entry = model as PioneerBaseModelEntry;
    if (typeof entry.id !== 'string' || entry.id.length === 0) continue;
    byId.set(entry.id, entry);
  }
  return byId;
}

function enrichPioneerModels(
  models: DiscoveredModel[],
  catalog: Map<string, PioneerBaseModelEntry>,
): DiscoveredModel[] {
  // Keep `decoder` (chat) and `systemone` (decisions) base models; drop encoders.
  // Models absent from the catalog (fine-tunes) stay (api-pioneer G4).
  const kept = models.filter((model) => {
    const base = catalog.get(model.id);
    if (!base) return true;
    return (
      typeof base.task_type !== 'string' ||
      base.task_type === 'decoder' ||
      base.task_type === 'systemone'
    );
  });
  return kept.map((model) => {
    const base = catalog.get(model.id);
    if (!base) return model;
    const isDecision = base.task_type === 'systemone';
    return {
      ...model,
      displayName: base.label || model.displayName,
      contextWindow: base.context_window ?? model.contextWindow,
      inputPricePerToken:
        perMillionToPerToken(base.input_price_per_million) ?? (isDecision ? 4e-8 : null),
      outputPricePerToken: isDecision ? 0 : perMillionToPerToken(base.output_price_per_million),
      capabilityCode: isDecision
        ? false
        : base.is_chat_model !== false
          ? model.capabilityCode
          : false,
      ...(base.supports_image_input ? { inputModalities: ['text', 'image'] as const } : {}),
      ...(isDecision ? { outputModalities: ['decisions'] as const } : {}),
    };
  });
}

const parseCommandCode = createModelParser<CommandCodeModelEntry>({
  arrayKey: 'data',
  filter: (entry) => typeof entry.id === 'string' && entry.id.length > 0,
  getId: (entry) => `commandcode/${entry.id}`,
  getDisplayName: (entry, id) => entry.name || id,
  contextWindow: (entry) => entry.context_length,
  capabilityCode: true,
});

// `/api/coding/v3/models` is already scoped to the plan, so everything it lists
// is usable; `knownModels` is only the fallback when the listing fails (sub-byteplus G1).
const parseBytePlusCodingPlan = (body: unknown, provider: string): DiscoveredModel[] =>
  parseOpenAI(body, provider);

const parseQwenTokenPlan = createModelParser<OpenAIModelEntry>({
  arrayKey: 'data',
  filter: (entry) => typeof entry.id === 'string' && entry.id.length > 0,
  getId: (entry) => entry.id,
  getDisplayName: (_entry, id) => id,
  contextWindow: QWEN_TOKEN_PLAN_CONTEXT_WINDOW,
  inputPricePerToken: 0,
  outputPricePerToken: 0,
});

const XIAOMI_MIMO_CONTEXT_WINDOWS = new Map<string, number>([
  ['mimo-v2.6-pro', 1048576],
  ['mimo-v2.6-flash', 1048576],
  ['mimo-v2.6-pro-ultraspeed', 1048576],
  ['mimo-v2.5-pro', 1048576],
  ['mimo-v2-pro', 1048576],
  ['mimo-v2.5', 1048576],
  ['mimo-v2-omni', 262144],
  ['mimo-v2-flash', 262144],
]);

const parseXiaomiMimo = createModelParser<OpenAIModelEntry>({
  arrayKey: 'data',
  filter: (entry) => typeof entry.id === 'string' && entry.id.startsWith('mimo-v'),
  getId: (entry) => entry.id,
  getDisplayName: (_entry, id) => id,
  contextWindow: (entry) => XIAOMI_MIMO_CONTEXT_WINDOWS.get(entry.id),
  capabilityCode: true,
});

const parseMeta = createModelParser<OpenAIModelEntry>({
  arrayKey: 'data',
  filter: (entry) => typeof entry.id === 'string' && META_MODEL_API_MODEL_BY_ID.has(entry.id),
  getId: (entry) => entry.id,
  getDisplayName: (_entry, id) => META_MODEL_API_MODEL_BY_ID.get(id)?.displayName ?? id,
  contextWindow: META_MODEL_API_CONTEXT_WINDOW,
  capabilityReasoning: true,
  capabilityCode: true,
  inputModalities: ['text', 'image', 'audio', 'video'],
  outputModalities: ['text'],
});

/* ── OpenAI-specific structural filters (not non-chat) ── */

/** Date-suffixed snapshots returned by OpenAI (e.g. gpt-4o-mini-2024-07-18). */
const OPENAI_DATE_SUFFIX_RE = /-\d{4}-\d{2}-\d{2}$/;

/**
 * OpenAI chat models that also answer `POST /v1/decisions`. `GET /v1/models`
 * has no field for it; the decisions guide names this one only.
 */
const OPENAI_DECISION_MODELS: ReadonlySet<string> = new Set(['gpt-6-luna']);

function parseOpenAIDeduped(body: unknown, provider: string): DiscoveredModel[] {
  const parsed = parseOpenAI(body, provider).map((m) =>
    OPENAI_DECISION_MODELS.has(m.id)
      ? { ...m, outputModalities: ['text', 'decisions'] as const }
      : m,
  );
  // Deduplicate: if both an alias (gpt-4o-mini) and a dated snapshot
  // (gpt-4o-mini-2024-07-18) exist, keep only the alias.
  const ids = new Set(parsed.map((m) => m.id));
  return parsed.filter((m) => {
    if (!OPENAI_DATE_SUFFIX_RE.test(m.id)) return true;
    const alias = m.id.replace(OPENAI_DATE_SUFFIX_RE, '');
    return !ids.has(alias);
  });
}

function parseOpenAIDedupedById(body: unknown, provider: string): DiscoveredModel[] {
  const parsed = parseOpenAI(body, provider);
  const seen = new Set<string>();
  return parsed.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
}

/* ── Universal non-chat model filter ── */

/**
 * Non-chat patterns common across ALL providers. Models matching these
 * are not compatible with /v1/chat/completions and must be filtered out.
 * Covers: embeddings, TTS, speech recognition, image generation, audio.
 */
export const UNIVERSAL_NON_CHAT_RE =
  /(?:embed|tts|whisper|dall-e|imagen|cogview|wanx|sambert|paraformer|text-embedding|speech-to|voice-|audio-turbo)/i;

/**
 * Provider-specific non-chat patterns that supplement the universal filter.
 * Keyed by the config key used in PROVIDER_CONFIGS.
 */
export const PROVIDER_NON_CHAT: Record<string, RegExp> = {
  openai:
    /(?:moderation|davinci|babbage|^text-|realtime|-transcribe|^sora|^gpt-3\.5-turbo-instruct|audio|^chatgpt-image|^gpt-image-|search-api|^gpt-live-)/i,
  'openai-subscription':
    /(?:moderation|davinci|babbage|^text-|realtime|-transcribe|^sora|audio|^chatgpt-image|^gpt-image-|^gpt-live-)/i,
  // `flash-lite-preview-MM-YYYY` matches deprecated dated snapshots
  // (e.g. gemini-2.5-flash-lite-preview-09-2025). The unsuffixed
  // `gemini-3.1-flash-lite-preview` is the canonical preview alias and
  // must NOT be filtered.
  gemini:
    /(?:^aqs-|nano-banana|^deep-research|computer-use|^lyria|^gemini-2\.0-flash-lite$|flash-lite-preview-\d{2}-\d{4}$|robotics|^gemini-omni|transcribe)/i,
  // Vertex serves the same non-chat families as the Gemini API, plus Imagen
  // and Veo under their own names.
  vertex:
    /(?:^aqs-|nano-banana|^deep-research|computer-use|^lyria|^imagen|^veo|robotics|flash-lite-preview-\d{2}-\d{4}$)/i,
  mistral:
    /(?:^mistral-ocr|moderation|voxtral-.*-(?:transcribe|realtime)|^labs-|^mistral-vibe-cli)/i,
  'mistral-subscription': /(?:^mistral-ocr|moderation|voxtral-.*-(?:transcribe|realtime)|^labs-)/i,
  // Groq filters:
  //  - compound family: server-side router/agent product (compound,
  //    compound-mini, compound-beta). Not a model the user picks directly,
  //    and OpenRouter's cache surfaces it with the wrong attribution if we
  //    let it through. Match start-of-string, slash-prefixed (models.dev
  //    returns `groq/compound`), and hyphen-prefixed forms.
  //  - prompt-guard: small Llama classifier, not a chat model.
  //  - orpheus: text-to-speech, not chat.
  // Note: do NOT block "safeguard" — Groq's gpt-oss-safeguard-20b is a chat
  // model the user can call.
  groq: /(?:(?:^|\/|-)compound|prompt-guard|orpheus)/i,
  fireworks:
    /(?:flux|stable-diffusion|image|embedding|rerank|speech|audio|whisper|tts|upscaler|controlnet)/i,
  nvidia:
    /(?:flux|cosmos|detector|gliner|calibration|embed|retriever|parse|tts|translate|safety|guard|reward|nvclip|vila|neva)/i,
  xiaomi: /(?:asr|tts)/i,
  'xiaomi-subscription': /(?:asr|tts)/i,
  'qwen-subscription': /(?:^qwen-image-|^wan.*(?:image|video)|^happyhorse-|^qwen-audio-)/i,
  xai: /imagine/i,
  // The Coding Plan listing also carries image/video generators.
  byteplus: /(?:seedream|seedance|seededit|-t2i|-i2v|-t2v)/i,
  copilot: /accounts\/[^/]+\/routers\//i,
  bedrock: /(?:^|[./])voxtral-/i,
  pioneer: /(?:gliner|gliguard|privacy-filter)/i,
};

/**
 * Exact model IDs to block per provider. Use ONLY when no regex pattern
 * or metadata field can catch the model. Document WHY each entry exists.
 */
export const PROVIDER_BLOCKLIST: Record<string, ReadonlySet<string>> = {
  'openai-subscription': new Set([
    'gpt-5.3-codex', // ChatGPT Codex returns 400: not supported with a ChatGPT account
    'gpt-5.2-codex', // ChatGPT Codex returns 400: not supported with a ChatGPT account
    'gpt-5.2', // ChatGPT Codex returns 400: not supported with a ChatGPT account
    'gpt-5.1-codex-max', // ChatGPT Codex returns 400: not supported with a ChatGPT account
    'gpt-5.1-codex', // ChatGPT Codex returns 400: not supported with a ChatGPT account
  ]),
  mistral: new Set([
    'voxtral-mini-2602', // Invalid model returned by API; not a real chat endpoint
  ]),
  'mistral-subscription': new Set([
    'voxtral-mini-2602', // Invalid model returned by API; not a real chat endpoint
  ]),
};

/**
 * True once a model's announced retirement date passed (`KNOWN_MODEL_RETIREMENTS`
 * in thinker-shared): the id answers 404, so discovery stops offering it.
 * `configKey` is a provider id or `<provider>-subscription`.
 */
function isRetired(configKey: string, modelId: string, now = Date.now()): boolean {
  const subscription = configKey.endsWith('-subscription');
  const provider = subscription ? configKey.slice(0, -'-subscription'.length) : configKey;
  const date = knownModelRetirement(provider, subscription ? 'subscription' : null, modelId);
  return !!date && Date.parse(date) <= now;
}

/**
 * Drop the models no Thinker route serves. Embedding, rerank and transcription
 * models stay, typed by `outputModalities`, where their route reaches the
 * provider (`service-models.ts`).
 */
export function filterNonChatModels(
  models: DiscoveredModel[],
  configKey: string,
): DiscoveredModel[] {
  const providerFilter = PROVIDER_NON_CHAT[configKey];
  const blocklist = PROVIDER_BLOCKLIST[configKey];
  return models.flatMap((m) => {
    // Decision models are first-class citizens routed via /v1/systemone and /v1/decisions.
    if (m.outputModalities?.includes('decisions')) return [m];
    if (isRetired(configKey, m.id)) return [];
    if (blocklist && blocklist.has(m.id)) return [];
    const stated = serviceOutputOf(m);
    if (stated) return providerServes(configKey, stated) ? [asServiceModel(m, stated)] : [];
    const named = serviceOutputFromId(configKey, m.id);
    if (named) return [asServiceModel(m, named)];
    if (UNIVERSAL_NON_CHAT_RE.test(m.id)) return [];
    if (providerFilter && providerFilter.test(m.id)) return [];
    return [m];
  });
}

/** `{ retiresAt }` when the listing reports a usable date, else nothing. */
function retiresAtField(value: unknown): { retiresAt?: string } {
  const retiresAt = normalizeRetiresAt(value);
  return retiresAt ? { retiresAt } : {};
}

function bearerHeaders(key: string): Record<string, string> {
  return { Authorization: `Bearer ${key}` };
}

function pioneerHeaders(key: string): Record<string, string> {
  return { 'X-API-Key': key };
}

/* ── Provider-specific parsers ── */

interface MistralModelEntry {
  id: string;
  object?: string;
  owned_by?: string;
  capabilities?: {
    completion_chat?: boolean;
  };
  deprecation?: string | null;
}

const parseMistral = createModelParser<MistralModelEntry>({
  arrayKey: 'data',
  filter: (entry) => {
    if (typeof entry.id !== 'string' || entry.id.length === 0) return false;
    // Deprecated models keep answering until retirement (api-mistral G3).
    if (entry.deprecation != null) {
      const retiresAt = Date.parse(String(entry.deprecation));
      if (!Number.isFinite(retiresAt) || retiresAt <= Date.now()) return false;
    }
    if (entry.capabilities && entry.capabilities.completion_chat === false) {
      return serviceOutputFromId('mistral', entry.id) !== null;
    }
    return true;
  },
  getId: (entry) => entry.id,
  getDisplayName: (_entry, id) => id,
  retiresAt: (entry) => entry.deprecation,
});

const parseMistralVibeSubscription = (body: unknown, provider: string): DiscoveredModel[] => {
  const known = new Set(getSubscriptionKnownModels('mistral') ?? []);
  return parseMistral(body, provider).filter((model) => known.has(model.id));
};

interface AnthropicModelEntry {
  id: string;
  display_name?: string;
  type?: string;
  /** Per-model input window (api-anthropic G1). */
  max_input_tokens?: number;
  lifecycle?: string;
  retires_at?: string | null;
}

const parseAnthropic = createModelParser<AnthropicModelEntry>({
  arrayKey: 'data',
  filter: (entry) =>
    typeof entry.id === 'string' && entry.type === 'model' && entry.lifecycle !== 'retired',
  getId: (entry) => entry.id,
  getDisplayName: (entry, id) => entry.display_name || id,
  contextWindow: (entry) =>
    typeof entry.max_input_tokens === 'number' && entry.max_input_tokens > 0
      ? entry.max_input_tokens
      : ANTHROPIC_DEFAULT_CONTEXT,
  retiresAt: (entry) => entry.retires_at,
});

interface GroqModelEntry extends OpenAIModelEntry {
  context_window?: number;
}

// Groq's /models carries the window per model (api-groq G2).
const parseGroq = createModelParser<GroqModelEntry>({
  arrayKey: 'data',
  filter: (entry) => typeof entry.id === 'string' && entry.id.length > 0,
  getId: (entry) => entry.id,
  getDisplayName: (_entry, id) => id,
  contextWindow: (entry) =>
    typeof entry.context_window === 'number' && entry.context_window > 0
      ? entry.context_window
      : undefined,
  inputModalities: (entry) => parseModalities(entry.input_modalities),
  outputModalities: (entry) => parseModalities(entry.output_modalities),
});

interface GeminiModelEntry {
  name: string;
  displayName?: string;
  supportedGenerationMethods?: string[];
  inputTokenLimit?: number;
  thinking?: boolean;
}

const GEMINI_VERSION_SUFFIX_RE = /-\d{3}$/;
/** Served by `/v1beta/decisions`, not by `generateContent`. */
const GEMINI_DECISION_RE = /^models\/gemini-decision-/;

function parseGemini(body: unknown, provider: string): DiscoveredModel[] {
  const models = (body as { models?: unknown[] })?.models;
  if (!Array.isArray(models)) return [];
  const parsed = models
    .filter((m: unknown) => {
      const entry = m as GeminiModelEntry;
      if (typeof entry.name !== 'string') return false;
      if (GEMINI_DECISION_RE.test(entry.name)) return true;
      const methods = entry.supportedGenerationMethods;
      return Array.isArray(methods) && methods.includes('generateContent');
    })
    .map((m: unknown) => {
      const entry = m as GeminiModelEntry;
      // name is like "models/gemini-2.5-pro" — strip prefix
      const id = entry.name.replace(/^models\//, '');
      const isDecision = GEMINI_DECISION_RE.test(entry.name);
      return {
        ...(isDecision
          ? {
              inputModalities: ['text', 'image', 'audio', 'video'] as const,
              outputModalities: ['decisions'] as const,
            }
          : {}),
        id,
        displayName: entry.displayName || id,
        provider,
        contextWindow: entry.inputTokenLimit ?? GEMINI_DEFAULT_CONTEXT,
        inputPricePerToken: null,
        outputPricePerToken: null,
        capabilityReasoning: entry.thinking === true,
        capabilityCode: false,
        qualityScore: 3,
      };
    });

  // Deduplicate: if both an alias (gemini-2.0-flash) and a versioned
  // variant (gemini-2.0-flash-001) exist, keep only the alias.
  const ids = new Set(parsed.map((m) => m.id));
  return parsed.filter((m) => {
    if (!GEMINI_VERSION_SUFFIX_RE.test(m.id)) return true;
    const alias = m.id.replace(GEMINI_VERSION_SUFFIX_RE, '');
    return !ids.has(alias);
  });
}

interface OpenRouterModelEntry {
  id: string;
  name?: string;
  expiration_date?: string | null;
  context_length?: number;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: OpenRouterStylePricing;
}

interface FireworksModelEntry {
  name: string;
  displayName?: string;
  contextLength?: number;
  supportsServerless?: boolean;
  supportsTools?: boolean;
}

const parseFireworks = createModelParser<FireworksModelEntry>({
  arrayKey: 'models',
  filter: (entry) =>
    typeof entry.name === 'string' && entry.name.length > 0 && entry.supportsServerless !== false,
  getId: (entry) => entry.name,
  getDisplayName: (entry, id) => entry.displayName || id,
  contextWindow: (entry) => entry.contextLength,
  capabilityCode: (entry) => entry.supportsTools === true,
});

function parseOpenRouter(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown[] })?.data;
  if (!Array.isArray(data)) return [];
  return data
    .filter((m: unknown) => {
      const entry = m as OpenRouterModelEntry;
      if (typeof entry.id !== 'string') return false;
      // `:batch` variants are only served through OpenRouter's async Batch API,
      // never through the synchronous chat completions proxy — listing them
      // advertises models that are guaranteed to 404.
      if (entry.id.endsWith(':batch')) return false;
      // Models past `expiration_date` are retired (api-nous G2).
      if (typeof entry.expiration_date === 'string') {
        const expiresAt = Date.parse(entry.expiration_date);
        if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return false;
      }
      const output = entry.architecture?.output_modalities?.map((o) => o.toLowerCase());
      if (
        output &&
        output.length > 0 &&
        !output.every((o) => o === 'text' || o === 'decisions' || o === 'decision') &&
        !(output.length === 1 && (SERVICE_OUTPUTS as readonly string[]).includes(output[0]!))
      ) {
        return false;
      }
      return true;
    })
    .map((m: unknown) => {
      const entry = m as OpenRouterModelEntry;
      // Some rerankers are billed per call, with token prices of zero: not free.
      const perCall = Number(entry.pricing?.request) > 0 && Number(entry.pricing?.prompt) === 0;
      const prompt = entry.pricing?.prompt && !perCall ? Number(entry.pricing.prompt) : null;
      const completion =
        entry.pricing?.completion && !perCall ? Number(entry.pricing.completion) : null;
      const inputModalities = parseModalities(entry.architecture?.input_modalities);
      const outputModalities = parseModalities(entry.architecture?.output_modalities);
      return {
        id: entry.id,
        displayName: entry.name || entry.id,
        provider,
        ...contextWindowFields(entry.context_length),
        inputPricePerToken:
          prompt !== null && Number.isFinite(prompt) && prompt >= 0 ? prompt : null,
        outputPricePerToken:
          completion !== null && Number.isFinite(completion) && completion >= 0 ? completion : null,
        ...openRouterCachePrices(entry.pricing),
        ...retiresAtField(entry.expiration_date),
        capabilityReasoning: false,
        capabilityCode: false,
        ...(inputModalities ? { inputModalities } : {}),
        ...(outputModalities ? { outputModalities } : {}),
        qualityScore: 3,
      };
    });
}

/** OpenRouter-style `pricing` (Kilo, Nous, OpenRouter): per-token strings. */
interface OpenRouterStylePricing {
  prompt?: string;
  completion?: string;
  /** Price per call. */
  request?: string;
  input_cache_read?: string;
  input_cache_write?: string;
}

/** Cache read/write rates of an OpenRouter-style `pricing` (api-kilo G1, api-nous G1). */
function openRouterCachePrices(
  pricing: OpenRouterStylePricing | undefined,
): Pick<DiscoveredModel, 'cacheReadPricePerToken' | 'cacheWritePricePerToken'> {
  const read = Number(pricing?.input_cache_read);
  const write = Number(pricing?.input_cache_write);
  return {
    ...(pricing?.input_cache_read && Number.isFinite(read) && read >= 0
      ? { cacheReadPricePerToken: read }
      : {}),
    ...(pricing?.input_cache_write && Number.isFinite(write) && write >= 0
      ? { cacheWritePricePerToken: write }
      : {}),
  };
}

interface KiloModelEntry {
  id: string;
  expiration_date?: string | null;
  name?: string;
  context_length?: number;
  architecture?: { output_modalities?: string[] };
  top_provider?: { context_length?: number };
  pricing?: OpenRouterStylePricing;
  supported_parameters?: string[];
}

function parseKilo(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown[] })?.data;
  if (!Array.isArray(data)) return [];
  return data
    .filter((m: unknown) => {
      const entry = m as KiloModelEntry;
      if (typeof entry.id !== 'string' || entry.id.length === 0) return false;
      // Expired models are retired by the gateway (api-kilo G2).
      if (typeof entry.expiration_date === 'string') {
        const expiresAt = Date.parse(entry.expiration_date);
        if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return false;
      }
      const output = entry.architecture?.output_modalities?.map((o) => o.toLowerCase());
      if (
        output &&
        output.length > 0 &&
        !output.every((o) => o === 'text' || o === 'decisions' || o === 'decision')
      ) {
        return false;
      }
      return true;
    })
    .map((m: unknown) => {
      const entry = m as KiloModelEntry;
      const supported = Array.isArray(entry.supported_parameters) ? entry.supported_parameters : [];
      const prompt = entry.pricing?.prompt ? Number(entry.pricing.prompt) : null;
      const completion = entry.pricing?.completion ? Number(entry.pricing.completion) : null;
      return {
        id: entry.id,
        displayName: entry.name || entry.id,
        provider,
        ...contextWindowFields(entry.context_length ?? entry.top_provider?.context_length),
        inputPricePerToken:
          prompt !== null && Number.isFinite(prompt) && prompt >= 0 ? prompt : null,
        outputPricePerToken:
          completion !== null && Number.isFinite(completion) && completion >= 0 ? completion : null,
        ...openRouterCachePrices(entry.pricing),
        ...retiresAtField(entry.expiration_date),
        capabilityReasoning:
          supported.includes('reasoning') || supported.includes('include_reasoning'),
        capabilityCode: supported.includes('tools'),
        qualityScore: 3,
      };
    });
}

interface LmStudioModelEntry extends OpenAIModelEntry {
  key?: string;
  type?: string;
  decision_type?: string;
  has_vision_adapter?: boolean;
  max_context_length?: number;
  loaded_context_length?: number;
  capabilities?: string[];
}

/**
 * LM Studio 0.4+ answers `/api/v1/models` with `models[]`, whose capabilities
 * are an object and whose running window sits in `loaded_instances` (#748).
 * Rewritten to the `data[]` shape the parser reads; any other body is kept.
 */
function lmStudioV1AsList(body: unknown): unknown {
  const models = (body as { models?: unknown } | undefined)?.models;
  if (!Array.isArray(models)) return body;
  return {
    data: models
      .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
      .map((m) => {
        const caps = (m.capabilities ?? {}) as { trained_for_tool_use?: unknown };
        const instances = m.loaded_instances as
          { config?: { context_length?: number } }[] | undefined;
        return {
          ...m,
          id: m.key,
          loaded_context_length: instances?.[0]?.config?.context_length,
          capabilities: caps.trained_for_tool_use === true ? ['tool_use'] : [],
        };
      }),
  };
}

/** LM Studio `/api/v1/models` and `/api/v0/models`: chat (`llm`, `vlm`) and `decision` models. */
const parseLmStudio = createModelParser<LmStudioModelEntry>({
  arrayKey: 'data',
  filter: (entry) => {
    const id = typeof entry.id === 'string' && entry.id.length > 0 ? entry.id : entry.key;
    return (
      typeof id === 'string' &&
      id.length > 0 &&
      (entry.type === undefined ||
        entry.type === 'llm' ||
        entry.type === 'vlm' ||
        entry.type === 'decision')
    );
  },
  getId: (entry) => (typeof entry.id === 'string' && entry.id.length > 0 ? entry.id : entry.key!),
  getDisplayName: (_entry, id) => id,
  contextWindow: (entry) =>
    (typeof entry.loaded_context_length === 'number' && entry.loaded_context_length > 0
      ? entry.loaded_context_length
      : undefined) ??
    (typeof entry.max_context_length === 'number' && entry.max_context_length > 0
      ? entry.max_context_length
      : undefined),
  capabilityCode: (entry) =>
    entry.type !== 'decision' && entry.capabilities?.includes('tool_use') === true,
  outputModalities: (entry) => (entry.type === 'decision' ? ['decisions'] : undefined),
});

interface OllamaModelEntry {
  name: string;
  details?: { family?: string; parameter_size?: string };
}

const OLLAMA_CLOUD_DECISION_PRICES: Record<string, number> = {
  'clef:27b': 2.4e-7,
  'clef:cloud': 2.4e-7,
};

const parseOllama = createModelParser<OllamaModelEntry>({
  arrayKey: 'models',
  filter: (entry) => typeof entry.name === 'string',
  getId: (entry) => entry.name.replace(/:latest$/, ''),
  getDisplayName: (_entry, id) => id,
  inputPricePerToken: 0,
  outputPricePerToken: 0,
  qualityScore: 2,
});

function parseOllamaCloud(body: unknown, provider: string): DiscoveredModel[] {
  return parseOllama(body, provider).map((model) => {
    const decisionPrice = OLLAMA_CLOUD_DECISION_PRICES[model.id.toLowerCase()];
    if (decisionPrice === undefined) return model;
    return {
      ...model,
      inputPricePerToken: decisionPrice,
      outputPricePerToken: 0,
      outputModalities: ['decisions'] as const,
    };
  });
}

/* ── OpenAI subscription (Codex CLI models API) ── */

interface OpenAISubscriptionModelEntry {
  slug: string;
  display_name?: string;
  context_window?: number;
  visibility?: string;
  supported_in_api?: boolean;
}

const parseOpenaiSubscription = createModelParser<OpenAISubscriptionModelEntry>({
  arrayKey: 'models',
  filter: (entry) => typeof entry.slug === 'string' && entry.visibility === 'list',
  getId: (entry) => entry.slug,
  getDisplayName: (entry, id) => entry.display_name || id,
  contextWindow: (entry) => entry.context_window ?? 200000,
  contextWindowSource: (entry) =>
    typeof entry.context_window === 'number' ? 'provider' : 'subscription_config',
  inputPricePerToken: 0,
  outputPricePerToken: 0,
  capabilityCode: true,
});

/* ── GitHub Copilot (subscription-only, OpenAI-compatible /models) ── */

interface CopilotTokenPriceTier {
  input_price?: unknown;
  output_price?: unknown;
  cache_price?: unknown;
  cache_read_price?: unknown;
  cache_write_price?: unknown;
  context_max?: unknown;
  max_prompt_tokens?: unknown;
}

interface CopilotModelEntry extends OpenAIModelEntry {
  capabilities?: {
    type?: unknown;
  };
  billing?: {
    token_prices?: {
      batch_size?: unknown;
      default?: CopilotTokenPriceTier;
      long_context?: CopilotTokenPriceTier;
    };
  };
}

function copilotUsdPerToken(price: unknown, batchSize: unknown): number | null {
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) return null;
  const tokenBatchSize = batchSize ?? 1_000_000;
  if (
    typeof tokenBatchSize !== 'number' ||
    !Number.isFinite(tokenBatchSize) ||
    tokenBatchSize <= 0
  ) {
    return null;
  }
  return (price * COPILOT_AI_CREDIT_USD) / tokenBatchSize;
}

function copilotContextMax(tier: CopilotTokenPriceTier | undefined): number | null {
  const value = tier?.context_max ?? tier?.max_prompt_tokens;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function copilotPriceTier(
  tier: CopilotTokenPriceTier | undefined,
  batchSize: unknown,
): Omit<NonNullable<DiscoveredModel['longContextPricing']>, 'thresholdTokens'> | null {
  const inputPricePerToken = copilotUsdPerToken(tier?.input_price, batchSize);
  const outputPricePerToken = copilotUsdPerToken(tier?.output_price, batchSize);
  if (inputPricePerToken === null || outputPricePerToken === null) return null;

  const cacheReadPricePerToken = copilotUsdPerToken(
    tier?.cache_read_price ?? tier?.cache_price,
    batchSize,
  );
  const cacheWritePricePerToken = copilotUsdPerToken(tier?.cache_write_price, batchSize);
  return {
    inputPricePerToken,
    outputPricePerToken,
    ...(cacheReadPricePerToken !== null ? { cacheReadPricePerToken } : {}),
    ...(cacheWritePricePerToken !== null ? { cacheWritePricePerToken } : {}),
  };
}

function parseCopilot(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];

  return data.flatMap((raw): DiscoveredModel[] => {
    const entry = raw as CopilotModelEntry;
    if (typeof entry.id !== 'string' || entry.id.length === 0) return [];

    const tokenPrices = entry.billing?.token_prices;
    const defaultPricing = copilotPriceTier(tokenPrices?.default, tokenPrices?.batch_size);
    const longContextThreshold = copilotContextMax(tokenPrices?.default);
    const longContextTier = copilotPriceTier(tokenPrices?.long_context, tokenPrices?.batch_size);
    const longContextPricing =
      defaultPricing && longContextTier && longContextThreshold
        ? { thresholdTokens: longContextThreshold, ...longContextTier }
        : null;
    const contextFields = contextWindowFields(
      copilotContextMax(tokenPrices?.long_context) ?? longContextThreshold,
    );
    const supportedEndpoints = getStringArray(entry.supported_endpoints);
    const capType =
      typeof entry.capabilities?.type === 'string' ? entry.capabilities.type.toLowerCase() : null;
    const isDecisionByType = capType === 'decision' || capType === 'decisions';
    const isDecisionByEndpoints =
      supportedEndpoints !== undefined &&
      supportedEndpoints.length > 0 &&
      supportedEndpoints.every(
        (ep) =>
          ep === '/v1/systemone' ||
          ep === '/v1/decisions' ||
          ep === '/systemone' ||
          ep === '/decisions',
      );
    const isDecision = isDecisionByType || isDecisionByEndpoints;
    if (capType === 'embeddings' || capType === 'embedding') return [];

    return [
      {
        id: `copilot/${entry.id}`,
        displayName: entry.id,
        provider,
        ...contextFields,
        inputPricePerToken: defaultPricing?.inputPricePerToken ?? 0,
        outputPricePerToken: isDecision ? 0 : (defaultPricing?.outputPricePerToken ?? 0),
        ...(defaultPricing?.cacheReadPricePerToken !== undefined
          ? { cacheReadPricePerToken: defaultPricing.cacheReadPricePerToken }
          : {}),
        ...(defaultPricing?.cacheWritePricePerToken !== undefined
          ? { cacheWritePricePerToken: defaultPricing.cacheWritePricePerToken }
          : {}),
        ...(longContextPricing ? { longContextPricing } : {}),
        capabilityReasoning: false,
        capabilityCode: false,
        ...(isDecision ? { outputModalities: ['decisions'] as const } : {}),
        ...(supportedEndpoints ? { supportedEndpoints } : {}),
        qualityScore: 3,
      },
    ];
  });
}

/* ── OpenAI-compatible aggregators: Atlas Cloud, Eden AI, Requesty ── */

/** A finite, non-negative price, from a number or a decimal string. */
function nonNegativePrice(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

/** Capability list of a gateway model: its input modalities, streaming, and tools when flagged. */
function gatewayCapabilities(
  inputModalities: readonly ModelModality[] | undefined,
  tools: boolean,
): ModelCapability[] {
  const capabilities: ModelCapability[] = [...(inputModalities ?? ['text'])];
  capabilities.push('stream');
  if (tools) capabilities.push('tools');
  return capabilities;
}

/** Long-context tier from a threshold and its rates; null when incomplete. */
function longContextTier(
  thresholdTokens: unknown,
  input: unknown,
  output: unknown,
  cacheRead?: unknown,
  cacheWrite?: unknown,
): LongContextPricing | null {
  const inputPricePerToken = nonNegativePrice(input);
  const outputPricePerToken = nonNegativePrice(output);
  if (
    typeof thresholdTokens !== 'number' ||
    !Number.isSafeInteger(thresholdTokens) ||
    thresholdTokens <= 0 ||
    inputPricePerToken === null ||
    outputPricePerToken === null
  ) {
    return null;
  }
  const cacheReadPricePerToken = nonNegativePrice(cacheRead);
  const cacheWritePricePerToken = nonNegativePrice(cacheWrite);
  return {
    thresholdTokens,
    inputPricePerToken,
    outputPricePerToken,
    ...(cacheReadPricePerToken !== null ? { cacheReadPricePerToken } : {}),
    ...(cacheWritePricePerToken !== null ? { cacheWritePricePerToken } : {}),
  };
}

interface AtlasCloudModelEntry {
  id?: unknown;
  name?: string;
  context_length?: number;
  input_modalities?: string[];
  output_modalities?: string[];
  supported_features?: string[];
  pricing?: {
    prompt?: string;
    completion?: string;
    input_cache_read?: string;
    overrides?: {
      prompt?: string;
      completion?: string;
      input_cache_read?: string;
      min_context?: number;
    }[];
  };
}

/** Image generators Atlas Cloud lists with `output_modalities: ["text"]`. */
const ATLAS_CLOUD_IMAGE_MODEL_RE = /(?:^|[/-])(?:gpt-)?image(?:-|$)/i;

/**
 * Atlas Cloud `GET /v1/models` (public): `{code, msg, data: [...]}` with
 * OpenRouter-like per-token string prices and a long-context `overrides` tier.
 * Image generators claim text output, so they are dropped by id
 * (api-atlascloud).
 */
function parseAtlasCloud(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((raw): DiscoveredModel[] => {
    const entry = raw as AtlasCloudModelEntry;
    if (typeof entry.id !== 'string' || entry.id.length === 0) return [];
    if (ATLAS_CLOUD_IMAGE_MODEL_RE.test(entry.id)) return [];
    const output = entry.output_modalities?.map((o) => o.toLowerCase());
    if (output && output.length > 0 && !output.every((o) => o === 'text')) return [];

    const features = Array.isArray(entry.supported_features) ? entry.supported_features : [];
    const inputModalities = parseModalities(entry.input_modalities);
    const override = entry.pricing?.overrides?.find((o) => typeof o?.min_context === 'number');
    const longContextPricing = override
      ? longContextTier(
          override.min_context,
          override.prompt,
          override.completion,
          override.input_cache_read,
        )
      : null;
    const cacheReadPricePerToken = nonNegativePrice(entry.pricing?.input_cache_read);
    return [
      {
        id: entry.id,
        displayName: entry.name || entry.id,
        provider,
        ...contextWindowFields(entry.context_length),
        inputPricePerToken: nonNegativePrice(entry.pricing?.prompt),
        outputPricePerToken: nonNegativePrice(entry.pricing?.completion),
        ...(cacheReadPricePerToken !== null ? { cacheReadPricePerToken } : {}),
        ...(longContextPricing ? { longContextPricing } : {}),
        capabilityReasoning: features.includes('reasoning'),
        capabilityCode: features.includes('tools'),
        ...(inputModalities ? { inputModalities } : {}),
        outputModalities: ['text'],
        qualityScore: 3,
      },
    ];
  });
}

interface EdenAiModelEntry {
  id?: unknown;
  context_length?: number | null;
  capabilities?: {
    input_modalities?: string[];
    output_modalities?: string[];
    supports_reasoning?: boolean;
    supports_function_calling?: boolean;
  } | null;
  pricing?: Record<string, unknown> | null;
}

/** Eden AI's LiteLLM-style long-context price keys, by prompt-token threshold. */
const EDEN_AI_LONG_CONTEXT_TIERS: readonly (readonly [number, string])[] = [
  [200_000, 'above_200k_tokens'],
  [272_000, 'above_272k_tokens'],
];

/**
 * Eden AI `GET /v3/models` (public): OpenAI `{object, data}` envelope, LLMs
 * only, with LiteLLM-style per-token prices (`input_cost_per_token`,
 * `cache_read_input_token_cost`, `..._above_200k_tokens`) and a
 * `capabilities` object (api-edenai).
 */
function parseEdenAi(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  return data.flatMap((raw): DiscoveredModel[] => {
    const entry = raw as EdenAiModelEntry;
    if (typeof entry.id !== 'string' || entry.id.length === 0) return [];
    const caps = entry.capabilities ?? undefined;
    const output = caps?.output_modalities?.map((o) => o.toLowerCase());
    if (output && output.length > 0 && !output.every((o) => o === 'text')) return [];

    const pricing = entry.pricing ?? {};
    const cacheReadPricePerToken = nonNegativePrice(pricing.cache_read_input_token_cost);
    const cacheWritePricePerToken = nonNegativePrice(pricing.cache_creation_input_token_cost);
    let longContextPricing: LongContextPricing | null = null;
    for (const [threshold, suffix] of EDEN_AI_LONG_CONTEXT_TIERS) {
      longContextPricing ??= longContextTier(
        threshold,
        pricing[`input_cost_per_token_${suffix}`],
        pricing[`output_cost_per_token_${suffix}`],
        pricing[`cache_read_input_token_cost_${suffix}`],
        pricing[`cache_creation_input_token_cost_${suffix}`],
      );
    }
    const inputModalities = parseModalities(caps?.input_modalities);
    const tools = caps?.supports_function_calling === true;
    return [
      {
        id: entry.id,
        displayName: entry.id,
        provider,
        ...contextWindowFields(entry.context_length),
        inputPricePerToken: nonNegativePrice(pricing.input_cost_per_token),
        outputPricePerToken: nonNegativePrice(pricing.output_cost_per_token),
        ...(cacheReadPricePerToken !== null ? { cacheReadPricePerToken } : {}),
        ...(cacheWritePricePerToken !== null ? { cacheWritePricePerToken } : {}),
        ...(longContextPricing ? { longContextPricing } : {}),
        capabilityReasoning: caps?.supports_reasoning === true,
        capabilityCode: tools,
        capabilities: gatewayCapabilities(inputModalities, tools),
        ...(inputModalities ? { inputModalities } : {}),
        outputModalities: ['text'],
        qualityScore: 3,
      },
    ];
  });
}

interface RequestyPriceTier {
  prompt_tokens_threshold?: number;
  input_price?: number;
  output_price?: number;
  cached_price?: number;
  caching_price?: number;
}

interface RequestyModelEntry {
  id?: unknown;
  api?: string;
  context_window?: number;
  retires?: number | null;
  input_price?: number;
  output_price?: number;
  cached_price?: number;
  caching_price?: number;
  pricing?: RequestyPriceTier[];
  supports_vision?: boolean;
  supports_reasoning?: boolean;
  supports_tool_calling?: boolean;
  supports_image_generation?: boolean;
}

/**
 * Requesty `GET /v1/models` (public without a key; with one, only the models
 * the key may use): OpenAI `{object, data}` envelope with per-token numeric
 * prices, `cached_price` (read) and `caching_price` (write), tiers keyed by
 * `prompt_tokens_threshold`, `supports_*` flags and `retires` in unix seconds
 * (api-requesty).
 */
function parseRequesty(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const nowSeconds = Date.now() / 1000;
  return data.flatMap((raw): DiscoveredModel[] => {
    const entry = raw as RequestyModelEntry;
    if (typeof entry.id !== 'string' || entry.id.length === 0) return [];
    const apiKind = typeof entry.api === 'string' ? entry.api.toLowerCase() : undefined;
    const isDecisionApi =
      apiKind === 'decision' || apiKind === 'decisions' || apiKind === 'systemone';
    if (apiKind !== undefined && apiKind !== 'chat' && !isDecisionApi) return [];
    if (entry.supports_image_generation === true) return [];
    if (typeof entry.retires === 'number' && entry.retires > 0 && entry.retires <= nowSeconds) {
      return [];
    }

    const tier = (Array.isArray(entry.pricing) ? entry.pricing : [])
      .filter(
        (t): t is RequestyPriceTier & { prompt_tokens_threshold: number } =>
          typeof t?.prompt_tokens_threshold === 'number' && t.prompt_tokens_threshold > 0,
      )
      .sort((a, b) => a.prompt_tokens_threshold - b.prompt_tokens_threshold)[0];
    const longContextPricing = tier
      ? longContextTier(
          tier.prompt_tokens_threshold,
          tier.input_price,
          tier.output_price,
          tier.cached_price,
          tier.caching_price,
        )
      : null;
    const cacheReadPricePerToken = nonNegativePrice(entry.cached_price);
    const cacheWritePricePerToken = nonNegativePrice(entry.caching_price);
    const inputModalities: ModelModality[] =
      entry.supports_vision === true ? ['text', 'image'] : ['text'];
    const tools = !isDecisionApi && entry.supports_tool_calling === true;
    return [
      {
        id: entry.id,
        displayName: entry.id,
        provider,
        ...contextWindowFields(entry.context_window),
        inputPricePerToken: nonNegativePrice(entry.input_price),
        outputPricePerToken: isDecisionApi ? 0 : nonNegativePrice(entry.output_price),
        ...(cacheReadPricePerToken !== null ? { cacheReadPricePerToken } : {}),
        ...(cacheWritePricePerToken !== null ? { cacheWritePricePerToken } : {}),
        ...(longContextPricing ? { longContextPricing } : {}),
        ...retiresAtField(entry.retires),
        capabilityReasoning: !isDecisionApi && entry.supports_reasoning === true,
        capabilityCode: tools,
        capabilities: isDecisionApi ? inputModalities : gatewayCapabilities(inputModalities, tools),
        inputModalities,
        outputModalities: isDecisionApi ? ['decisions'] : ['text'],
        qualityScore: 3,
      },
    ];
  });
}

function parseRequestyDecision(body: unknown, provider: string): DiscoveredModel[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const nowSeconds = Date.now() / 1000;
  return data.flatMap((raw): DiscoveredModel[] => {
    const entry = raw as RequestyModelEntry;
    if (typeof entry.id !== 'string' || entry.id.length === 0) return [];
    const apiKind = typeof entry.api === 'string' ? entry.api.toLowerCase() : undefined;
    if (apiKind === 'embedding' || apiKind === 'audio' || apiKind === 'image') return [];
    if (entry.supports_image_generation === true) return [];
    if (typeof entry.retires === 'number' && entry.retires > 0 && entry.retires <= nowSeconds) {
      return [];
    }
    const inputModalities: ModelModality[] =
      entry.supports_vision === true ? ['text', 'image'] : ['text'];
    return [
      {
        id: entry.id,
        displayName: entry.id,
        provider,
        ...contextWindowFields(entry.context_window),
        inputPricePerToken: nonNegativePrice(entry.input_price),
        outputPricePerToken: 0,
        capabilityReasoning: false,
        capabilityCode: false,
        inputModalities,
        outputModalities: ['decisions'],
        qualityScore: 3,
      },
    ];
  });
}

/**
 * Requesty `GET /v1/models/embedding` and `/v1/models/transcription`: same
 * envelope as the chat list, with `pricing` as an object of unit prices
 * (`input_text` per token, `input_second` per second).
 */
function parseRequestyService(
  body: unknown,
  provider: string,
  output: ServiceOutput,
): DiscoveredModel[] {
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const api = output === 'embeddings' ? 'embedding' : output;
  return data.flatMap((raw): DiscoveredModel[] => {
    const entry = raw as { id?: unknown; api?: unknown; pricing?: Record<string, unknown> };
    if (typeof entry.id !== 'string' || entry.id.length === 0 || entry.api !== api) return [];
    return [
      {
        id: entry.id,
        displayName: entry.id,
        provider,
        ...contextWindowFields(null),
        inputPricePerToken: nonNegativePrice(entry.pricing?.input_text),
        outputPricePerToken: 0,
        capabilityReasoning: false,
        capabilityCode: false,
        inputModalities: (['text', 'image', 'audio', 'video'] as const).filter(
          (modality) => modality === 'text' || entry.pricing?.[`input_${modality}`] !== undefined,
        ),
        outputModalities: [output],
        qualityScore: 3,
      },
    ];
  });
}

interface TypeSafeModelEntry {
  name?: string;
  description?: string;
  release_date?: string;
}

const PINNED_TYPESAFE_MODELS: readonly { id: string; displayName: string; supportsBox: boolean }[] =
  [
    { id: 'jev-1.14.0', displayName: 'Jev 1.14.0', supportsBox: true },
    { id: 'jev-1.13.0', displayName: 'Jev 1.13.0', supportsBox: false },
    { id: 'jev-latest', displayName: 'Jev Latest', supportsBox: true },
    { id: 'jev-preview', displayName: 'Jev Preview', supportsBox: true },
  ];

function parseTypeSafe(body: unknown, provider: string): DiscoveredModel[] {
  const live = Array.isArray((body as { models?: unknown })?.models)
    ? (body as { models: TypeSafeModelEntry[] }).models.filter(
        (m): m is TypeSafeModelEntry & { name: string } =>
          typeof m?.name === 'string' && m.name.length > 0,
      )
    : [];
  const byId = new Map<string, DiscoveredModel>();
  for (const pinned of PINNED_TYPESAFE_MODELS) {
    byId.set(pinned.id, {
      id: pinned.id,
      displayName: pinned.displayName,
      provider,
      contextWindow: 65_536,
      contextWindowSource: 'provider',
      inputPricePerToken: 4.2e-8,
      outputPricePerToken: 0,
      capabilityReasoning: false,
      capabilityCode: false,
      inputModalities: ['text', 'image'],
      outputModalities: ['decisions'],
      qualityScore: 4,
    });
  }
  for (const entry of live) {
    if (byId.has(entry.name)) continue;
    byId.set(entry.name, {
      id: entry.name,
      displayName: entry.name,
      provider,
      contextWindow: 65_536,
      contextWindowSource: 'provider',
      inputPricePerToken: 4.2e-8,
      outputPricePerToken: 0,
      capabilityReasoning: false,
      capabilityCode: false,
      inputModalities: ['text', 'image'],
      outputModalities: ['decisions'],
      qualityScore: 4,
    });
  }
  return Array.from(byId.values());
}

/* ── Provider configs ── */

export const PROVIDER_CONFIGS: Record<string, FetcherConfig> = {
  openai: {
    endpoint: 'https://api.openai.com/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseOpenAIDeduped,
  },
  'openai-subscription': {
    endpoint: `https://chatgpt.com/backend-api/codex/models?client_version=${CODEX_CLI_VERSION}`,
    buildHeaders: (key: string) => ({
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      originator: CODEX_CLI_ORIGINATOR,
      'user-agent': CODEX_CLI_USER_AGENT,
    }),
    parse: parseOpenaiSubscription,
  },
  deepseek: {
    endpoint: 'https://api.deepseek.com/models',
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  byteplus: {
    endpoint: BYTEPLUS_CODING_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseBytePlusCodingPlan,
  },
  commandcode: {
    endpoint: COMMAND_CODE_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseCommandCode,
  },
  cerebras: {
    endpoint: 'https://api.cerebras.ai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  cohere: {
    // Without `page_size` it answers 20 models and no next page token.
    endpoint: 'https://api.cohere.com/v1/models?page_size=1000',
    buildHeaders: bearerHeaders,
    parse: parseCohere,
  },
  deepgram: {
    endpoint: 'https://api.deepgram.com/v1/models',
    buildHeaders: (key: string) => ({ Authorization: `Token ${key}` }),
    parse: parseDeepgram,
  },
  elevenlabs: {
    endpoint: 'https://api.elevenlabs.io/v1/models',
    buildHeaders: (key: string) => ({ 'xi-api-key': key }),
    parse: parseElevenLabs,
  },
  jina: {
    endpoint: 'https://api.jina.ai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseJina,
  },
  groq: {
    endpoint: 'https://api.groq.com/openai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseGroq,
  },
  huggingface: {
    endpoint: HUGGING_FACE_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseHuggingFace,
  },
  fireworks: {
    endpoint: FIREWORKS_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseFireworks,
  },
  atlascloud: {
    endpoint: `${ATLAS_CLOUD_BASE}/models`,
    buildHeaders: bearerHeaders,
    parse: parseAtlasCloud,
  },
  edenai: {
    endpoint: `${EDEN_AI_BASE}/models`,
    buildHeaders: bearerHeaders,
    parse: parseEdenAi,
  },
  requesty: {
    endpoint: `${REQUESTY_BASE}/models`,
    buildHeaders: bearerHeaders,
    parse: parseRequesty,
  },
  kilo: {
    endpoint: `${KILO_GATEWAY_BASE}/models`,
    buildHeaders: bearerHeaders,
    parse: parseKilo,
  },
  mistral: {
    endpoint: 'https://api.mistral.ai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseMistral,
  },
  'mistral-subscription': {
    endpoint: 'https://api.mistral.ai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseMistralVibeSubscription,
  },
  moonshot: {
    endpoint: 'https://api.moonshot.ai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  pioneer: {
    endpoint: PIONEER_MODELS_URL,
    buildHeaders: pioneerHeaders,
    parse: parsePioneer,
  },
  nous: {
    endpoint: NOUS_PORTAL_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseOpenRouter,
  },
  nvidia: {
    endpoint: 'https://integrate.api.nvidia.com/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseOpenAIDedupedById,
  },
  xai: {
    endpoint: 'https://api.x.ai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  'xai-subscription': {
    endpoint: `${GROK_CLI_PROXY_BASE}/v1/models`,
    buildHeaders: (token: string) => ({ ...bearerHeaders(token), ...GROK_CLI_HEADERS }),
    parse: parseOpenAI,
  },
  minimax: {
    endpoint: `${MINIMAX_BASE_URLS.global}/v1/models`,
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  meta: {
    endpoint: META_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseMeta,
  },
  'minimax-subscription': {
    endpoint: MINIMAX_SUBSCRIPTION_MODELS_URL,
    buildHeaders: (key: string) => ({
      Authorization: `Bearer ${key}`,
      'anthropic-version': '2023-06-01',
    }),
    parse: parseAnthropic,
  },
  xiaomi: {
    endpoint: XIAOMI_MIMO_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseXiaomiMimo,
  },
  'xiaomi-subscription': {
    endpoint: XIAOMI_TOKEN_PLAN_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseXiaomiMimo,
  },
  qwen: {
    endpoint: `${getQwenCompatibleBaseUrl('beijing')}/v1/models`,
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  'qwen-subscription': {
    endpoint: QWEN_TOKEN_PLAN_MODELS_URL,
    buildHeaders: bearerHeaders,
    parse: parseQwenTokenPlan,
  },
  zai: {
    // Same host as inference: global keys belong to api.z.ai (api-zai G1).
    endpoint: 'https://api.z.ai/api/paas/v4/models',
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  'zai-subscription': {
    endpoint: `${getZaiCodingPlanBaseUrl('global')}/models`,
    buildHeaders: bearerHeaders,
    parse: parseOpenAI,
  },
  anthropic: {
    endpoint: 'https://api.anthropic.com/v1/models?limit=100',
    buildHeaders: (key: string, authType?: string) => {
      const headers: Record<string, string> = {
        'anthropic-version': '2023-06-01',
      };
      if (authType === 'subscription') {
        return buildClaudeCodeSubscriptionHeaders(key);
      } else {
        headers['x-api-key'] = key;
      }
      return headers;
    },
    parse: parseAnthropic,
  },
  bedrock: {
    endpoint: `${getBedrockMantleBaseUrl()}/v1/models`,
    buildHeaders: cloudSafeHeaders(bearerHeaders),
    parse: parseOpenAI,
  },
  gemini: {
    // The key rides in `x-goog-api-key`, never in the URL (api-gemini G7).
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    buildHeaders: (key: string) => ({ 'x-goog-api-key': key }),
    parse: parseGemini,
  },
  openrouter: {
    endpoint: 'https://openrouter.ai/api/v1/models?output_modalities=all',
    buildHeaders: () => ({}),
    parse: parseOpenRouter,
  },
  typesafe: {
    endpoint: 'https://api.typesafe.ai/v1/models',
    buildHeaders: bearerHeaders,
    parse: parseTypeSafe,
  },
  ollama: {
    endpoint: `${OLLAMA_HOST}/api/tags`,
    buildHeaders: () => ({}),
    parse: parseOllama,
  },
  'ollama-cloud': {
    endpoint: `${OLLAMA_CLOUD_HOST}/api/tags`,
    buildHeaders: bearerHeaders,
    parse: parseOllamaCloud,
  },
  // LM Studio's REST `/api/v1/models` (then `/api/v0/models`) carries type (`llm`, `vlm`, `decision`),
  // decision_type, vision adapter and context, which OpenAI's `/v1/models` lacks.
  lmstudio: {
    endpoint: () => `${getLocalServerBaseUrl('lmstudio')}/api/v1/models`,
    buildHeaders: buildLocalServerHeaders,
    parse: parseLmStudio,
  },
  llamacpp: {
    endpoint: () => `${getLocalServerBaseUrl('llamacpp')}/v1/models`,
    buildHeaders: buildLocalServerHeaders,
    parse: parseOpenAI,
  },
  copilot: {
    endpoint: 'https://api.githubcopilot.com/models',
    buildHeaders: (key: string) => ({
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      'Editor-Version': COPILOT_EDITOR_VERSION,
      'Editor-Plugin-Version': COPILOT_PLUGIN_VERSION,
      'Copilot-Integration-Id': 'vscode-chat',
    }),
    parse: parseCopilot,
  },
};

/** Connection URL overrides of the model listing slots (only the overridden ones). */
export type ModelUrlOverrides = Partial<
  Record<
    'models' | 'models_base_catalog' | 'models_recommended' | 'cris_profiles',
    ResolvedProviderUrl
  >
>;

const MAX_REFUSAL_REASON = 300;

/** Why the provider refused, on one line and without credentials; '' when it did not say. */
async function refusalReason(
  res: Response,
  hideKey: (text: string) => string,
  signal?: AbortSignal,
): Promise<string> {
  try {
    const raw = await readTextCapped(res, MAX_REFUSAL_BODY_BYTES, { signal, truncate: true });
    const reason = errorMessageFrom(hideKey(raw)).replace(/\s+/g, ' ');
    return reason.length > MAX_REFUSAL_REASON ? `${reason.slice(0, MAX_REFUSAL_REASON)}…` : reason;
  } catch {
    return '';
  }
}

export interface ProviderModelFetchOptions {
  /**
   * The connection's overridden listing URLs (ADR 0012), resolved by
   * `resolveProviderUrl`: an explicit override or one derived from an
   * overridden inference base. They go out through `fetchProviderUrl`.
   */
  urls?: ModelUrlOverrides;
  /** The connection's region (Bedrock CRIS profiles are listed in it). */
  region?: string | null;
  forceRefresh?: boolean;
  /** The connection's label, named in the warning when its listing fails. */
  connectionLabel?: string;
  /**
   * Bedrock only: the connection's last discovered models. Their CRIS profiles
   * are kept when the control plane can't be reached.
   */
  previousModels?: readonly DiscoveredModel[];
}

/**
 * The PROVIDER_CONFIGS entry (or the dedicated fetcher) a connection lists
 * its models with: `opencode`/`opencode-go` (catalog), `cline-pass`
 * (recommended models), `kiro`, a config key, or null when it has no listing.
 */
export function modelsConfigKey(providerId: string, authType?: string | null): string | null {
  const key = providerId.toLowerCase();
  if (authType === 'subscription') {
    if (key === 'moonshot' || key === 'gemini' || key === 'google') return null;
    const sub = `${key}-subscription`;
    if (PROVIDER_CONFIGS[sub]) return sub;
  }
  if (
    key === 'opencode' ||
    key === 'opencode-go' ||
    key === 'cline-pass' ||
    key === 'kiro' ||
    key === 'tavily' ||
    key === 'voyage'
  ) {
    return key;
  }
  if (key === 'google') return 'gemini';
  if (key === 'alibaba') return 'qwen';
  return PROVIDER_CONFIGS[key] ? key : null;
}

/**
 * The regional or plan base a connection's listing moves to (what the
 * inference endpoint uses for the same region), or undefined for the
 * built-in one. `resourceUrl` is MiniMax's OAuth resource URL.
 */
export function modelsRegionEndpoint(
  provider: string,
  authType: string | null | undefined,
  region: string | null | undefined,
  resourceUrl?: string,
): string | undefined {
  const lower = provider.toLowerCase();
  let endpointOverride: string | undefined;
  if (lower === 'minimax' && authType === 'subscription') {
    if (resourceUrl) endpointOverride = resourceUrl;
    // Pasted Coding Plan tokens (sk-cp-) carry no resource URL: the region column.
    else if (region === 'cn') endpointOverride = `${MINIMAX_BASE_URLS.cn}/anthropic/v1`;
  }
  if (lower === 'minimax' && authType === 'api_key' && region === 'cn') {
    endpointOverride = `${MINIMAX_BASE_URLS.cn}/v1`;
  }
  if ((lower === 'qwen' || lower === 'alibaba') && isQwenResolvedEndpoint(region)) {
    endpointOverride = getQwenCompatibleBaseUrl(region);
  }
  if (isBedrockProvider(lower) && isBedrockRegion(region)) {
    endpointOverride = getBedrockMantleBaseUrl(region);
  }
  if (lower === 'zai' && authType === 'subscription' && region === 'cn') {
    endpointOverride = getZaiCodingPlanBaseUrl('cn');
  }
  if (isXiaomiProviderId(lower) && authType === 'subscription' && isXiaomiTokenPlanRegion(region)) {
    endpointOverride = getXiaomiTokenPlanBaseUrl(region);
  }
  return endpointOverride;
}

/** The listing URL of a config key, moved onto the regional base when one applies. */
function regionalModelsUrl(
  configKey: string,
  apiKey: string,
  endpointOverride: string | undefined,
  warn?: (message: string) => void,
): string | null {
  const config = PROVIDER_CONFIGS[configKey];
  if (!config) return null;
  let url = typeof config.endpoint === 'function' ? config.endpoint(apiKey) : config.endpoint;
  if (!endpointOverride) return url;
  if (configKey === 'minimax') {
    const minimaxBaseUrl = normalizeProviderBaseUrl(endpointOverride);
    if (minimaxBaseUrl === MINIMAX_BASE_URLS.global || minimaxBaseUrl === MINIMAX_BASE_URLS.cn) {
      url = `${minimaxBaseUrl}/v1/models`;
    }
  } else if (configKey === 'minimax-subscription') {
    const minimaxBaseUrl = normalizeMinimaxSubscriptionBaseUrl(endpointOverride);
    if (minimaxBaseUrl) url = `${minimaxBaseUrl}/models?limit=100`;
    else warn?.('Ignoring invalid MiniMax subscription endpoint override');
  } else if (configKey === 'bedrock') {
    const bedrockBaseUrl = normalizeBedrockMantleBaseUrl(endpointOverride);
    if (bedrockBaseUrl) url = `${bedrockBaseUrl}/v1/models`;
    else warn?.('Ignoring invalid AWS Bedrock endpoint override');
  } else if (configKey === 'qwen' || configKey === 'qwen-subscription') {
    const qwenBaseUrl = normalizeQwenCompatibleBaseUrl(endpointOverride);
    if (qwenBaseUrl) url = `${qwenBaseUrl}/v1/models`;
    else warn?.('Ignoring invalid Qwen endpoint override');
  } else if (configKey === 'zai-subscription') {
    const zaiBaseUrl = normalizeZaiCodingPlanBaseUrl(endpointOverride);
    if (zaiBaseUrl) url = `${zaiBaseUrl}/models`;
    else warn?.('Ignoring invalid Z.ai subscription endpoint override');
  } else if (configKey === 'xiaomi-subscription') {
    const xiaomiBaseUrl = normalizeXiaomiTokenPlanBaseUrl(endpointOverride);
    if (xiaomiBaseUrl) url = `${xiaomiBaseUrl}/v1/models`;
    else warn?.('Ignoring invalid Xiaomi MiMo Token Plan endpoint override');
  }
  return url;
}

/**
 * The region whose CRIS profiles a Bedrock connection lists: its own, or the
 * one of the regional Mantle base discovery computed from it. Never parsed
 * from a connection-set URL.
 */
function bedrockCrisRegion(
  options: ProviderModelFetchOptions | undefined,
  endpointOverride: string | undefined,
): string | null {
  if (options?.region !== undefined) return options.region;
  if (!endpointOverride) return null;
  try {
    return new URL(endpointOverride).hostname.split('.')[1] ?? null;
  } catch {
    return null;
  }
}

/** Bedrock's control-plane listing of system inference profiles in a region. */
export function bedrockCrisProfilesUrl(region: string | null | undefined): string {
  return (
    `${getBedrockControlPlaneBaseUrl(region)}/inference-profiles` +
    '?type=SYSTEM_DEFINED&maxResults=1000'
  );
}

/** Pioneer's public base-model catalog (no key). */
export { PIONEER_BASE_MODELS_URL, CLINE_PASS_RECOMMENDED_MODELS_URL };

/**
 * The listing URL a connection uses without an override of its own: the
 * `models` slot default (ADR 0012). Null when the connection lists nothing.
 */
export function defaultModelsUrl(
  provider: string,
  authType: string | null | undefined,
  region: string | null | undefined,
): string | null {
  const configKey = modelsConfigKey(provider, authType);
  if (!configKey) return null;
  if (configKey === 'opencode' || configKey === 'opencode-go') {
    return OPENCODE_CATALOG_URLS[configKey];
  }
  if (configKey === 'cline-pass' || configKey === 'tavily' || configKey === 'voyage') {
    return null;
  }
  if (configKey === 'kiro') return KIRO_BASE_URL;
  return regionalModelsUrl(configKey, '', modelsRegionEndpoint(provider, authType, region));
}

@Injectable()
export class ProviderModelFetcherService {
  private readonly logger = new Logger(ProviderModelFetcherService.name);

  constructor(
    @Optional()
    @Inject(OpencodeCatalogService)
    private readonly opencodeCatalog: OpencodeCatalogService | null = null,
  ) {}

  async fetch(
    providerId: string,
    apiKey: string,
    authType?: string,
    endpointOverride?: string,
    options?: ProviderModelFetchOptions,
  ): Promise<DiscoveredModel[]> {
    const modelsUrl = options?.urls?.models;
    const configKey = modelsConfigKey(providerId, authType);
    if (configKey === 'opencode' || configKey === 'opencode-go') {
      // The catalog is global (ADR 0009); a connection with its own listing
      // URL reads that one instead, for itself only.
      if (modelsUrl) return this.fetchOpencodeModelsFrom(configKey, apiKey, modelsUrl);
      return this.fetchOpencodeModels(configKey, apiKey, options?.forceRefresh === true);
    }
    if (configKey === 'cline-pass') {
      return this.fetchClinePassModels(options?.urls?.models_recommended);
    }
    if (configKey === 'kiro') return this.fetchKiroModels(apiKey, modelsUrl);
    if (configKey === 'tavily') {
      return filterNonChatModels(tavilyModels(providerId), configKey);
    }
    if (configKey === 'voyage') {
      return filterNonChatModels(voyageModels(providerId), configKey);
    }
    // Kimi Code documents a fixed subscription model catalog, and CodeAssist
    // (`cloudcode-pa.googleapis.com`) has no `/models` endpoint: the
    // discovery fallback chain fills them in.
    if (!configKey) {
      if (!(authType === 'subscription' && /^(moonshot|gemini|google)$/i.test(providerId))) {
        this.logger.warn(`No fetcher config for provider: ${providerId}`);
      }
      return [];
    }
    const config = PROVIDER_CONFIGS[configKey]!;

    if (configKey === 'fireworks') {
      return this.fetchFireworksModels(config, apiKey, providerId, modelsUrl);
    }
    if (configKey === 'pioneer') {
      return this.fetchPioneerModels(
        config,
        apiKey,
        providerId,
        authType,
        modelsUrl,
        options?.urls?.models_base_catalog,
      );
    }

    const url =
      modelsUrl?.url ??
      regionalModelsUrl(configKey, apiKey, endpointOverride, (m) => this.logger.warn(m))!;

    const headers = {
      ...config.buildHeaders(apiKey, authType),
      ...(configKey === 'anthropic'
        ? anthropicWorkspaceHeaders('anthropic', authType, options?.region)
        : undefined),
    };
    const label = options?.connectionLabel;

    if (configKey === 'bedrock') {
      // Mantle lists no CRIS profiles, so they come from the control plane of
      // the connection's own region (never parsed back from a possibly
      // overridden Mantle host).
      const [mantleModels, crisProfiles] = await Promise.all([
        this.fetchModelList(url, headers, config, apiKey, providerId, configKey, modelsUrl, label),
        this.fetchBedrockCrisProfiles(
          apiKey,
          options?.urls?.cris_profiles ??
            builtInProviderUrl(
              bedrockCrisProfilesUrl(bedrockCrisRegion(options, endpointOverride)),
            ),
          providerId,
          options?.previousModels ?? [],
        ),
      ]);
      // Mantle stays the primary source: when it returns nothing, discovery
      // falls back to models.dev or the cache as before, instead of keeping
      // only CRIS profiles.
      if (mantleModels.length === 0) return [];
      const mantleIds = new Set(mantleModels.map((model) => model.id));
      return [...mantleModels, ...crisProfiles.filter((profile) => !mantleIds.has(profile.id))];
    }

    if (configKey === 'lmstudio') {
      return this.fetchLmStudioModels(config, url, apiKey, providerId);
    }

    if (configKey === 'requesty') {
      return this.fetchRequestyModels(config, url, headers, apiKey, providerId, modelsUrl);
    }

    if (configKey === 'ollama') {
      return this.fetchOllamaLocalModels(config, url, headers, apiKey, providerId, modelsUrl);
    }

    return this.fetchModelList(
      url,
      headers,
      config,
      apiKey,
      providerId,
      configKey,
      modelsUrl,
      label,
    );
  }

  private async fetchModelList(
    url: string,
    headers: Record<string, string>,
    config: FetcherConfig,
    apiKey: string,
    providerId: string,
    configKey: string,
    resolved?: ResolvedProviderUrl,
    label?: string,
  ): Promise<DiscoveredModel[]> {
    const body = await this.requestModelsJson(url, headers, apiKey, providerId, resolved, label);
    if (body === undefined) return [];
    return filterNonChatModels(config.parse(body, providerId), configKey);
  }

  /** Timeout per outbound catalog request, overridable in tests. */
  protected fetchTimeoutMs(): number {
    return FETCH_TIMEOUT_MS;
  }

  /** The decoded JSON of a models endpoint, or `undefined` when it is unreachable or not OK. */
  private async requestModelsJson(
    url: string,
    headers: Record<string, string>,
    apiKey: string,
    providerId: string,
    resolved?: ResolvedProviderUrl,
    label?: string,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.fetchTimeoutMs());
    try {
      // A URL the connection set gets the proxy's SSRF guard: revalidated,
      // pinned to the validated address and no redirects (fetchProviderUrl).
      const init: RequestInit = {
        headers: isCloudCredential(apiKey)
          ? await authorizeCloudRequest(apiKey, { method: 'GET', url, headers })
          : headers,
        signal: controller.signal,
      };
      const res = await fetchProviderUrl(resolved ?? builtInProviderUrl(url), init, url);

      if (!res.ok) {
        const hideKey = (text: string) => (apiKey ? text.replaceAll(apiKey, '***') : text);
        const connection = label ? ` (connection "${label}")` : '';
        const reason = await refusalReason(res, hideKey, controller.signal);
        this.logger.warn(
          `Provider ${providerId}${connection} returned ${res.status} from ${hideKey(url)}${reason && `: ${reason}`}`,
        );
        return undefined;
      }

      return await readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to fetch models from ${providerId}: ${message}`);
      return undefined;
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * LM Studio: the REST `/api/v0/models` (type, context, tool use) first. A
   * server that does not expose it (older LM Studio, or a proxy that only
   * forwards the OpenAI-compatible `/v1`; also a 2xx that is not a model list)
   * still lists its models on
   * `/v1/models`, so discovery never ends up empty just because the richer
   * endpoint is missing (local-lmstudio G1: "with fallback to /v1/models").
   */
  private async fetchLmStudioModels(
    config: FetcherConfig,
    url: string,
    apiKey: string,
    providerId: string,
  ): Promise<DiscoveredModel[]> {
    const headers = config.buildHeaders(apiKey);
    const richV1 = lmStudioV1AsList(await this.requestModelsJson(url, headers, apiKey, providerId));
    if (Array.isArray((richV1 as { data?: unknown } | undefined)?.data)) {
      return filterNonChatModels(config.parse(richV1, providerId), 'lmstudio');
    }
    const base = getLocalServerBaseUrl('lmstudio');
    const richV0 = await this.requestModelsJson(
      `${base}/api/v0/models`,
      headers,
      apiKey,
      providerId,
    );
    if (Array.isArray((richV0 as { data?: unknown } | undefined)?.data)) {
      return filterNonChatModels(config.parse(richV0, providerId), 'lmstudio');
    }
    const openai = await this.requestModelsJson(`${base}/v1/models`, headers, apiKey, providerId);
    if (openai === undefined) return [];
    return filterNonChatModels(parseOpenAI(openai, providerId), 'lmstudio');
  }

  /**
   * Requesty lists decision models inside `GET /v1/models` with `api: "chat"`.
   * Fetching `GET /v1/models/decision` alongside it separates decision-only
   * models (`outputModalities: ['decisions']`, `outputPricePerToken: 0`) from
   * chat models, while preserving hybrid models like `openai/gpt-6-luna`.
   */
  private async fetchRequestyModels(
    config: FetcherConfig,
    url: string,
    headers: Record<string, string>,
    apiKey: string,
    providerId: string,
    resolved?: ResolvedProviderUrl,
  ): Promise<DiscoveredModel[]> {
    const decisionUrl = url.replace(/\/models(?:\?.*)?$/, '/models/decision');
    const serviceUrl = (kind: string) => decisionUrl.replace(/decision$/, kind);
    const [chatBody, decisionBody, embeddingBody, transcriptionBody] = await Promise.all([
      this.requestModelsJson(url, headers, apiKey, providerId, resolved),
      this.requestModelsJson(decisionUrl, headers, apiKey, providerId),
      this.requestModelsJson(serviceUrl('embedding'), headers, apiKey, providerId),
      this.requestModelsJson(serviceUrl('transcription'), headers, apiKey, providerId),
    ]);
    const parsedChat = chatBody !== undefined ? config.parse(chatBody, providerId) : [];
    // Without the chat list the fetch failed: report nothing rather than half a catalog.
    const chatModels =
      parsedChat.length === 0
        ? []
        : [
            ...parsedChat,
            ...parseRequestyService(embeddingBody, providerId, 'embeddings'),
            ...parseRequestyService(transcriptionBody, providerId, 'transcription'),
          ];
    const decisionModels =
      decisionBody !== undefined && decisionBody !== chatBody
        ? parseRequestyDecision(decisionBody, providerId)
        : [];
    if (decisionModels.length === 0) {
      return filterNonChatModels(chatModels, 'requesty');
    }
    const decisionById = new Map(decisionModels.map((m) => [m.id, m]));
    const HYBRID_REQUESTY_IDS = new Set(['openai/gpt-6-luna']);
    const merged: DiscoveredModel[] = [];
    const seen = new Set<string>();
    for (const model of chatModels) {
      seen.add(model.id);
      const dec = decisionById.get(model.id);
      if (!dec) {
        merged.push(model);
      } else if (HYBRID_REQUESTY_IDS.has(model.id)) {
        merged.push({ ...model, outputModalities: ['text', 'decisions'] });
      } else {
        // Decision-only model that Requesty mislabelled as `api: "chat"` in /v1/models.
        merged.push({
          ...dec,
          inputPricePerToken: dec.inputPricePerToken ?? model.inputPricePerToken,
        });
      }
    }
    for (const dec of decisionModels) {
      if (!seen.has(dec.id)) merged.push(dec);
    }
    return filterNonChatModels(merged, 'requesty');
  }

  /**
   * Local Ollama `/api/tags` does not distinguish decision models from chat
   * models; probing `POST /api/show` detects `capabilities: ["decision"]` and
   * marks them with `outputModalities: ['decisions']`.
   */
  private async fetchOllamaLocalModels(
    config: FetcherConfig,
    url: string,
    headers: Record<string, string>,
    apiKey: string,
    providerId: string,
    resolved?: ResolvedProviderUrl,
  ): Promise<DiscoveredModel[]> {
    const models = await this.fetchModelList(
      url,
      headers,
      config,
      apiKey,
      providerId,
      'ollama',
      resolved,
    );
    if (models.length === 0) return models;
    const showUrl = url.replace(/\/api\/tags(?:\?.*)?$/, '/api/show');
    const enriched = await Promise.all(
      models.map(async (model) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Math.min(2_000, this.fetchTimeoutMs()));
        try {
          const res = await fetchProviderUrl(
            builtInProviderUrl(showUrl),
            {
              method: 'POST',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify({ name: model.id }),
              signal: controller.signal,
            },
            showUrl,
          );
          if (!res.ok) return model;
          const info = (await readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal)) as {
            capabilities?: unknown;
          };
          const caps = Array.isArray(info?.capabilities)
            ? info.capabilities
                .filter((c): c is string => typeof c === 'string')
                .map((c) => c.toLowerCase())
            : [];
          if (caps.includes('decision') || caps.includes('decisions')) {
            const hasChat = caps.includes('completion') || caps.includes('chat');
            return {
              ...model,
              outputModalities: hasChat
                ? (['text', 'decisions'] as const)
                : (['decisions'] as const),
            };
          }
          return model;
        } catch {
          return model;
        } finally {
          clearTimeout(timer);
        }
      }),
    );
    return enriched;
  }

  /**
   * Catalogued and Claude CRIS profiles offered in the connection's region. If
   * the control plane can't be reached, the profiles from the last discovery
   * are kept.
   */
  private async fetchBedrockCrisProfiles(
    apiKey: string,
    profiles: ResolvedProviderUrl,
    providerId: string,
    previousModels: readonly DiscoveredModel[],
  ): Promise<DiscoveredModel[]> {
    try {
      const signal = AbortSignal.timeout(this.fetchTimeoutMs());
      const res = await fetchProviderUrl(profiles, {
        headers: await authorizeCloudRequest(apiKey, {
          method: 'GET',
          url: profiles.url,
          headers: cloudSafeHeaders(bearerHeaders)(apiKey),
        }),
        signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await readJsonCapped(res, MAX_MODELS_BODY_BYTES, signal)) as {
        nextToken?: string;
      };
      if (body.nextToken) {
        this.logger.warn(
          'Bedrock listed more than 1000 inference profiles; only the first 1000 were checked',
        );
      }
      return parseBedrockCrisProfiles(body, providerId);
    } catch (err) {
      const kept = previousModels.filter((model) => isBedrockRuntimeProfile(model.id));
      this.logger.warn(
        `Could not list Bedrock inference profiles (${String(err)}); ` +
          `kept ${kept.length} from the last discovery`,
      );
      return kept;
    }
  }

  private async fetchFireworksModels(
    config: FetcherConfig,
    apiKey: string,
    providerId: string,
    modelsUrl?: ResolvedProviderUrl,
  ): Promise<DiscoveredModel[]> {
    const headers = config.buildHeaders(apiKey);
    const listing = modelsUrl ?? builtInProviderUrl(FIREWORKS_MODELS_URL);
    const all: DiscoveredModel[] = [];
    let pageToken: string | undefined;
    let pageCount = 0;
    const seenPageTokens = new Set<string>();

    try {
      do {
        if (pageToken) {
          if (seenPageTokens.has(pageToken)) {
            this.logger.warn(
              `Stopping Fireworks model pagination after repeated token ${pageToken}`,
            );
            break;
          }
          seenPageTokens.add(pageToken);
        }

        const url = this.buildFireworksModelsUrl(listing.url, pageToken);
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), this.fetchTimeoutMs());
        let body: unknown;
        try {
          const res = await fetchProviderUrl(listing, { headers, signal: controller.signal }, url);
          pageCount += 1;

          if (!res.ok) {
            this.logger.warn(`Provider ${providerId} returned ${res.status} from ${url}`);
            return [];
          }

          body = await readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal);
        } finally {
          clearTimeout(timeout);
        }
        all.push(...config.parse(body, providerId));
        const nextPageToken = (body as { nextPageToken?: unknown })?.nextPageToken;
        pageToken =
          typeof nextPageToken === 'string' && nextPageToken.length > 0 ? nextPageToken : undefined;
        if (pageToken && pageCount >= FIREWORKS_MODELS_MAX_PAGES) {
          this.logger.warn(
            `Stopping Fireworks model pagination after ${FIREWORKS_MODELS_MAX_PAGES} pages`,
          );
          pageToken = undefined;
        }
      } while (pageToken);

      return filterNonChatModels(all, 'fireworks');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to fetch models from ${providerId}: ${message}`);
      return [];
    }
  }

  private buildFireworksModelsUrl(base: string, pageToken?: string): string {
    const params = new URLSearchParams({
      filter: 'supports_serverless=true',
      pageSize: String(FIREWORKS_MODELS_PAGE_SIZE),
    });
    if (pageToken) params.set('pageToken', pageToken);
    return `${base}${base.includes('?') ? '&' : '?'}${params.toString()}`;
  }

  private async fetchPioneerModels(
    config: FetcherConfig,
    apiKey: string,
    providerId: string,
    authType?: string,
    modelsUrl?: ResolvedProviderUrl,
    baseCatalogUrl?: ResolvedProviderUrl,
  ): Promise<DiscoveredModel[]> {
    const headers = config.buildHeaders(apiKey, authType);
    const listing = modelsUrl ?? builtInProviderUrl(PIONEER_MODELS_URL);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.fetchTimeoutMs());
      let models: DiscoveredModel[];
      try {
        const res = await fetchProviderUrl(listing, {
          headers,
          signal: controller.signal,
        });

        if (!res.ok) {
          this.logger.warn(`Provider ${providerId} returned ${res.status} from ${listing.url}`);
          return [];
        }

        models = config.parse(
          await readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal),
          providerId,
        );
      } finally {
        clearTimeout(timeout);
      }
      const catalog = await this.fetchPioneerBaseCatalog(baseCatalogUrl);
      return filterNonChatModels(enrichPioneerModels(models, catalog), 'pioneer');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to fetch models from ${providerId}: ${message}`);
      return [];
    }
  }

  private async fetchPioneerBaseCatalog(
    catalogUrl: ResolvedProviderUrl = builtInProviderUrl(PIONEER_BASE_MODELS_URL),
  ): Promise<Map<string, PioneerBaseModelEntry>> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.fetchTimeoutMs());
    try {
      const res = await fetchProviderUrl(catalogUrl, { signal: controller.signal });
      if (!res.ok) {
        this.logger.warn(`Pioneer base model catalog returned ${res.status}`);
        return new Map();
      }
      return parsePioneerBaseCatalog(
        await readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to fetch Pioneer base model catalog: ${message}`);
      return new Map();
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * OpenCode and OpenCode Go publish their catalogs with protocol and list
   * prices at `/inference[/go]/v1/models`. The free key (`public`) reaches
   * only the models without a price, so a keyless OpenCode lists just those.
   */
  private async fetchOpencodeModels(
    provider: OpencodeCatalogProvider,
    apiKey: string,
    forceRefresh = false,
  ): Promise<DiscoveredModel[]> {
    if (!this.opencodeCatalog) return [];
    const entries = forceRefresh
      ? await this.opencodeCatalog.refresh(provider)
      : await this.opencodeCatalog.list(provider);
    const freeOnly = provider === 'opencode' && apiKey === OPENCODE_FREE_KEY;
    return entries
      .filter((entry) => !freeOnly || entry.free)
      .map((entry) => opencodeDiscoveredModel(provider, entry));
  }

  /** A connection's own catalog URL (the inference host's `/v1/models` shape). */
  private async fetchOpencodeModelsFrom(
    provider: OpencodeCatalogProvider,
    apiKey: string,
    listing: ResolvedProviderUrl,
  ): Promise<DiscoveredModel[]> {
    try {
      const signal = AbortSignal.timeout(this.fetchTimeoutMs());
      const res = await fetchProviderUrl(listing, {
        headers: { 'user-agent': OPENCODE_USER_AGENT },
        signal,
      });
      if (!res.ok) {
        this.logger.warn(`Provider ${provider} returned ${res.status} from ${listing.url}`);
        return [];
      }
      const freeOnly = provider === 'opencode' && apiKey === OPENCODE_FREE_KEY;
      return parseOpencodeCatalog(await readJsonCapped(res, MAX_MODELS_BODY_BYTES, signal))
        .filter((entry) => !freeOnly || entry.free)
        .map((entry) => opencodeDiscoveredModel(provider, entry));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to fetch models from ${provider}: ${message}`);
      return [];
    }
  }

  private async fetchKiroModels(
    apiKey: string,
    modelsUrl: ResolvedProviderUrl = builtInProviderUrl(KIRO_BASE_URL),
  ): Promise<DiscoveredModel[]> {
    const models: DiscoveredModel[] = [];
    let nextToken: string | undefined;

    try {
      for (let page = 0; page < 10; page += 1) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), this.fetchTimeoutMs());
        let body: unknown;
        try {
          const res = await fetchProviderUrl(modelsUrl, {
            method: 'POST',
            headers: buildKiroHeaders(apiKey, KIRO_MODELS_TARGET),
            body: JSON.stringify({
              origin: 'KIRO_CLI',
              maxResults: 100,
              ...(nextToken ? { nextToken } : {}),
            }),
            signal: controller.signal,
          });

          if (!res.ok) {
            this.logger.warn(`Provider kiro returned ${res.status} from ${modelsUrl.url}`);
            return [];
          }

          body = await readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal);
        } finally {
          clearTimeout(timeout);
        }
        models.push(...parseKiroModels(body, 'kiro'));
        const maybeNextToken = (body as { nextToken?: unknown; next_token?: unknown }).nextToken;
        const snakeNextToken = (body as { next_token?: unknown }).next_token;
        nextToken =
          typeof maybeNextToken === 'string'
            ? maybeNextToken
            : typeof snakeNextToken === 'string'
              ? snakeNextToken
              : undefined;
        if (!nextToken) break;
      }

      return filterNonChatModels(models, 'kiro');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to fetch models from kiro: ${message}`);
      return [];
    }
  }

  private async fetchClinePassModels(
    recommendedUrl?: ResolvedProviderUrl,
  ): Promise<DiscoveredModel[]> {
    const contextFields = contextWindowFields(
      getSubscriptionCapabilities('cline-pass')?.maxContextWindow,
    );
    const toDiscovered = (id: string): DiscoveredModel => ({
      id,
      displayName: id,
      provider: 'cline-pass',
      ...contextFields,
      inputPricePerToken: null,
      outputPricePerToken: null,
      capabilityReasoning: true,
      capabilityCode: true,
      qualityScore: 3,
    });

    const live = await this.fetchClinePassRecommendedModels(recommendedUrl);
    if (live.length > 0) return live.map(toDiscovered);

    // Fall back to the bundled list when the recommended-models endpoint is
    // unreachable or lists no ClinePass entries.
    const known = getSubscriptionKnownModels('cline-pass') ?? [];
    return known.map(toDiscovered);
  }

  /**
   * ClinePass publishes its current lineup at a public recommended-models
   * endpoint on its own API host. The response is unauthenticated, so the
   * operator's key is not sent.
   */
  private async fetchClinePassRecommendedModels(
    recommendedUrl: ResolvedProviderUrl = builtInProviderUrl(CLINE_PASS_RECOMMENDED_MODELS_URL),
  ): Promise<string[]> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.fetchTimeoutMs());
    try {
      const res = await fetchProviderUrl(recommendedUrl, {
        signal: controller.signal,
      });
      if (!res.ok) {
        this.logger.warn(`cline-pass returned ${res.status} from recommended-models`);
        return [];
      }
      const body = (await readJsonCapped(res, MAX_MODELS_BODY_BYTES, controller.signal)) as {
        clinePass?: unknown;
      } | null;
      const entries = body?.clinePass;
      if (!Array.isArray(entries)) return [];
      const ids = new Set<string>();
      for (const entry of entries) {
        const id = (entry as { id?: unknown } | null)?.id;
        if (typeof id === 'string' && id.startsWith('cline-pass/')) ids.add(id);
      }
      return [...ids];
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to fetch cline-pass recommended models: ${message}`);
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }
}

function opencodeDiscoveredModel(
  provider: OpencodeCatalogProvider,
  entry: OpencodeCatalogEntry,
): DiscoveredModel {
  const inputModalities = entry.inputModalities.some((m) => m.startsWith('image'))
    ? (['text', 'image'] as const)
    : (['text'] as const);
  return {
    id: `${provider}/${entry.id}`,
    displayName: entry.name,
    provider,
    ...contextWindowFields(entry.contextWindow),
    ...(provider === 'opencode-go'
      ? // A subscription: quota cost is recorded per request, not shown as a price.
        { inputPricePerToken: 0, outputPricePerToken: 0 }
      : {
          inputPricePerToken: entry.inputPricePerToken,
          outputPricePerToken: entry.outputPricePerToken,
        }),
    ...(provider !== 'opencode-go' && entry.cacheReadPricePerToken != null
      ? { cacheReadPricePerToken: entry.cacheReadPricePerToken }
      : {}),
    ...(provider !== 'opencode-go' && entry.cacheWritePricePerToken != null
      ? { cacheWritePricePerToken: entry.cacheWritePricePerToken }
      : {}),
    capabilityReasoning: entry.reasoning,
    capabilityCode: !entry.decision,
    inputModalities,
    ...(entry.decision ? { outputModalities: ['decisions'] as const } : {}),
    qualityScore: 3,
  };
}
