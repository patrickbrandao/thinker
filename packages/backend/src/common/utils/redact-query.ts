const REDACTED = '[REDACTED]';

/**
 * Query parameter names that may carry credentials (e.g. Gemini `?key=`, OAuth
 * tokens/codes, signed URL tokens). Values are replaced with `[REDACTED]` in
 * logs and recorded request lines.
 */
export const SENSITIVE_QUERY_PARAMS: ReadonlySet<string> = new Set<string>([
  'key',
  'api_key',
  'apikey',
  'api-key',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'secret',
  'client_secret',
  'password',
  'sig',
  'code',
]);

/**
 * Redacts values of credential-bearing query parameters in a URL or path.
 * Preserves the path, non-sensitive parameters, and parameter ordering.
 */
export function redactQuery(path: string): string {
  const q = path.indexOf('?');
  if (q < 0) return path;
  const params = path
    .slice(q + 1)
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      const name = eq < 0 ? pair : pair.slice(0, eq);
      let decoded = name;
      try {
        decoded = decodeURIComponent(name);
      } catch {
        // keep the raw name
      }
      return eq >= 0 && SENSITIVE_QUERY_PARAMS.has(decoded.toLowerCase())
        ? `${name}=${REDACTED}`
        : pair;
    });
  return `${path.slice(0, q)}?${params.join('&')}`;
}
