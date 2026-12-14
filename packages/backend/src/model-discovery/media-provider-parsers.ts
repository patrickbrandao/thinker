import { DEFAULT_CONTEXT_WINDOW, type DiscoveredModel } from './model-fetcher';
import type { ServiceOutput } from './service-models';

/**
 * Listings of the providers that mostly serve something other than chat:
 * ElevenLabs, Deepgram, Voyage AI, Jina AI and Cohere. None of them answers an
 * OpenAI-shaped `/models`, and two leave part of their models out of it
 * (docs/externos/api/api-{elevenlabs,deepgram,voyage,jina,cohere}.md).
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function positive(value: unknown): number | undefined {
  return typeof value === 'number' && value > 0 ? value : undefined;
}

function model(
  provider: string,
  id: string,
  output: ServiceOutput | null,
  facts: { displayName?: string; contextWindow?: number; pricePerToken?: number } = {},
): DiscoveredModel {
  return {
    id,
    displayName: facts.displayName || id,
    provider,
    contextWindow: facts.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    contextWindowSource: facts.contextWindow ? 'provider' : 'default',
    inputPricePerToken: facts.pricePerToken ?? null,
    outputPricePerToken: facts.pricePerToken !== undefined ? 0 : null,
    capabilityReasoning: false,
    capabilityCode: false,
    qualityScore: 3,
    ...(output
      ? {
          inputModalities: output === 'transcription' ? ['audio'] : ['text'],
          outputModalities: [output],
        }
      : {}),
  };
}

const perMillion = (usd: number) => usd / 1_000_000;

/** Speech-to-text ids ElevenLabs accepts but does not list. */
const ELEVENLABS_SCRIBE = ['scribe_v3', 'scribe_v2', 'scribe_v2_medical', 'scribe_v1'];

export function parseElevenLabs(body: unknown, provider: string): DiscoveredModel[] {
  const speech = records(body)
    .filter((m) => typeof m.model_id === 'string' && m.can_do_text_to_speech === true)
    .map((m) =>
      model(provider, m.model_id as string, 'speech', {
        displayName: typeof m.name === 'string' ? m.name : undefined,
      }),
    );
  if (speech.length === 0) return [];
  return [...speech, ...ELEVENLABS_SCRIBE.map((id) => model(provider, id, 'transcription'))];
}

/** Aliases Deepgram documents and leaves out of its catalog. */
const DEEPGRAM_ALIASES = ['nova-3', 'nova-2'];

export function parseDeepgram(body: unknown, provider: string): DiscoveredModel[] {
  if (!isRecord(body)) return [];
  // One entry per language and version: the canonical name is the model id.
  const names = (list: unknown, keep: (m: Record<string, unknown>) => boolean) => [
    ...new Set(
      records(list)
        .filter(keep)
        .map((m) => m.canonical_name)
        .filter((name): name is string => typeof name === 'string' && name.length > 0),
    ),
  ];
  const transcription = names(body.stt, (m) => m.batch === true);
  const speech = names(body.tts, () => true);
  if (transcription.length === 0 && speech.length === 0) return [];
  return [...new Set([...(transcription.length > 0 ? DEEPGRAM_ALIASES : []), ...transcription])]
    .map((id) => model(provider, id, 'transcription'))
    .concat(speech.map((id) => model(provider, id, 'speech')));
}

export function parseJina(body: unknown, provider: string): DiscoveredModel[] {
  if (!isRecord(body)) return [];
  return records(body.data).flatMap((m) => {
    if (typeof m.id !== 'string') return [];
    const id = m.id.replace(/^jina-ai\//, '');
    const outputs = Array.isArray(m.output_modalities) ? m.output_modalities : [];
    const output: ServiceOutput | null = /reranker/i.test(id)
      ? 'rerank'
      : outputs.includes('embeddings')
        ? 'embeddings'
        : null;
    if (!output) return [];
    const price = Number((m.pricing as { prompt?: unknown } | undefined)?.prompt);
    return [
      model(provider, id, output, {
        contextWindow: positive(m.context_length),
        ...(Number.isFinite(price) && price > 0 ? { pricePerToken: price } : {}),
      }),
    ];
  });
}

const COHERE_OUTPUTS: Readonly<Record<string, ServiceOutput>> = {
  embed: 'embeddings',
  rerank: 'rerank',
  transcriptions: 'transcription',
};

export function parseCohere(body: unknown, provider: string): DiscoveredModel[] {
  if (!isRecord(body)) return [];
  return records(body.models).flatMap((m) => {
    if (typeof m.name !== 'string') return [];
    const endpoints = Array.isArray(m.endpoints) ? (m.endpoints as unknown[]) : [];
    const contextWindow = positive(m.context_length);
    if (endpoints.includes('chat')) return [model(provider, m.name, null, { contextWindow })];
    const route = Object.keys(COHERE_OUTPUTS).find((name) => endpoints.includes(name));
    return route ? [model(provider, m.name, COHERE_OUTPUTS[route]!, { contextWindow })] : [];
  });
}

/** Tavily's search depths and extraction depths: its API has no models. */
const TAVILY_MODELS: readonly [id: string, output: ServiceOutput, name: string][] = [
  ['search', 'search', 'Search (basic)'],
  ['search-fast', 'search', 'Search (fast)'],
  ['search-ultra-fast', 'search', 'Search (ultra-fast)'],
  ['search-advanced', 'search', 'Search (advanced)'],
  ['extract', 'web_fetch', 'Extract (basic)'],
  ['extract-advanced', 'web_fetch', 'Extract (advanced)'],
];

export function tavilyModels(provider: string): DiscoveredModel[] {
  return TAVILY_MODELS.map(([id, output, displayName]) =>
    model(provider, id, output, { displayName }),
  );
}

/** Voyage AI has no listing: its documented models, with USD per million tokens. */
const VOYAGE_MODELS: readonly [id: string, output: ServiceOutput, context: number, usd: number][] =
  [
    ['voyage-4-large', 'embeddings', 32_000, 0.12],
    ['voyage-4', 'embeddings', 32_000, 0.06],
    ['voyage-4-lite', 'embeddings', 32_000, 0.02],
    ['voyage-code-4', 'embeddings', 32_000, 0.12],
    ['voyage-3-large', 'embeddings', 32_000, 0.18],
    ['voyage-3.5', 'embeddings', 32_000, 0.06],
    ['voyage-3.5-lite', 'embeddings', 32_000, 0.02],
    ['voyage-code-3', 'embeddings', 32_000, 0.18],
    ['voyage-finance-2', 'embeddings', 32_000, 0.12],
    ['voyage-law-2', 'embeddings', 16_000, 0.12],
    ['rerank-3', 'rerank', 32_000, 0.05],
    ['rerank-3-lite', 'rerank', 32_000, 0.02],
    ['rerank-2.5', 'rerank', 32_000, 0.05],
    ['rerank-2.5-lite', 'rerank', 32_000, 0.02],
  ];

export function voyageModels(provider: string): DiscoveredModel[] {
  return VOYAGE_MODELS.map(([id, output, contextWindow, usd]) =>
    model(provider, id, output, { contextWindow, pricePerToken: perMillion(usd) }),
  );
}
