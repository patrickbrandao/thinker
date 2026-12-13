import type { IncomingHttpHeaders } from 'http';
import { API_KEY_PREFIX } from '../../common/constants/api-key.constants';

/** Path prefix of the native passthrough. `/v1` and `/api` routes never start with it. */
export const PASSTHROUGH_PREFIX = '/passthrough/';

export class PassthroughRefusal extends Error {
  constructor(
    message: string,
    readonly status = 403,
  ) {
    super(message);
  }
}

export interface PassthroughPath {
  provider: string;
  /** Path as the caller encoded it, starting with `/`. */
  path: string;
  /** The path with every percent-encoding layer undone: what the rules below read. */
  decoded: string;
  /** Query without the parameters that carry a key; '' or starts with `?`. */
  query: string;
}

/** Query parameters providers take a key from: the connection's key is the only one sent. */
const KEY_PARAMS = new Set(['key', 'api_key', 'api-key', 'apikey', 'access_token']);

/**
 * Undoes nested percent-encoding. A server behind the provider's edge may
 * decode once more than Thinker does, so `%252e%252e` has to be read as `..`.
 */
function fullyDecoded(path: string): string {
  let current = path;
  for (let i = 0; i < 4; i++) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      throw new PassthroughRefusal('The path has an invalid percent-encoding.', 400);
    }
    if (next === current) return current;
    current = next;
  }
  throw new PassthroughRefusal('The path is encoded too many times.', 400);
}

/** Splits `/passthrough/{provider}/<path>?<query>` and refuses paths that could be re-read elsewhere. */
export function parsePassthroughUrl(originalUrl: string): PassthroughPath {
  const queryAt = originalUrl.indexOf('?');
  const full = queryAt < 0 ? originalUrl : originalUrl.slice(0, queryAt);
  const rest = full.slice(PASSTHROUGH_PREFIX.length);
  const slash = rest.indexOf('/');
  const provider = fullyDecoded(slash < 0 ? rest : rest.slice(0, slash)).toLowerCase();
  const path = slash < 0 ? '' : rest.slice(slash);
  if (!provider || path.length < 2) {
    throw new PassthroughRefusal('Use /passthrough/{provider}/<path of the provider API>.', 404);
  }
  const decoded = fullyDecoded(path);
  const segments = decoded.split('/');
  if (
    /[\u0000- \u007f\\#?;]/.test(decoded) ||
    decoded.includes('//') ||
    segments.includes('.') ||
    segments.includes('..')
  ) {
    throw new PassthroughRefusal('The path has characters or segments that are not allowed.', 400);
  }

  const params = new URLSearchParams(queryAt < 0 ? '' : originalUrl.slice(queryAt + 1));
  for (const [name, value] of [...params]) {
    if (KEY_PARAMS.has(name.toLowerCase()) || value.includes(API_KEY_PREFIX)) params.delete(name);
  }
  const query = params.toString();
  return { provider, path, decoded, query: query ? `?${query}` : '' };
}

/**
 * The provider URL: the connection's own base with the path appended. The
 * origin is compared after parsing, so nothing in the path can move the call
 * to another host.
 */
export function passthroughTargetUrl(base: string, request: PassthroughPath): string {
  const root = new URL(base);
  const prefix = root.pathname.replace(/\/+$/, '');
  const url = new URL(`${root.origin}${prefix}${request.path}${request.query}`);
  if (
    url.origin !== root.origin ||
    url.username ||
    url.password ||
    !url.pathname.startsWith(`${prefix}/`)
  ) {
    throw new PassthroughRefusal('The path leaves the provider of this connection.');
  }
  return url.href;
}

/* ── Administration paths ───────────────────────────────────────────────── */

/**
 * Path segments that manage the account behind the key, or hand out
 * credentials that would work outside Thinker. Matched on whole segments,
 * ignoring case, `-` and `_`.
 */
const ADMIN_SEGMENTS = new Set(
  [
    // Organization, people and access.
    'organization',
    'organizations',
    'org',
    'orgs',
    'workspace',
    'workspaces',
    'admin',
    'manage',
    'management',
    'user',
    'users',
    'me',
    'member',
    'members',
    'invite',
    'invites',
    'role',
    'roles',
    'group',
    'groups',
    'permission',
    'permissions',
    'iam',
    'sso',
    'scim',
    'profile',
    'whoami',
    'whoami-v2',
    'audit-logs',
    'certificates',
    'guardrails',
    // Keys, tokens and other credentials.
    'api-key',
    'api-keys',
    'check-api-key',
    'key',
    'keys',
    'byok',
    'secret',
    'secrets',
    'client-secrets',
    'credentials',
    'service-account',
    'service-accounts',
    'auth',
    'oauth',
    'oauth2',
    'auth-token',
    'auth-tokens',
    'access-tokens',
    'single-use-token',
    'get-signed-url',
    'realtime-sessions',
    'transcription-sessions',
    // Money.
    'billing',
    'balance',
    'balances',
    'credits',
    'costs',
    'invoice',
    'invoices',
    'payment',
    'payments',
    'subscription',
    'subscriptions',
    'purchases',
    'usage',
    'activity',
  ].map(segmentKey),
);

/** `POST /v1/realtime/sessions` mints a short-lived key for a browser. */
const EPHEMERAL_KEY_RE = /\/realtime\/sessions(?:\/|$)/i;

/** Google-style custom methods (`models/x:transferOwnership`) that change who owns a resource. */
const ADMIN_VERB_RE = /:(?:transferOwnership|setIamPolicy|getIamPolicy|testIamPermissions)$/i;

/**
 * What a DELETE may remove: the things API calls create as they go. Models,
 * fine-tunes, voices and everything else stay.
 */
const DELETABLE = new Set(
  [
    'files',
    'uploads',
    'batches',
    'responses',
    'conversations',
    'completions',
    'threads',
    'vector-stores',
    'containers',
    'cached-contents',
    'interactions',
    'videos',
  ].map(segmentKey),
);

/** Runtime control of a local server: loading, replacing or removing models. */
const LOCAL_ADMIN_SEGMENTS = new Set(
  [
    'pull',
    'push',
    'create',
    'copy',
    'delete',
    'blobs',
    'load',
    'unload',
    'download',
    'sleep',
    'wake-up',
    'pause',
    'resume',
    'shutdown',
    'slots',
    'props',
    'lora-adapters',
    'load-lora-adapter',
    'unload-lora-adapter',
    'reset-prefix-cache',
    'reset-mm-cache',
    'reset-encoder-cache',
    'flush-cache',
    'clear-hicache-storage-backend',
    'abort-request',
    'server-info',
    'get-server-info',
    'set-internal-state',
    'collective-rpc',
    'start-profile',
    'stop-profile',
    'update-weights',
    'update-weights-from-disk',
    'update-weights-from-tensor',
    'update-weights-from-distributed',
    'init-weights-update-group',
    'destroy-weights-update-group',
    'release-memory-occupation',
    'resume-memory-occupation',
    'configure-logging',
    'freeze-gc',
  ].map(segmentKey),
);

function segmentKey(segment: string): string {
  return segment.toLowerCase().replace(/[-_]/g, '');
}

export interface PassthroughRules {
  /** Built-in provider id, or null for a custom provider. */
  provider: string | null;
  isLocal: boolean;
  /** Vertex connections that name a project: the only one their key may be used on. */
  vertex?: { project: string; location: string } | null;
}

/** Vertex shares its host with the rest of Google Cloud's AI Platform API. */
function vertexRefusal(path: string, vertex: PassthroughRules['vertex']): string | null {
  const match =
    /^\/v1(?:beta1)?(?:\/projects\/([^/]+)\/locations\/([^/]+))?\/(publishers|cachedContents)(?:\/|$)/.exec(
      path,
    );
  if (!match) return 'Only publisher models and cached contents of Vertex AI can be called.';
  const [, project, location] = match;
  if (project === undefined) return null;
  if (!vertex || project !== vertex.project || location !== vertex.location) {
    return 'This connection only reaches its own project and location.';
  }
  return null;
}

/** Why a call may not go through, or null. Reads the decoded path only. */
export function passthroughRefusal(
  method: string,
  decodedPath: string,
  rules: PassthroughRules,
): string | null {
  if (rules.provider === 'vertex') {
    const refusal = vertexRefusal(decodedPath, rules.vertex);
    if (refusal) return refusal;
  }
  const segments = decodedPath.split('/').filter(Boolean).map(segmentKey);
  const blocked = (set: ReadonlySet<string>) => segments.some((s) => set.has(s));
  if (
    blocked(ADMIN_SEGMENTS) ||
    // `projects` is the Vertex URL scheme and account administration everywhere else.
    (rules.provider !== 'vertex' && segments.includes('projects')) ||
    EPHEMERAL_KEY_RE.test(decodedPath) ||
    ADMIN_VERB_RE.test(decodedPath)
  ) {
    return 'Account administration paths are not available through the passthrough.';
  }
  if (rules.isLocal && blocked(LOCAL_ADMIN_SEGMENTS)) {
    return 'Server administration paths are not available through the passthrough.';
  }
  // Fireworks keeps deployments, datasets and fine-tunes under the account.
  if (rules.provider === 'fireworks' && segments[1] === 'accounts' && method !== 'GET') {
    return 'Account administration paths are not available through the passthrough.';
  }
  if (method === 'DELETE' && !blocked(DELETABLE)) {
    return 'Only files, batches, responses and similar request data can be deleted through the passthrough.';
  }
  return null;
}

/* ── Headers ────────────────────────────────────────────────────────────── */

/** Hop-by-hop headers (RFC 9110 7.6.1), plus the ones `fetch` sets itself. */
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
];

const DROPPED_REQUEST_HEADERS = new Set([
  ...HOP_BY_HOP,
  'host',
  'expect',
  'accept-encoding',
  // Credentials, and what picks another account of the same credential.
  'authorization',
  'cookie',
  'x-api-key',
  'api-key',
  'x-goog-api-key',
  'xi-api-key',
  'x-goog-user-project',
  'openai-organization',
  'openai-project',
  'anthropic-workspace-id',
  // Where the caller is, and browser context that means nothing upstream.
  'origin',
  'referer',
  'forwarded',
  'via',
  'x-real-ip',
  'true-client-ip',
]);
const DROPPED_REQUEST_PREFIXES = ['x-forwarded-', 'x-thinker-', 'x-amz-', 'cf-', 'sec-'];

/** Names the caller's value wins for; every other header of the connection replaces it. */
const CALLER_WINS = new Set(['content-type', 'accept', 'anthropic-version', 'anthropic-beta']);

/**
 * The caller's headers without credentials and connection details, then the
 * connection's own. A header holding a Thinker key is dropped whatever its name.
 */
export function passthroughRequestHeaders(
  caller: IncomingHttpHeaders,
  connection: Record<string, string>,
  hasBody: boolean,
): Record<string, string> {
  const named = new Set(
    String(caller.connection ?? '')
      .split(',')
      .map((name) => name.trim().toLowerCase()),
  );
  const out: Record<string, string> = {};
  for (const [name, raw] of Object.entries(caller)) {
    const value = Array.isArray(raw) ? raw.join(', ') : raw;
    if (
      value === undefined ||
      named.has(name) ||
      DROPPED_REQUEST_HEADERS.has(name) ||
      DROPPED_REQUEST_PREFIXES.some((prefix) => name.startsWith(prefix)) ||
      value.includes(API_KEY_PREFIX)
    ) {
      continue;
    }
    out[name] = value;
  }
  for (const [name, value] of Object.entries(connection)) {
    const lower = name.toLowerCase();
    if (lower === 'content-type' && !hasBody) continue;
    if (CALLER_WINS.has(lower) && out[lower] !== undefined) continue;
    out[lower] = value;
  }
  return out;
}

const DROPPED_RESPONSE_HEADERS = new Set([
  ...HOP_BY_HOP,
  // `fetch` already decoded the body.
  'content-encoding',
  'set-cookie',
  'location',
  'alt-svc',
  'server',
  'strict-transport-security',
  'content-security-policy',
  'openai-organization',
  'openai-project',
]);

export function passthroughResponseHeaders(upstream: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  upstream.forEach((value, name) => {
    const lower = name.toLowerCase();
    if (DROPPED_RESPONSE_HEADERS.has(lower)) return;
    if (lower.startsWith('access-control-') || lower.startsWith('cf-')) return;
    out[lower] = value;
  });
  return out;
}
