import * as fs from 'fs';
import * as path from 'path';
import { Env, configFilePath } from './config';

/**
 * CLI-managed agent-key store:
 * `<config>/thinker/keys/<origin>/<tenantId>/<agent>.key` (or `<origin>/<agent>.key`
 * when no tenantId is known), files 0600 under 0700 directories. This is a cache,
 * not the only copy — the server keeps agent keys recoverable (encrypted at rest),
 * and `resolveAgentKey` validates the cached prefix against the server so rotated,
 * revoked, or cross-organization keys are never served.
 */
export function agentKeyPath(
  env: Env,
  origin: string,
  agentName: string,
  tenantId?: string,
): string {
  const base = path.dirname(configFilePath(env));
  const parts = [base, 'keys', encodeURIComponent(origin)];
  if (tenantId) parts.push(encodeURIComponent(tenantId));
  parts.push(`${encodeURIComponent(agentName)}.key`);
  return path.join(...parts);
}

export function saveAgentKey(
  env: Env,
  origin: string,
  agentName: string,
  key: string,
  tenantId?: string,
): string {
  const filePath = agentKeyPath(env, origin, agentName, tenantId);
  const leafDir = path.dirname(filePath);
  const base = path.dirname(configFilePath(env));
  const keysDir = path.join(base, 'keys');
  const originDir = path.join(keysDir, encodeURIComponent(origin));
  fs.mkdirSync(leafDir, { recursive: true, mode: 0o700 });
  // mkdirSync only applies mode on create, so an existing directory created
  // with broader permissions would keep them. Enforce the 0700 boundary.
  fs.chmodSync(keysDir, 0o700);
  fs.chmodSync(originDir, 0o700);
  if (leafDir !== originDir) fs.chmodSync(leafDir, 0o700);
  fs.writeFileSync(filePath, key, { mode: 0o600 });
  // writeFileSync only applies mode on create — enforce on rewrite too.
  fs.chmodSync(filePath, 0o600);
  return filePath;
}

/**
 * Best-effort saveAgentKey: the keystore is only a cache, so an unwritable
 * config directory (a read-only container, HOME missing) must not fail the
 * command that already changed the server. Returns null when nothing was saved.
 */
export function cacheAgentKey(
  env: Env,
  origin: string,
  agentName: string,
  key: string,
  tenantId?: string,
): string | null {
  try {
    return saveAgentKey(env, origin, agentName, key, tenantId);
  } catch {
    return null;
  }
}

export function deleteAgentKey(
  env: Env,
  origin: string,
  agentName: string,
  tenantId?: string,
): void {
  try {
    fs.unlinkSync(agentKeyPath(env, origin, agentName, tenantId));
  } catch {
    // best-effort: nothing cached is a fine end state
  }
}

export function clearOriginKeys(env: Env, origin: string): void {
  try {
    const base = path.dirname(configFilePath(env));
    fs.rmSync(path.join(base, 'keys', encodeURIComponent(origin)), {
      recursive: true,
      force: true,
    });
  } catch {
    // best-effort: logout must succeed even if keys dir is absent or read-only
  }
}

export function readAgentKey(
  env: Env,
  origin: string,
  agentName: string,
  tenantId?: string,
): string | null {
  try {
    const raw = fs.readFileSync(agentKeyPath(env, origin, agentName, tenantId), 'utf8');
    return raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}
