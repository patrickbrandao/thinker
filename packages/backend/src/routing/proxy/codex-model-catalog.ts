import { CODEX_BASE_INSTRUCTIONS } from './codex-base-instructions';
import type { ModelFacts } from './model-list-facts';

/**
 * The model catalog Codex asks a gateway for (`GET /models?client_version=`,
 * Codex 0.174+): `{ "models": [ModelInfo] }`. The OpenAI list shape fails to
 * decode there and Codex silently shows its built-in OpenAI catalog instead
 * (docs/externos/harness/harness-codex.md, "Seleção de modelo e catálogo").
 */
export interface CodexModelInfo {
  slug: string;
  display_name: string;
  description: string | null;
  supported_reasoning_levels: { effort: string; description: string }[];
  default_reasoning_level: string | null;
  shell_type: 'shell_command';
  visibility: 'list';
  supported_in_api: true;
  priority: number;
  support_verbosity: boolean;
  truncation_policy: { mode: 'tokens'; limit: number };
  experimental_supported_tools: string[];
  base_instructions: string;
  apply_patch_tool_type: 'freeform' | null;
  supports_reasoning_summary_parameter: boolean;
  input_modalities: ('text' | 'image')[];
  context_window?: number;
}

export interface CodexCatalogSource {
  id: string;
  displayName: string;
  contextLength: number | null;
  facts: ModelFacts;
  /** Owner of a real model; `auto` and the virtual models have none. */
  group?: string;
}

/**
 * Codex reads at most 1 MiB of catalog, and every entry must carry its base
 * instructions (about 21 KB): the catalog stops before that limit. A model
 * left out still works; Codex gives it its built-in fallback metadata.
 */
export const CODEX_CATALOG_MAX_BYTES = 960_000;

const EFFORT_DESCRIPTIONS: Record<string, string> = {
  none: 'No reasoning',
  minimal: 'Fastest responses with minimal reasoning',
  low: 'Fast responses with lighter reasoning',
  medium: 'Balances speed and reasoning depth for everyday tasks',
  high: 'Greater reasoning depth for complex problems',
  xhigh: 'Extra high reasoning depth for complex problems',
  max: 'Maximum reasoning depth for the hardest problems',
};

/** OpenAI's own coding models take the freeform (`custom`) apply_patch tool. */
const FREEFORM_PATCH_RE = /(?:^|\/)(?:gpt-[5-9]|codex)/i;

function defaultEffort(facts: ModelFacts, efforts: readonly string[]): string | null {
  if (efforts.length === 0) return null;
  if (facts.defaultEffort && efforts.includes(facts.defaultEffort)) return facts.defaultEffort;
  return efforts.includes('medium') ? 'medium' : efforts[0];
}

export function toCodexModelInfo(source: CodexCatalogSource, priority: number): CodexModelInfo {
  const { facts } = source;
  const efforts = facts.efforts ?? [];
  return {
    slug: source.id,
    display_name: source.displayName,
    description: null,
    supported_reasoning_levels: efforts.map((effort) => ({
      effort,
      description: EFFORT_DESCRIPTIONS[effort] ?? `${effort} reasoning effort`,
    })),
    default_reasoning_level: defaultEffort(facts, efforts),
    shell_type: 'shell_command',
    visibility: 'list',
    supported_in_api: true,
    priority,
    support_verbosity: facts.supportedParameters?.includes('verbosity') ?? false,
    truncation_policy: { mode: 'tokens', limit: 10_000 },
    experimental_supported_tools: [],
    base_instructions: CODEX_BASE_INSTRUCTIONS,
    apply_patch_tool_type: FREEFORM_PATCH_RE.test(source.id) ? 'freeform' : null,
    supports_reasoning_summary_parameter: efforts.length > 0,
    input_modalities: facts.imageInput === false ? ['text'] : ['text', 'image'],
    ...(source.contextLength !== null ? { context_window: source.contextLength } : {}),
  };
}

/**
 * Ungrouped entries first (`auto`, virtual models), then one model of each
 * group per round: the size limit then cuts every provider evenly instead of
 * dropping the last providers whole.
 */
function fairOrder(sources: readonly CodexCatalogSource[]): CodexCatalogSource[] {
  const ordered = sources.filter((s) => !s.group);
  const queues = new Map<string, CodexCatalogSource[]>();
  for (const source of sources) {
    if (!source.group) continue;
    const queue = queues.get(source.group);
    if (queue) queue.push(source);
    else queues.set(source.group, [source]);
  }
  for (let round = 0; ; round++) {
    let added = false;
    for (const queue of queues.values()) {
      if (round < queue.length) {
        ordered.push(queue[round]);
        added = true;
      }
    }
    if (!added) return ordered;
  }
}

/**
 * The catalog body (the first entry is Codex's default model), cut where the
 * next entry would cross the size limit.
 */
export function codexModelCatalog(
  sources: readonly CodexCatalogSource[],
  maxBytes = CODEX_CATALOG_MAX_BYTES,
): { models: CodexModelInfo[] } {
  const models: CodexModelInfo[] = [];
  const seen = new Set<string>();
  let bytes = '{"models":[]}'.length;
  for (const source of fairOrder(sources)) {
    if (!source.id || seen.has(source.id)) continue;
    const info = toCodexModelInfo(source, models.length);
    const size = Buffer.byteLength(JSON.stringify(info)) + 1;
    if (bytes + size > maxBytes) break;
    seen.add(source.id);
    models.push(info);
    bytes += size;
  }
  return { models };
}
