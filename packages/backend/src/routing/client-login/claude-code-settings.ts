type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Claude Code settings a harness delivers: the gateway's own model and the real
 * window behind it (Claude Code assumes 1M for an id it does not know), under
 * whatever the harness sets. `null` removes a key.
 */
export function claudeCodeSettings(contextWindow: number | null, custom: unknown): Json {
  return merge(
    {
      model: 'auto',
      ...(contextWindow ? { env: { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(contextWindow) } } : {}),
    },
    isRecord(custom) ? custom : {},
  );
}

function merge(base: Json, over: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const current = out[key];
    if (value === null) delete out[key];
    else out[key] = isRecord(current) && isRecord(value) ? merge(current, value) : value;
  }
  return out;
}
