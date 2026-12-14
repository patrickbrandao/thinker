/**
 * What is known about one model of a registered local server (Ollama,
 * LM Studio, llama.cpp, vLLM, SGLang...), and how a new reading of the server updates it.
 */

/** The `reasoning_effort` levels the model takes; empty when it takes none. */
export interface LocalModelReasoning {
  efforts: string[];
  default?: string;
}

/** `loaded`: the window the server runs the model with; `max`: only what the model could take. */
export type LocalContextSource = 'loaded' | 'max';
export type LocalManualField = 'context_window' | 'capabilities';

/** Stored when neither the user nor the server gave a window: never counts as typed. */
export const LOCAL_DEFAULT_CONTEXT_WINDOW = 128000;

/** What a local model answers with; a decision model or a service has no `text`. */
export const LOCAL_MODEL_OUTPUTS = [
  'text',
  'decisions',
  'embeddings',
  'rerank',
  'transcription',
  'search',
] as const;
export type LocalModelOutput = (typeof LOCAL_MODEL_OUTPUTS)[number];

/** One reading of the server. A capability in neither list is unknown. */
export interface LocalModelReport<C extends string = string> {
  context_window?: number;
  context_source?: LocalContextSource;
  capabilities?: C[];
  unsupported?: C[];
  reasoning?: LocalModelReasoning;
  params?: Record<string, number>;
  /** Set only for models that serve more than, or other than, text; absent means text. */
  output_modalities?: LocalModelOutput[];
}

/** The stored model: a reading plus the fields the user typed. */
export interface LocalModelFacts<C extends string = string> extends LocalModelReport<C> {
  manual?: LocalManualField[];
}

/**
 * Update a stored model from what the server reports now. Typed fields win,
 * silence keeps what was known, and the window the server really runs outlives
 * a later reading that only knows the maximum. `trusted` is a refresh of this
 * server the user asked for. Without it, a row older than `manual` keeps its
 * window and its capabilities, since either may have been typed.
 */
export function mergeLocalModel<C extends string, M extends LocalModelFacts<C>>(
  stored: M,
  report: LocalModelReport<C>,
  trusted: boolean,
): M {
  const next: M = { ...stored };
  const manual = stored.manual ?? [];
  const maybeTyped = !trusted && stored.manual === undefined;
  const keepWindow =
    manual.includes('context_window') ||
    (maybeTyped &&
      stored.context_window !== undefined &&
      stored.context_window !== LOCAL_DEFAULT_CONTEXT_WINDOW) ||
    (report.context_source !== 'loaded' && stored.context_source === 'loaded');
  if (!keepWindow && report.context_window !== undefined) {
    next.context_window = report.context_window;
    next.context_source = report.context_source;
  }
  if (!manual.includes('capabilities')) {
    const lacks = (report.unsupported ?? []).filter(
      (c) => !maybeTyped || !stored.capabilities?.includes(c),
    );
    const answered = new Set<C>([...(report.capabilities ?? []), ...lacks]);
    const keep = (list?: C[]) => (list ?? []).filter((c) => !answered.has(c));
    next.capabilities = [...keep(stored.capabilities), ...(report.capabilities ?? [])];
    next.unsupported = [...keep(stored.unsupported), ...lacks];
    if (answered.has('reasoning' as C)) next.reasoning = report.reasoning;
  } else if (report.reasoning && next.capabilities?.includes('reasoning' as C)) {
    next.reasoning = report.reasoning;
  }
  if (report.params) next.params = report.params;
  if (report.output_modalities) next.output_modalities = report.output_modalities;
  if (trusted) next.manual = manual;
  for (const key of ['capabilities', 'unsupported'] as const) {
    if (next[key]?.length === 0) delete next[key];
  }
  if (next.reasoning === undefined) delete next.reasoning;
  return next;
}
