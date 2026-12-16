import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { CliError } from './errors';
import { signRootToken } from './root-token';

/**
 * Origin used when no `--url`, `THINKER_URL` or stored login selects one: a
 * Thinker instance on this machine, at its default port. Never a hosted
 * service, so a key from `THINKER_API_KEY` cannot leave the machine by
 * default (#17).
 */
export const DEFAULT_URL = 'http://localhost:2099';

export interface HostConfig {
  apiKey: string;
  tenantId?: string;
}

export interface CliConfig {
  activeHost?: string;
  hosts?: Record<string, HostConfig>;
}

export interface Env {
  [key: string]: string | undefined;
}

export function configFilePath(env: Env): string {
  const base = env['XDG_CONFIG_HOME'] || path.join(os.homedir(), '.config');
  return path.join(base, 'thinker', 'config.json');
}

/** Reduce any URL to a normalized origin — the only key credentials bind to. */
export function normalizeOrigin(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new CliError(
      'invalid_url',
      `Not a valid URL: ${url}`,
      'Pass a full origin like http://localhost:2099',
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CliError('invalid_url', `Unsupported protocol: ${parsed.protocol}`);
  }
  return parsed.origin.toLowerCase();
}

export function loadConfig(filePath: string): CliConfig {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new CliError(
      'config_corrupt',
      `Could not parse ${filePath}`,
      'Fix or delete the file, then run thinker login again',
    );
  }
  // An array parses as an object but cannot hold hosts/apiKey, so returning it
  // (or {}) would silently drop the stored credential.
  if (Array.isArray(parsed)) {
    throw new CliError(
      'config_corrupt',
      `Invalid config shape (expected an object) in ${filePath}`,
      'Fix or delete the file, then run thinker login again',
    );
  }
  return typeof parsed === 'object' && parsed !== null ? (parsed as CliConfig) : {};
}

export function saveConfig(filePath: string, config: CliConfig): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
  // writeFileSync only applies mode on create — enforce on rewrite too.
  fs.chmodSync(filePath, 0o600);
}

export interface ResolvedTarget {
  origin: string;
  apiKey: string | null;
  /** Where the credential came from; null when unauthenticated. */
  source: 'env' | 'config' | 'root' | null;
  /** Tenant stored at login for this host, when authenticated via config. */
  tenantId?: string;
}

/**
 * Resolution order — url: --url flag, then THINKER_URL, then the active
 * config host, then DEFAULT_URL (this machine). Credential: THINKER_API_KEY, then the stored
 * credential whose origin EXACTLY matches the target, then a root token when
 * THINKER_ENCRYPTION_KEY is set (the server's own env; THINKER_ROOT_USER picks the account). A credential stored
 * for another host is never sent.
 */
export function resolveTarget(
  flagUrl: string | undefined,
  env: Env,
  config: CliConfig,
): ResolvedTarget {
  const origin = normalizeOrigin(
    flagUrl ?? env['THINKER_URL'] ?? config.activeHost ?? serverLocalUrl(env) ?? DEFAULT_URL,
  );
  const envKey = env['THINKER_API_KEY'];
  if (envKey) {
    return { origin, apiKey: envKey, source: 'env' };
  }
  const host = config.hosts?.[origin];
  if (host?.apiKey) {
    return {
      origin,
      apiKey: host.apiKey,
      source: 'config',
      ...(host.tenantId ? { tenantId: host.tenantId } : {}),
    };
  }
  // Running with the server's own environment (inside the container, or a
  // `docker run` with the same env file): THINKER_ENCRYPTION_KEY proves root,
  // so mint a short-lived root token instead of asking for a login.
  // The token is never minted for another host: it carries no audience, so a
  // remote server (or anyone on a plain-HTTP path) could replay it against
  // this instance for its whole 5-minute window. THINKER_ROOT_REMOTE=1 opts in.
  const rootSecret = env['THINKER_ENCRYPTION_KEY'];
  if (rootSecret && (isLoopbackOrigin(origin) || env['THINKER_ROOT_REMOTE'] === '1')) {
    return {
      origin,
      apiKey: signRootToken(rootSecret, env['THINKER_ROOT_USER'] ?? ''),
      source: 'root',
    };
  }
  return { origin, apiKey: null, source: null };
}

/**
 * Inside the server's own environment (THINKER_ENCRYPTION_KEY is set), the
 * gateway listens on PORT, which the image and compose let operators change.
 */
function serverLocalUrl(env: Env): string | undefined {
  const port = env['PORT'];
  if (!env['THINKER_ENCRYPTION_KEY'] || !port || !/^\d{1,5}$/.test(port)) return undefined;
  return `http://localhost:${port}`;
}

/** True for this machine: localhost, *.localhost, 127.0.0.0/8 and ::1. */
export function isLoopbackOrigin(origin: string): boolean {
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    /^127(?:\.\d{1,3}){3}$/.test(host) ||
    host === '[::1]' ||
    host === '::1'
  );
}
