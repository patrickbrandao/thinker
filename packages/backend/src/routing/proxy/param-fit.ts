import {
  DEFAULT_EFFORT_FIT,
  fitEffortLevel,
  type EffortFit,
  type ProviderParamSpec,
} from 'thinker-shared';

/**
 * Per-route param fit: the last step on the wire body of every attempt, after
 * the protocol adapter and the per-family param policy. Guided by the route's
 * param catalog (MPS), whose paths are wire paths:
 * - an effort the route lacks moves to a supported level (`effort_fit`);
 * - a route whose catalog has no effort gets no effort field, and one with no
 *   reasoning param at all gets no `thinking` either, even if the client sent
 *   them;
 * - a `thinking.type` the route lacks becomes one it takes (enabled ↔
 *   adaptive), or is removed;
 * - `max_tokens` above the route's maximum is capped, and an Anthropic
 *   `thinking.budget_tokens` shrinks with it so it stays below `max_tokens`;
 * - sampling params the catalog does not list are removed.
 * A route without a catalog entry (local, custom, a model the catalog does
 * not know yet) is left as it is: only the existing per-provider rules apply.
 *
 * Returns one human-readable line per change, for the attempt log and the
 * `x-thinker-params-adjusted` header.
 */
export function fitParamsToRoute(
  body: Record<string, unknown>,
  specs: readonly ProviderParamSpec[],
  effortFit: EffortFit = DEFAULT_EFFORT_FIT,
): string[] {
  if (specs.length === 0) return [];
  const changes: string[] = [];
  fitEffort(body, specs, effortFit, changes);
  fitThinking(body, specs, changes);
  const maxTokensBefore = body.max_tokens;
  fitMaxTokens(body, specs, changes);
  fitThinkingBudget(body, specs, maxTokensBefore, changes);
  dropUnlistedSampling(body, specs, changes);
  return changes;
}

/** Where an effort can sit on the wire, per protocol. */
const EFFORT_PATHS = ['reasoning_effort', 'reasoning.effort', 'output_config.effort'] as const;

const MAX_TOKEN_PATHS = ['max_tokens', 'max_completion_tokens', 'max_output_tokens'] as const;

const SAMPLING_FIELDS = [
  'temperature',
  'top_p',
  'top_k',
  'min_p',
  'frequency_penalty',
  'presence_penalty',
  'repetition_penalty',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function getPath(body: Record<string, unknown>, path: string): unknown {
  let current: unknown = body;
  for (const segment of path.split('.')) {
    if (!isRecord(current)) return undefined;
    current = current[segment];
  }
  return current;
}

function setPath(body: Record<string, unknown>, path: string, value: unknown): void {
  const segments = path.split('.');
  if (segments.length === 1) {
    body[segments[0]] = value;
    return;
  }
  let probe: unknown = body;
  for (let i = 0; i < segments.length - 1; i++) {
    if (!isRecord(probe)) return;
    probe = probe[segments[i]];
  }
  if (!isRecord(probe)) return;
  let current = body;
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    const cloned = { ...(current[segment] as Record<string, unknown>) };
    current[segment] = cloned;
    current = cloned;
  }
  current[segments[segments.length - 1]] = value;
}

/** Delete a path without mutating nested objects, removing parent objects left empty. */
function deletePath(body: Record<string, unknown>, path: string): void {
  const segments = path.split('.');
  if (segments.length === 1) {
    delete body[segments[0]];
    return;
  }
  const parentPath = segments.slice(0, -1).join('.');
  const parent = getPath(body, parentPath);
  const leaf = segments[segments.length - 1];
  if (!isRecord(parent) || !(leaf in parent)) return;
  const nextParent: Record<string, unknown> = { ...parent };
  delete nextParent[leaf];
  if (Object.keys(nextParent).length === 0) {
    deletePath(body, parentPath);
  } else {
    setPath(body, parentPath, nextParent);
  }
}

/** A spec path without the `extra_body.` wrapper some providers use. */
function bareRoot(path: string): string {
  const segments = path.split('.');
  return (segments[0] === 'extra_body' ? segments[1] : segments[0]) ?? '';
}

function isEffortSpec(spec: ProviderParamSpec): boolean {
  return spec.type === 'enum' && /(^|\.)(reasoning_)?effort$/.test(spec.path);
}

function stringValues(spec: ProviderParamSpec | undefined): string[] {
  return (spec?.values ?? []).filter((v): v is string => typeof v === 'string');
}

const hasReasoning = (specs: readonly ProviderParamSpec[]) =>
  specs.some((s) => s.group === 'reasoning');

function fitEffort(
  body: Record<string, unknown>,
  specs: readonly ProviderParamSpec[],
  effortFit: EffortFit,
  changes: string[],
): void {
  const effortSpec = specs.find(isEffortSpec);
  const levels = stringValues(effortSpec);
  for (const path of EFFORT_PATHS) {
    const value = getPath(body, path);
    if (typeof value !== 'string') continue;
    if (!effortSpec || levels.length === 0) {
      deletePath(body, path);
      changes.push(`${path} ${value} removed (route takes no effort)`);
      continue;
    }
    const fitted = fitEffortLevel(value, levels, effortFit);
    if (fitted === null) {
      deletePath(body, path);
      changes.push(`${path} ${value} removed (not a level the route takes)`);
    } else if (fitted !== value) {
      setPath(body, path, fitted);
      changes.push(`${path} ${value}→${fitted}`);
    }
  }
}

function fitThinking(
  body: Record<string, unknown>,
  specs: readonly ProviderParamSpec[],
  changes: string[],
): void {
  const thinking = body.thinking;
  if (thinking === undefined) return;
  if (!hasReasoning(specs)) {
    delete body.thinking;
    changes.push('thinking removed (route does not reason)');
    return;
  }
  const typeSpec = specs.find((s) => s.path === 'thinking.type');
  if (!typeSpec || !isRecord(thinking) || typeof thinking.type !== 'string') return;
  const types = stringValues(typeSpec);
  if (types.length === 0 || types.includes(thinking.type)) return;
  const swap: Record<string, string> = { enabled: 'adaptive', adaptive: 'enabled' };
  const next = swap[thinking.type];
  if (next && types.includes(next)) {
    const cloned: Record<string, unknown> = { ...thinking, type: next };
    if (next === 'adaptive') {
      delete cloned.budget_tokens;
    } else {
      const budgetSpec = specs.find((s) => s.path === 'thinking.budget_tokens');
      if (!budgetSpec) {
        delete cloned.budget_tokens;
      } else {
        const min = budgetSpec.range?.min ?? 1024;
        const maxRange = budgetSpec.range?.max;
        if (
          typeof cloned.budget_tokens !== 'number' ||
          !Number.isFinite(cloned.budget_tokens) ||
          cloned.budget_tokens < min
        ) {
          let budget =
            typeof budgetSpec.default === 'number' &&
            Number.isFinite(budgetSpec.default) &&
            budgetSpec.default >= min
              ? budgetSpec.default
              : min;
          if (typeof maxRange === 'number' && budget > maxRange) {
            budget = maxRange;
          }
          // When the catalog default meets or exceeds max_tokens, pick a
          // balanced budget so output tokens are not starved to 1 token.
          if (
            typeof body.max_tokens === 'number' &&
            Number.isFinite(body.max_tokens) &&
            body.max_tokens > min &&
            budget >= body.max_tokens
          ) {
            budget = Math.max(min, Math.min(budget, Math.floor(body.max_tokens / 2)));
          }
          cloned.budget_tokens = budget;
        } else if (typeof maxRange === 'number' && cloned.budget_tokens > maxRange) {
          cloned.budget_tokens = maxRange;
        }
      }
    }
    body.thinking = cloned;
    changes.push(`thinking.type ${String(swap[next])}→${next}`);
    return;
  }
  delete body.thinking;
  changes.push(`thinking.type ${thinking.type} removed (route takes ${types.join(', ')})`);
}

function fitMaxTokens(
  body: Record<string, unknown>,
  specs: readonly ProviderParamSpec[],
  changes: string[],
): void {
  for (const path of MAX_TOKEN_PATHS) {
    const value = body[path];
    if (typeof value !== 'number') continue;
    const max = specs.find((s) => s.path === path)?.range?.max;
    if (typeof max === 'number' && max > 0 && value > max) {
      body[path] = max;
      changes.push(`${path} ${value}→${max}`);
    }
  }
}

/**
 * Anthropic requires `thinking.budget_tokens` below `max_tokens`. When the
 * budget does not fit (because `max_tokens` was just capped, or the client
 * sent it that way), it shrinks in proportion to the cap and always below
 * `max_tokens`. A budget that cannot reach the route's minimum (1024 by
 * default) turns into adaptive thinking when the route takes it, else the
 * thinking block is removed.
 */
function fitThinkingBudget(
  body: Record<string, unknown>,
  specs: readonly ProviderParamSpec[],
  maxTokensBefore: unknown,
  changes: string[],
): void {
  const thinking = body.thinking;
  const max = body.max_tokens;
  if (!isRecord(thinking) || thinking.type !== 'enabled') return;
  const budget = thinking.budget_tokens;
  if (typeof budget !== 'number' || typeof max !== 'number' || budget < max) return;
  const before = typeof maxTokensBefore === 'number' && maxTokensBefore > 0 ? maxTokensBefore : max;
  const scaled = Math.floor((budget * max) / before);
  const next = Math.min(scaled, max - 1);
  const min = specs.find((s) => s.path === 'thinking.budget_tokens')?.range?.min ?? 1024;
  if (next >= min) {
    body.thinking = { ...thinking, budget_tokens: next };
    changes.push(`thinking.budget_tokens ${budget}→${next} (below max_tokens ${max})`);
    return;
  }
  const types = stringValues(specs.find((s) => s.path === 'thinking.type'));
  if (types.includes('adaptive')) {
    const cloned: Record<string, unknown> = { ...thinking, type: 'adaptive' };
    delete cloned.budget_tokens;
    body.thinking = cloned;
    changes.push(`thinking.type enabled→adaptive (max_tokens ${max} leaves no room for a budget)`);
    return;
  }
  delete body.thinking;
  changes.push(`thinking removed (max_tokens ${max} leaves no room for a budget)`);
}

function dropUnlistedSampling(
  body: Record<string, unknown>,
  specs: readonly ProviderParamSpec[],
  changes: string[],
): void {
  const listed = new Set(specs.map((s) => bareRoot(s.path)));
  for (const field of SAMPLING_FIELDS) {
    if (body[field] === undefined || listed.has(field)) continue;
    delete body[field];
    changes.push(`${field} removed (route does not take it)`);
  }
}
