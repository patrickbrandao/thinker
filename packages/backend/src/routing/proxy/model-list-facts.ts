import { EFFORT_SCALE, type ModelRoute, type ProviderParamSpec } from 'thinker-shared';
import type { DiscoveredModel } from '../../model-discovery/model-fetcher';
import {
  resolveModelCapabilityMetadata,
  type ResolvedCapabilityMetadata,
} from '../../model-discovery/model-capabilities';
import { serviceOutputOf } from '../../model-discovery/service-models';
import { catalogModelMatchesRoute } from '../virtual-models/model-list-scope';

/**
 * What `/v1/models` can say about a model beyond its id and window, judged
 * from the param catalog (MPS), models.dev and discovery. `null` always means
 * "unknown", never "unsupported": a field is published only when known.
 * Effort levels are in the provider's own vocabulary (`low|medium|high|max`
 * for Claude, `none|low|...|xhigh` for OpenAI); the proxy maps any caller
 * effort onto them (param-policy).
 */
export interface ModelFacts {
  maxOutputTokens: number | null;
  /** OpenRouter-style names of the request params the model takes. */
  supportedParameters: readonly string[] | null;
  efforts: readonly string[] | null;
  defaultEffort: string | null;
  /** Anthropic `thinking.type` values the model takes. */
  thinkingTypes: readonly string[] | null;
  reasoning: boolean | null;
  imageInput: boolean | null;
  audioInput: boolean | null;
  structuredOutputs: boolean | null;
  tools: boolean | null;
}

export const UNKNOWN_FACTS: ModelFacts = {
  maxOutputTokens: null,
  supportedParameters: null,
  efforts: null,
  defaultEffort: null,
  thinkingTypes: null,
  reasoning: null,
  imageInput: null,
  audioInput: null,
  structuredOutputs: null,
  tools: null,
};

const MAX_TOKEN_PATHS = new Set(['max_tokens', 'max_completion_tokens', 'max_output_tokens']);

/** Catalog param roots published under their own (OpenRouter) name. */
const PASSTHROUGH_PARAMS = new Set([
  'temperature',
  'top_p',
  'top_k',
  'min_p',
  'frequency_penalty',
  'presence_penalty',
  'repetition_penalty',
  'seed',
  'stop',
  'logprobs',
  'top_logprobs',
  'logit_bias',
  'response_format',
  'verbosity',
  'parallel_tool_calls',
  'web_search_options',
]);

const RENAMED_PARAMS: Record<string, string> = {
  stop_sequences: 'stop',
  // Local runtimes; the proxy translates the OpenRouter name back (local-runtime-wire.ts).
  repeat_penalty: 'repetition_penalty',
};

/** A spec path without the `extra_body.` wrapper some providers use. */
function bareRoot(path: string): string {
  const segments = path.split('.');
  const rest = segments[0] === 'extra_body' ? segments.slice(1) : segments;
  return rest[0] ?? '';
}

function isEffortSpec(spec: ProviderParamSpec): boolean {
  return spec.type === 'enum' && /(^|\.)(reasoning_)?effort$/.test(spec.path);
}

function stringValues(spec: ProviderParamSpec | undefined): string[] | null {
  if (!spec?.values) return null;
  return spec.values.filter((v): v is string => typeof v === 'string');
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** The facts of one catalog model. */
export function modelFacts(
  model: DiscoveredModel,
  specs: readonly ProviderParamSpec[],
  resolved: ResolvedCapabilityMetadata,
): ModelFacts {
  const entry = resolved.modelsDevEntry;
  const hasSpecs = specs.length > 0;
  const maxTokensSpec = specs.find((s) => MAX_TOKEN_PATHS.has(s.path));
  const thinkingSpec = specs.find((s) => s.path === 'thinking.type');
  // A local server knows its own build and model file; the catalogs describe
  // the original model (a text-only GGUF of a multimodal one, for instance).
  const runtime = model.runtimeFacts;
  // A level offered while the server has not said the model reasons is a guess.
  const unknownReasoning = runtime !== undefined && runtime.reasoning === undefined;
  const effortSpec = unknownReasoning ? undefined : specs.find(isEffortSpec);
  const reasoning =
    runtime?.reasoning ??
    (hasSpecs && !unknownReasoning
      ? specs.some((s) => s.group === 'reasoning')
      : (entry?.reasoning ?? null));
  const tools =
    runtime?.tools ?? entry?.toolCall ?? (resolved.capabilities?.includes('tools') ? true : null);
  const structuredOutputs = runtime?.structuredOutputs ?? entry?.structuredOutput ?? null;
  const inputModalities = resolved.inputModalities ?? model.inputModalities;

  let supportedParameters: string[] | null = null;
  if (hasSpecs) {
    const out = new Set<string>(['max_tokens']);
    for (const spec of specs) {
      const root = bareRoot(spec.path);
      const name = RENAMED_PARAMS[root] ?? root;
      if (PASSTHROUGH_PARAMS.has(name)) out.add(name);
    }
    if (tools !== false) {
      out.add('tools');
      out.add('tool_choice');
    }
    if (structuredOutputs !== false) out.add('response_format');
    if (structuredOutputs === true) out.add('structured_outputs');
    if (reasoning) {
      out.add('reasoning');
      out.add('include_reasoning');
    }
    if (effortSpec) out.add('reasoning_effort');
    supportedParameters = [...out].sort();
  }

  const effortDefault = effortSpec?.default;
  return {
    maxOutputTokens: positive(entry?.maxOutputTokens) ?? positive(maxTokensSpec?.range?.max),
    supportedParameters,
    efforts: hasSpecs && !unknownReasoning ? (stringValues(effortSpec) ?? []) : null,
    defaultEffort: typeof effortDefault === 'string' ? effortDefault : null,
    thinkingTypes: hasSpecs ? (stringValues(thinkingSpec) ?? []) : null,
    reasoning,
    imageInput: runtime?.imageInput ?? (inputModalities ? inputModalities.includes('image') : null),
    audioInput: inputModalities ? inputModalities.includes('audio') : null,
    structuredOutputs,
    tools,
  };
}

/** What `resolveCatalogFacts` reads the param catalog from. */
type ParamSpecSource = Parameters<typeof resolveModelCapabilityMetadata>[1] & {
  getSpecs(
    provider: string,
    authType: NonNullable<DiscoveredModel['authType']>,
    model: string,
  ): Promise<readonly ProviderParamSpec[]>;
};

/**
 * The facts and the resolved capability metadata of every model of a catalog
 * snapshot. `/v1/models` and the dashboard's harness model list both read
 * from it, so they report the same limits and effort levels.
 */
export async function resolveCatalogFacts(
  models: readonly DiscoveredModel[],
  paramSpecs: ParamSpecSource,
  modelsDevSync: Parameters<typeof resolveModelCapabilityMetadata>[2],
): Promise<{
  resolved: Map<DiscoveredModel, ResolvedCapabilityMetadata>;
  factsOf: (model: DiscoveredModel) => ModelFacts;
}> {
  const resolved = new Map<DiscoveredModel, ResolvedCapabilityMetadata>();
  const facts = new Map<DiscoveredModel, ModelFacts>();
  await Promise.all(
    models.map(async (model) => {
      const [meta, specs] = await Promise.all([
        resolveModelCapabilityMetadata(model, paramSpecs, modelsDevSync),
        paramSpecs.getSpecs(model.provider, model.authType ?? 'api_key', model.id),
      ]);
      resolved.set(model, meta);
      // The param catalog and models.dev limits are about chat.
      facts.set(model, serviceOutputOf(model) ? UNKNOWN_FACTS : modelFacts(model, specs, meta));
    }),
  );
  return { resolved, factsOf: (model) => facts.get(model) ?? UNKNOWN_FACTS };
}

const rank = (level: string) => (EFFORT_SCALE as readonly string[]).indexOf(level);

/** Union of the known lists, in first-seen order (efforts: scale order). */
function union(lists: ReadonlyArray<readonly string[] | null>): readonly string[] | null {
  const known = lists.filter((l): l is readonly string[] => l !== null);
  if (known.length === 0) return null;
  return [...new Set(known.flat())];
}

function anyTrue(values: ReadonlyArray<boolean | null>): boolean | null {
  if (values.some((v) => v === true)) return true;
  return values.some((v) => v === false) ? false : null;
}

/**
 * Facts of `auto` and virtual models: everything any of the routes they can
 * reach offers (the union of params and effort levels, the largest output
 * limit). The proxy fits each attempt to the route that serves it
 * (param-fit.ts), so a level one route lacks moves to one it has, and a
 * route without effort receives none. Unknown fields of a route add nothing.
 */
export function commonFacts(list: readonly ModelFacts[]): ModelFacts {
  if (list.length === 0) return UNKNOWN_FACTS;
  const outputs = list.map((f) => f.maxOutputTokens).filter((o): o is number => o !== null);
  const defaults = new Set(list.map((f) => f.defaultEffort).filter((d) => d !== null));
  const efforts = union(list.map((f) => f.efforts));
  return {
    maxOutputTokens: outputs.length > 0 ? Math.max(...outputs) : null,
    supportedParameters:
      union(list.map((f) => f.supportedParameters))
        ?.slice()
        .sort() ?? null,
    efforts: efforts ? [...efforts].sort((a, b) => rank(a) - rank(b)) : null,
    defaultEffort: defaults.size === 1 ? [...defaults][0] : null,
    thinkingTypes: union(list.map((f) => f.thinkingTypes)),
    reasoning: anyTrue(list.map((f) => f.reasoning)),
    imageInput: anyTrue(list.map((f) => f.imageInput)),
    audioInput: anyTrue(list.map((f) => f.audioInput)),
    structuredOutputs: anyTrue(list.map((f) => f.structuredOutputs)),
    tools: anyTrue(list.map((f) => f.tools)),
  };
}

/**
 * Facts of a routed entry (`auto`, a virtual model) from the routes it can
 * reach. A route the catalog cannot match (cold discovery, unpinned) adds
 * nothing; with no route matched everything is unknown.
 */
export function routedFacts(
  routes: readonly ModelRoute[] | undefined,
  catalog: readonly DiscoveredModel[],
  factsOf: (model: DiscoveredModel) => ModelFacts,
): ModelFacts {
  if (!routes || routes.length === 0) return UNKNOWN_FACTS;
  const facts: ModelFacts[] = [];
  for (const route of routes) {
    facts.push(...catalog.filter((model) => catalogModelMatchesRoute(model, route)).map(factsOf));
  }
  return commonFacts(facts);
}

/** OpenRouter-style fields of a `/v1/models` entry (only the known ones). */
export interface OpenRouterModelFields {
  max_output_tokens?: number;
  top_provider?: { context_length?: number; max_completion_tokens: number };
  supported_parameters?: readonly string[];
  reasoning?: { supported_efforts: readonly string[]; default_effort?: string };
}

export function openRouterFields(
  facts: ModelFacts,
  contextLength: number | null | undefined,
): OpenRouterModelFields {
  const out: OpenRouterModelFields = {};
  if (facts.maxOutputTokens !== null) {
    out.max_output_tokens = facts.maxOutputTokens;
    out.top_provider = {
      ...(contextLength ? { context_length: contextLength } : {}),
      max_completion_tokens: facts.maxOutputTokens,
    };
  }
  if (facts.supportedParameters) out.supported_parameters = facts.supportedParameters;
  if (facts.efforts && facts.efforts.length > 0) {
    out.reasoning = {
      supported_efforts: facts.efforts,
      ...(facts.defaultEffort ? { default_effort: facts.defaultEffort } : {}),
    };
  }
  return out;
}

const support = (supported: boolean) => ({ supported });

/**
 * Anthropic `ModelInfo.capabilities` (SDK `ModelCapabilities`), or null when
 * nothing is known. Thinker serves no batches, citations, code execution or
 * context management, so those are always unsupported.
 */
export function anthropicCapabilities(facts: ModelFacts) {
  const known =
    facts.supportedParameters !== null || facts.reasoning !== null || facts.imageInput !== null;
  if (!known) return null;
  const efforts = facts.efforts ?? [];
  const has = (level: string) => efforts.includes(level);
  const thinkingTypes = facts.thinkingTypes ?? [];
  const reasoning = facts.reasoning === true;
  return {
    batch: support(false),
    citations: support(false),
    code_execution: support(false),
    context_management: {
      supported: false,
      clear_thinking_20251015: null,
      clear_tool_uses_20250919: null,
      compact_20260112: null,
    },
    effort: {
      supported: efforts.length > 0,
      low: support(has('low')),
      medium: support(has('medium')),
      high: support(has('high')),
      xhigh: support(has('xhigh')),
      max: support(has('max')),
    },
    image_input: support(facts.imageInput === true),
    pdf_input: support(false),
    structured_outputs: support(facts.structuredOutputs === true),
    thinking: {
      supported: reasoning,
      types: {
        adaptive: support(thinkingTypes.includes('adaptive')),
        enabled: support(
          thinkingTypes.includes('enabled') || (reasoning && thinkingTypes.length === 0),
        ),
      },
    },
  };
}
