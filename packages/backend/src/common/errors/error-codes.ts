import { THINKER_ERRORS_DOCS_BASE, thinkerErrorDocsUrl } from 'thinker-shared';

export { THINKER_ERRORS_DOCS_BASE };

const PEACOCK = '🦚';

export const THINKER_ERRORS = {
  M001: {
    title: 'Missing Authorization header',
    template:
      'Missing the Authorization header. Send your key as "Authorization: Bearer thk_<your-key>" or "x-api-key: thk_<your-key>".',
  },
  M002: {
    title: 'Empty Bearer token',
    template: 'The Bearer token is empty. Paste your Thinker key into it.',
  },
  M003: {
    title: 'Invalid key format',
    template:
      'That doesn\'t look right. Thinker keys start with "thk_". Grab yours from the dashboard.',
  },
  M004: {
    title: 'Key expired',
    template: 'This key has expired. Generate a new one here',
  },
  M005: {
    title: 'Key not recognized',
    template:
      "I don't recognize this key. It might have been rotated or deleted. Grab the current one from the dashboard.",
  },
  M006: {
    title: 'Conflicting API keys',
    template:
      'The Authorization, x-api-key and api-key headers carry different credentials. Send your key in only one of them, or the same key in each.',
  },
  M007: {
    title: 'Key disabled',
    template:
      'This key is disabled or was revoked. Use another key of this harness, or re-enable it in the dashboard',
  },
  M008: {
    title: 'Source IP not allowed',
    template:
      "This API key is only accepted from the IP prefix lists set on it in the dashboard, and this request's source address is not in them",
  },
  M100: {
    title: 'Provider API key missing',
    template: 'No {provider} API key yet. Add one here: {dashboardUrl}',
  },
  M101: {
    title: 'No model to route to',
    template:
      'This harness has no model to route to yet.{detail} Pick a default model here: {dashboardUrl}',
  },
  M102: {
    title: 'Provider subscription credentials unusable',
    template:
      '{provider} subscription credentials could not be refreshed. Reconnect OAuth here: {dashboardUrl}',
  },
  M200: {
    title: 'Usage limit exceeded',
    template:
      'You hit your {metric} limit: {used} used, {threshold}/{period} allowed. Adjust it here: {dashboardUrl}',
  },
  M201: {
    title: 'Per-tenant rate limit exceeded',
    template: 'Too many requests — wait a few seconds and retry.',
  },
  M202: {
    title: 'Per-IP rate limit exceeded',
    template: 'Too many requests from this IP — wait a few seconds and retry.',
  },
  M203: {
    title: 'Concurrency limit exceeded',
    template: 'Too many concurrent requests. Give it a moment.',
  },
  M300: {
    title: 'Missing messages array',
    template: '`messages` array is required.',
  },
  M301: {
    title: 'Virtual model has no available route',
    template:
      'Virtual model "{name}" has no available route right now: none of its models can be reached for this agent{detail} here: {dashboardUrl}',
  },
  M302: {
    title: 'Model not available',
    template:
      'Model "{model}" is not available for this agent. Use GET /v1/models to list available model IDs, or make the provider available for this agent here: {dashboardUrl}',
  },
  M303: {
    title: 'Stored response not found',
    template:
      "`{field}`: '{id}' not found. Thinker keeps responses per harness for the log retention period, and not those sent with `store: false`. Send the full conversation in `input` instead.",
  },
  M304: {
    title: 'Decision model cannot be used on chat endpoints',
    template:
      'Model "{model}" is a decision-only model and cannot be called on chat, responses, or messages endpoints. Use POST /v1/systemone or POST /v1/decisions instead.',
  },
  M305: {
    title: 'Provider or account does not support decision endpoints',
    template:
      'Provider "{provider}" ({authType}) does not support native decision endpoints.{detail}',
  },
  M306: {
    title: 'Chat model requires explicit opt-in for decision emulation',
    template:
      'Model "{model}" is a generative chat model and cannot be called on decision endpoints unless LLM emulation is explicitly enabled.',
  },
  M307: {
    title: 'File belongs to another provider',
    template:
      'File "{file}" was uploaded to {provider}, and no {provider} model with an API key is in this route. Pick one, or send the file inline.',
  },
  M310: {
    title: 'Hosted tools not available on this route',
    template:
      'This agent refuses to drop hosted tools, and no route of the requested model can run: {tools}. Remove the tools, add a route that speaks the same API as the request, or set hosted tools to "Drop and warn" in the harness settings.',
  },
  M311: {
    title: 'No route takes audio input',
    template:
      'The request carries audio, and no route of the requested model uses an API with audio input. Add a Gemini, OpenAI or OpenRouter model that takes audio.',
  },
  M500: {
    title: 'Internal server error',
    template: 'Something broke on our end. Try again in a moment.',
  },
} as const;

export type ThinkerErrorCode = keyof typeof THINKER_ERRORS;

// Matches the peacock prefix written by formatThinkerError, e.g. `[🦚 Thinker M102]`.
// The 🦚 is REQUIRED: only Thinker emits it, so a provider error body that merely
// echoes the text "Thinker M100" can never be mis-extracted into a Thinker code
// (which would then misclassify a provider round-trip as a Thinker config error).
const THINKER_ERROR_CODE_RE = /\[\s*🦚\s*Thinker\s+(M\d{3})\s*\]/;

export function formatThinkerError(
  code: ThinkerErrorCode,
  vars: Record<string, string | number> = {},
): string {
  const entry = THINKER_ERRORS[code];
  const interpolated = entry.template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key];
    // `{detail}` is an optional sentence; leaving it out renders nothing.
    if (value === undefined) return key === 'detail' ? '' : match;
    return String(value);
  });
  return `[${PEACOCK} Thinker ${code}] ${interpolated} See ${thinkerErrorDocsUrl(code)}`;
}

/**
 * Pull a registered Thinker error code out of a rendered message or JSON body
 * that embeds one (provider-attempt rows store the peacock text in
 * error_message but need error_code for filters/analytics).
 */
export function extractThinkerErrorCode(text: string | null | undefined): ThinkerErrorCode | null {
  if (!text) return null;
  const match = text.match(THINKER_ERROR_CODE_RE);
  if (!match) return null;
  const code = match[1] as ThinkerErrorCode;
  return code in THINKER_ERRORS ? code : null;
}
