/**
 * OpenCode free models answer only the OpenCode app itself: the server
 * recognizes it by the request body (system prompt and tools), not by headers,
 * so no other harness can use them through Thinker (api-opencode G7, ADR 0016).
 * The shared `public` key is therefore used only for requests that come from
 * OpenCode, and they go out with the caller's own OpenCode identity headers.
 */

type HeaderMap = Record<string, string | string[] | undefined>;

/** The identity headers the OpenCode client sends on every model request. */
const OPENCODE_IDENTITY_HEADERS = [
  'user-agent',
  'x-opencode-client',
  'x-opencode-session',
  'x-opencode-session-id',
  'x-opencode-project',
  'x-opencode-parent-session-id',
  'x-parent-session-id',
  'x-session-affinity',
  'x-session-id',
] as const;

function headerValue(headers: HeaderMap, name: string): string | undefined {
  const value = headers[name];
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' && first.trim() ? first.trim() : undefined;
}

/**
 * The caller's OpenCode identity headers when the request comes from the
 * OpenCode app (`User-Agent: opencode/<channel>/<version>/<name>`), else null.
 * Node lower-cases incoming header names.
 */
export function opencodeCallerHeaders(
  headers: HeaderMap | undefined | null,
): Record<string, string> | null {
  if (!headers) return null;
  const ua = headerValue(headers, 'user-agent');
  if (!ua || !/^opencode\//i.test(ua)) return null;
  const identity: Record<string, string> = {};
  for (const name of OPENCODE_IDENTITY_HEADERS) {
    const value = headerValue(headers, name);
    if (value) identity[name] = value;
  }
  return identity;
}

/** Replace `target`'s headers (case-insensitively) with the caller's identity. */
export function applyOpencodeCallerHeaders(
  target: Record<string, string>,
  caller: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(target)) {
    if (!(key.toLowerCase() in caller)) result[key] = value;
  }
  return { ...result, ...caller };
}
