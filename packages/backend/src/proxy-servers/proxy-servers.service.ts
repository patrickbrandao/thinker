import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { encrypt, getEncryptionSecret } from '../common/utils/crypto.util';
import { MAX_LOG_RETENTION_DAYS, parseLogRetentionDays } from '../config/recording-retention';
import {
  assertConnectableHost,
  resolveConnectableAddresses,
} from '../common/utils/ssrf-safe-fetch';
import type { TenantContext } from '../common/decorators/tenant-context.decorator';
import { canUsePrivateDestinations } from '../common/utils/private-url-policy';
import {
  buildProxyAgent,
  classifyProxyError,
  fetchViaProxy,
  getGlobalProxyConfig,
  type EgressHop,
} from '../common/outbound/outbound-proxy';
import { PROVIDER_ENDPOINTS, resolveEndpointKey } from '../routing/proxy/provider-endpoints';
import {
  groupLines,
  linesFromChain,
  rewriteLines,
  validateLines,
  type ProfileLine,
} from './profile-lines';
import {
  PROXY_TARGET_TYPES,
  ProxyEgressService,
  isDebugActive,
  toOutboundProxy,
  type ProxyServerRow,
  authKindOf,
  defaultTargetOf,
  type ProxyTargetType,
} from './proxy-egress.service';

const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 120_000;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEBUG_DURATIONS: Record<string, number | null> = {
  '1h': 3_600_000,
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
  forever: null,
};
const TRIGGER_TYPES_WITH_PROXY = new Set(['webhook', 'telegram', 'email']);

export interface ProxyServerInput {
  name?: unknown;
  scheme?: unknown;
  host?: unknown;
  port?: unknown;
  /** 'none' clears username and password. */
  auth?: unknown;
  username?: unknown;
  /** Empty or absent on edit keeps the stored password. */
  password?: unknown;
  enabled?: unknown;
  connect_timeout_ms?: unknown;
  /** 'off' | '1h' | '24h' | '7d' | 'forever' */
  debug?: unknown;
  log_retention_days?: unknown;
}

/** An outbound profile, or an object assigned straight to it, that uses a proxy server. */
export interface BindingRef {
  target_type: 'profile' | ProxyTargetType;
  target_id: string;
  label: string;
  /** After "Remove from all": true when no proxy would be left. */
  loses_proxy: boolean;
}

export interface ProxyProfileInput {
  name?: unknown;
  /** Legacy shorthand: [proxyId | "direct", ...], one line per item. */
  chain?: unknown;
  /** [{ mode, proxies, on_failure?, no_session? }, ...] */
  lines?: unknown;
}

type LineRow = Parameters<typeof groupLines>[0][number];

const PROXY_MODES = new Set(['global', 'direct', 'profile', 'proxy']);
const MODE_ERROR = 'mode must be inherit, global, direct, profile or proxy';

export interface Stats7d {
  connections: number;
  successes: number;
  failures: number;
  avg_tunnel_ms: number | null;
  bytes_sent: number;
  bytes_received: number;
}

function unwrap<T>(result: unknown): T[] {
  return (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as T[];
}

function bad(message: string): never {
  throw new BadRequestException([message]);
}

const HOSTNAME_RE =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;

/**
 * Proxy host: a hostname or IP literal. Cloud metadata endpoints are always
 * refused; private, LAN, and loopback hosts are refused when `allowPrivate`
 * is false (THINKER_PROVIDER_PRIVATE_URLS, ADR 0006 item 7).
 */
export async function validateProxyHost(value: unknown, allowPrivate = true): Promise<string> {
  if (typeof value !== 'string') bad('host is required');
  const host = value.trim().replace(/^\[|\]$/g, '');
  if (!host) bad('host is required');
  if (isIP(host) === 0 && !HOSTNAME_RE.test(host)) {
    bad('host must be a hostname or an IP address, without scheme, port or path');
  }
  try {
    assertConnectableHost(host, { allowPrivate });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (!allowPrivate && !/metadata/i.test(msg)) {
      bad(
        'Private, LAN, and loopback proxy hosts are not allowed by THINKER_PROVIDER_PRIVATE_URLS',
      );
    }
    bad('Cloud metadata addresses cannot be used as a proxy');
  }
  if (isIP(host) === 0) {
    try {
      await resolveConnectableAddresses(host, { allowPrivate });
    } catch (err) {
      if ((err as { code?: string }).code === 'ESSRFBLOCKED') {
        const msg = err instanceof Error ? err.message : '';
        if (!allowPrivate && !/metadata/i.test(msg)) {
          bad(
            'This host resolves to a private or internal address, which is not allowed by THINKER_PROVIDER_PRIVATE_URLS',
          );
        }
        bad('This host resolves to a cloud metadata address');
      }
      // Unresolvable now: allowed (the proxy may live on a network that only
      // the gateway's runtime can see); checked again at connect time.
    }
  }
  return host.toLowerCase();
}

@Injectable()
export class ProxyServersService {
  constructor(
    private readonly ds: DataSource,
    private readonly egress: ProxyEgressService,
  ) {}

  // ---------------------------------------------------------------------------
  // Servers
  // ---------------------------------------------------------------------------

  private async rows(tenantId: string, id?: string): Promise<ProxyServerRow[]> {
    return unwrap<ProxyServerRow>(
      await this.ds.query(
        `SELECT * FROM proxy_servers WHERE tenant_id = $1 ${id ? 'AND id = $2' : ''}
          ORDER BY LOWER(name)`,
        id ? [tenantId, id] : [tenantId],
      ),
    );
  }

  private async row(tenantId: string | null, id: string): Promise<ProxyServerRow> {
    const found = tenantId ? (await this.rows(tenantId, id))[0] : undefined;
    if (!found) throw new NotFoundException('Proxy server not found');
    return found;
  }

  private view(row: ProxyServerRow, extra: { binding_count?: number; stats_7d?: Stats7d } = {}) {
    const debug = isDebugActive(row);
    const stats = extra.stats_7d;
    let status: 'disabled' | 'idle' | 'ok' | 'degraded' | 'failing' = 'idle';
    if (!row.enabled) status = 'disabled';
    else if (stats && stats.connections > 0) {
      if (stats.failures === 0) status = 'ok';
      else if (stats.successes === 0) status = 'failing';
      else status = 'degraded';
    }
    return {
      id: row.id,
      name: row.name,
      scheme: row.scheme,
      host: row.host,
      port: Number(row.port),
      username: row.username,
      has_password: !!row.password_encrypted,
      enabled: row.enabled,
      connect_timeout_ms: Number(row.connect_timeout_ms),
      debug_enabled: debug,
      debug_until: debug && row.debug_until ? new Date(row.debug_until).toISOString() : null,
      log_retention_days: row.log_retention_days,
      status,
      binding_count: extra.binding_count ?? 0,
      stats_7d: stats ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  private async stats7d(tenantId: string): Promise<Map<string, Stats7d>> {
    const rows = unwrap<{
      proxy_id: string;
      connections: string;
      successes: string;
      failures: string;
      tunnel_sum: string;
      tunnel_samples: string;
      bytes_sent: string;
      bytes_received: string;
    }>(
      await this.ds.query(
        `SELECT proxy_id, SUM(connections) AS connections, SUM(successes) AS successes,
                SUM(failures) AS failures, SUM(tunnel_ms_sum) AS tunnel_sum,
                SUM(tunnel_samples) AS tunnel_samples, SUM(bytes_sent) AS bytes_sent,
                SUM(bytes_received) AS bytes_received
           FROM proxy_usage_daily
          WHERE tenant_id = $1 AND day >= CURRENT_DATE - 6
          GROUP BY proxy_id`,
        [tenantId],
      ),
    );
    const out = new Map<string, Stats7d>();
    for (const r of rows) {
      const samples = Number(r.tunnel_samples);
      out.set(r.proxy_id, {
        connections: Number(r.connections),
        successes: Number(r.successes),
        failures: Number(r.failures),
        avg_tunnel_ms: samples > 0 ? Math.round(Number(r.tunnel_sum) / samples) : null,
        bytes_sent: Number(r.bytes_sent),
        bytes_received: Number(r.bytes_received),
      });
    }
    return out;
  }

  private async bindingCounts(tenantId: string): Promise<Map<string, number>> {
    const rows = unwrap<{ proxy_id: string; count: number }>(
      await this.ds.query(
        `SELECT proxy_id, COUNT(DISTINCT (target_type, target_id))::int AS count
           FROM proxy_bindings WHERE tenant_id = $1 AND proxy_id IS NOT NULL GROUP BY proxy_id`,
        [tenantId],
      ),
    );
    const counts = new Map(rows.map((r) => [r.proxy_id, Number(r.count)]));
    for (const u of await this.proxyUsage(tenantId)) {
      counts.set(u.proxy_id, (counts.get(u.proxy_id) ?? 0) + 1);
    }
    return counts;
  }

  /** Objects assigned straight to a proxy server; those since deleted are left out. */
  private async proxyUsage(tenantId: string, proxyId?: string) {
    const rows = unwrap<{ target_type: ProxyTargetType; target_id: string; proxy_id: string }>(
      await this.ds.query(
        `SELECT target_type, target_id, proxy_id FROM proxy_assignments
          WHERE tenant_id = $1 AND mode = 'proxy' ${proxyId ? 'AND proxy_id = $2' : ''}
          ORDER BY target_type, target_id`,
        proxyId ? [tenantId, proxyId] : [tenantId],
      ),
    );
    if (rows.length === 0) return [];
    const labels = await this.targetLabels(
      tenantId,
      rows.map((r) => ({ type: r.target_type, id: r.target_id })),
    );
    return rows.flatMap((r) => {
      const label = labels.get(`${r.target_type}:${r.target_id}`);
      return label === undefined ? [] : [{ ...r, label }];
    });
  }

  async list(tenantId: string | null) {
    const global = getGlobalProxyConfig();
    const globalView = global ? { url: global.display, no_proxy: global.noProxy.entries } : null;
    if (!tenantId) return { proxies: [], global: globalView };
    const [rows, stats, counts] = await Promise.all([
      this.rows(tenantId),
      this.stats7d(tenantId),
      this.bindingCounts(tenantId),
    ]);
    return {
      proxies: rows.map((row) =>
        this.view(row, { binding_count: counts.get(row.id) ?? 0, stats_7d: stats.get(row.id) }),
      ),
      global: globalView,
    };
  }

  async get(tenantId: string | null, id: string) {
    const row = await this.row(tenantId, id);
    const [stats, bindings] = await Promise.all([
      this.stats7d(row.tenant_id),
      this.bindingsOf(row.tenant_id, id),
    ]);
    return {
      ...this.view(row, { binding_count: bindings.length, stats_7d: stats.get(id) }),
      bindings,
      suggested_test_url: await this.suggestedTestUrl(row.tenant_id, bindings),
    };
  }

  private async assertUniqueName(tenantId: string, name: string, exceptId?: string) {
    const rows = unwrap<{ id: string }>(
      await this.ds.query(
        `SELECT id FROM proxy_servers WHERE tenant_id = $1 AND LOWER(name) = LOWER($2)`,
        [tenantId, name],
      ),
    );
    if (rows.some((r) => r.id !== exceptId)) bad(`A proxy server named "${name}" already exists`);
  }

  private async normalize(input: ProxyServerInput, current?: ProxyServerRow, allowPrivate = true) {
    const out: Partial<ProxyServerRow> & { password?: string | null } = {};
    if (input.name !== undefined || !current) {
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name || name.length > 100) bad('name is required (at most 100 characters)');
      out.name = name;
    }
    if (input.scheme !== undefined || !current) {
      const scheme = input.scheme ?? 'http';
      if (scheme !== 'http' && scheme !== 'https') bad('scheme must be http or https');
      out.scheme = scheme;
    }
    if (input.host !== undefined || !current) {
      out.host = await validateProxyHost(input.host, allowPrivate);
      out.allow_private_destination = allowPrivate;
    }
    if (input.port !== undefined || !current) {
      const port = Number(input.port);
      if (!Number.isInteger(port) || port < 1 || port > 65535) bad('port must be 1-65535');
      out.port = port;
    }
    if (input.auth === 'none') {
      out.username = null;
      out.password = null;
    } else {
      if (input.username !== undefined) {
        if (input.username !== null && typeof input.username !== 'string') bad('Invalid username');
        const username = (input.username ?? '').trim();
        if (username.length > 255) bad('username is too long');
        out.username = username || null;
      }
      if (typeof input.password === 'string' && input.password !== '') {
        if (input.password.length > 1024) bad('password is too long');
        out.password = input.password;
      } else if (input.password !== undefined && input.password !== null && input.password !== '') {
        bad('Invalid password');
      }
      const username = out.username !== undefined ? out.username : (current?.username ?? null);
      if (!username && out.password) bad('A password needs a username');
      if (!username && current?.password_encrypted && out.password === undefined) {
        out.password = null;
      }
    }
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== 'boolean') bad('enabled must be a boolean');
      out.enabled = input.enabled;
    }
    if (input.connect_timeout_ms !== undefined || !current) {
      const timeout =
        input.connect_timeout_ms === undefined || input.connect_timeout_ms === null
          ? DEFAULT_TIMEOUT_MS
          : Number(input.connect_timeout_ms);
      if (!Number.isInteger(timeout) || timeout < MIN_TIMEOUT_MS || timeout > MAX_TIMEOUT_MS) {
        bad(`connect_timeout_ms must be ${MIN_TIMEOUT_MS}-${MAX_TIMEOUT_MS}`);
      }
      out.connect_timeout_ms = timeout;
    }
    if (input.debug !== undefined) {
      if (input.debug === 'off' || input.debug === false) {
        out.debug_enabled = false;
        out.debug_until = null;
      } else {
        const key = input.debug === true ? '24h' : String(input.debug);
        if (!(key in DEBUG_DURATIONS)) bad('debug must be off, 1h, 24h, 7d or forever');
        const ms = DEBUG_DURATIONS[key];
        out.debug_enabled = true;
        out.debug_until = ms === null ? null : new Date(Date.now() + ms).toISOString();
      }
    }
    if (input.log_retention_days !== undefined) {
      const parsed = parseLogRetentionDays(input.log_retention_days);
      if (parsed === undefined) {
        bad(`log_retention_days must be null or an integer from 1 to ${MAX_LOG_RETENTION_DAYS}`);
      }
      out.log_retention_days = parsed;
    }
    return out;
  }

  async create(
    tenantId: string,
    userId: string | null,
    input: ProxyServerInput,
    callerCtx?: Pick<TenantContext, 'role' | 'isInstanceAdmin'>,
  ) {
    const allowPrivate = callerCtx ? canUsePrivateDestinations(callerCtx) : true;
    const data = await this.normalize(input, undefined, allowPrivate);
    await this.assertUniqueName(tenantId, data.name!);
    const id = randomUUID();
    await this.ds.query(
      `INSERT INTO proxy_servers
         (id, tenant_id, name, scheme, host, port, username, password_encrypted, enabled,
          connect_timeout_ms, debug_enabled, debug_until, log_retention_days, created_by_user_id,
          allow_private_destination)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [
        id,
        tenantId,
        data.name,
        data.scheme,
        data.host,
        data.port,
        data.username ?? null,
        data.password ? encrypt(data.password, getEncryptionSecret()) : null,
        data.enabled ?? true,
        data.connect_timeout_ms,
        data.debug_enabled ?? false,
        data.debug_until ?? null,
        data.log_retention_days ?? null,
        userId,
        data.allow_private_destination ?? allowPrivate,
      ],
    );
    this.egress.invalidate(tenantId);
    return this.get(tenantId, id);
  }

  async update(
    tenantId: string | null,
    id: string,
    input: ProxyServerInput,
    callerCtx?: Pick<TenantContext, 'role' | 'isInstanceAdmin'>,
  ) {
    const current = await this.row(tenantId, id);
    const allowPrivate = callerCtx ? canUsePrivateDestinations(callerCtx) : true;
    const data = await this.normalize(input, current, allowPrivate);
    if (data.name) await this.assertUniqueName(current.tenant_id, data.name, id);
    const sets: string[] = [];
    const params: unknown[] = [id, current.tenant_id];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`"${column}" = $${params.length}`);
    };
    for (const column of [
      'name',
      'scheme',
      'host',
      'port',
      'username',
      'enabled',
      'connect_timeout_ms',
      'debug_enabled',
      'debug_until',
      'log_retention_days',
      'allow_private_destination',
    ] as const) {
      if (data[column] !== undefined) set(column, data[column]);
    }
    if (data.password !== undefined) {
      set(
        'password_encrypted',
        data.password ? encrypt(data.password, getEncryptionSecret()) : null,
      );
    }
    sets.push('updated_at = NOW()');
    await this.ds.query(
      `UPDATE proxy_servers SET ${sets.join(', ')} WHERE id = $1 AND tenant_id = $2`,
      params,
    );
    this.egress.invalidate(current.tenant_id);
    return this.get(current.tenant_id, id);
  }

  // ---------------------------------------------------------------------------
  // Removal
  // ---------------------------------------------------------------------------

  /** Lines of every profile that uses `proxyId`. */
  private async linesUsing(
    manager: EntityManager | DataSource,
    tenantId: string,
    proxyId: string,
  ): Promise<Array<{ target_id: string; lines: ProfileLine[] }>> {
    const rows = unwrap<LineRow & { target_id: string }>(
      await manager.query(
        `SELECT b.target_id, b.line, b.position, b.proxy_id, l.mode, l.on_failure, l.no_session
           FROM proxy_bindings b
           LEFT JOIN proxy_profile_lines l
             ON l.tenant_id = b.tenant_id AND l.profile_id = b.target_id AND l.line = b.line
          WHERE b.tenant_id = $1 AND b.target_type = 'profile' AND b.target_id IN (
            SELECT target_id FROM proxy_bindings
             WHERE tenant_id = $1 AND target_type = 'profile' AND proxy_id = $2)
          ORDER BY b.target_id, b.position`,
        [tenantId, proxyId],
      ),
    );
    const byProfile = new Map<string, LineRow[]>();
    for (const row of rows) {
      const list = byProfile.get(row.target_id) ?? [];
      list.push(row);
      byProfile.set(row.target_id, list);
    }
    return [...byProfile.entries()].map(([target_id, list]) => ({
      target_id,
      lines: groupLines(list),
    }));
  }

  /** A profile's lines from its bindings and line settings. */
  private async profileLines(
    manager: EntityManager | DataSource,
    tenantId: string,
    profileId: string,
  ): Promise<ProfileLine[]> {
    const rows = unwrap<LineRow>(
      await manager.query(
        `SELECT b.line, b.position, b.proxy_id, l.mode, l.on_failure, l.no_session
           FROM proxy_bindings b
           LEFT JOIN proxy_profile_lines l
             ON l.tenant_id = b.tenant_id AND l.profile_id = b.target_id AND l.line = b.line
          WHERE b.tenant_id = $1 AND b.target_type = 'profile' AND b.target_id = $2
          ORDER BY b.position`,
        [tenantId, profileId],
      ),
    );
    return groupLines(rows);
  }

  /** Bindings of a proxy with display labels. */
  async bindingsOf(tenantId: string, proxyId: string): Promise<BindingRef[]> {
    const profiles = await this.linesUsing(this.ds, tenantId, proxyId);
    const names = await this.profileNames(tenantId);
    const assigned = await this.proxyUsage(tenantId, proxyId);
    return [
      ...profiles.map((c) => ({
        target_type: 'profile' as const,
        target_id: c.target_id,
        label: names.get(c.target_id) ?? c.target_id,
        loses_proxy: rewriteLines(c.lines, proxyId, null) === null,
      })),
      ...assigned.map((a) => ({
        target_type: a.target_type,
        target_id: a.target_id,
        label: a.label,
        loses_proxy: true,
      })),
    ];
  }

  private async profileNames(tenantId: string): Promise<Map<string, string>> {
    const rows = unwrap<{ id: string; name: string }>(
      await this.ds.query(`SELECT id, name FROM proxy_profiles WHERE tenant_id = $1`, [tenantId]),
    );
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /** Display labels of assignment targets (`type:id` keys). */
  private async targetLabels(
    tenantId: string,
    targets: Array<{ type: string; id: string }>,
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const ids = (type: string) => targets.filter((t) => t.type === type).map((t) => t.id);
    for (const id of ids('provider')) {
      const [kind, ...rest] = id.split(':');
      const name = await this.providerLabel(tenantId, rest.join(':'));
      const kindLabel =
        kind === 'subscription' ? 'subscription' : kind === 'local' ? 'local' : 'usage-based';
      out.set(`provider:${id}`, `${name} (${kindLabel})`);
    }
    const connections = ids('connection');
    if (connections.length > 0) {
      for (const r of unwrap<{ id: string; provider: string; label: string }>(
        await this.ds.query(
          `SELECT id, provider, label FROM tenant_providers WHERE tenant_id = $1 AND id = ANY($2)`,
          [tenantId, connections],
        ),
      )) {
        out.set(
          `connection:${r.id}`,
          `${await this.providerLabel(tenantId, r.provider)} / ${r.label}`,
        );
      }
    }
    const triggers = ids('trigger');
    if (triggers.length > 0) {
      for (const r of unwrap<{ id: string; name: string }>(
        await this.ds.query(`SELECT id, name FROM triggers WHERE tenant_id = $1 AND id = ANY($2)`, [
          tenantId,
          triggers,
        ]),
      )) {
        out.set(`trigger:${r.id}`, r.name);
      }
    }
    for (const id of ids('email_config')) out.set(`email_config:${id}`, 'E-mail');
    return out;
  }

  private async providerLabel(tenantId: string, provider: string): Promise<string> {
    if (!provider.startsWith('custom:')) return provider;
    const rows = unwrap<{ name: string }>(
      await this.ds
        .query(`SELECT name FROM custom_providers WHERE id = $1 AND tenant_id = $2`, [
          provider.slice('custom:'.length),
          tenantId,
        ])
        .catch(() => []),
    );
    return rows[0]?.name ?? provider;
  }

  /**
   * Deletes a proxy. With bindings and no mode: 409 listing them. `remove`
   * drops it from every chain and sends the objects assigned to it back to
   * inherit, `replace` puts `replaceWith` in its place; the proxy is then
   * deleted in the same transaction.
   */
  async remove(
    tenantId: string | null,
    id: string,
    mode?: string,
    replaceWith?: string,
  ): Promise<{ deleted: true; affected: number }> {
    const row = await this.row(tenantId, id);
    const tenant = row.tenant_id;
    const bindings = await this.bindingsOf(tenant, id);
    if (bindings.length > 0 && mode !== 'remove' && mode !== 'replace') {
      throw new ConflictException({
        statusCode: 409,
        error: 'proxy_in_use',
        message: 'This proxy server is in use',
        bindings,
      });
    }
    if (mode === 'replace') {
      if (!replaceWith || replaceWith === id) bad('replace_with must be another proxy server');
      await this.row(tenant, replaceWith);
    }
    let affected = 0;
    await this.ds.transaction(async (manager) => {
      const profiles = await this.linesUsing(manager, tenant, id);
      for (const c of profiles) {
        const next = rewriteLines(c.lines, id, mode === 'replace' ? replaceWith! : null);
        await this.writeLines(manager, tenant, c.target_id, next ?? []);
        affected++;
      }
      affected += bindings.filter((b) => b.target_type !== 'profile').length;
      if (mode === 'replace') {
        await manager.query(
          `UPDATE proxy_assignments SET proxy_id = $3, updated_at = NOW()
            WHERE tenant_id = $1 AND proxy_id = $2`,
          [tenant, id, replaceWith],
        );
      } else {
        await manager.query(
          `DELETE FROM proxy_assignments WHERE tenant_id = $1 AND proxy_id = $2`,
          [tenant, id],
        );
      }
      await manager.query(`DELETE FROM proxy_servers WHERE id = $1 AND tenant_id = $2`, [
        id,
        tenant,
      ]);
    });
    this.egress.invalidate(tenant);
    return { deleted: true, affected };
  }

  // ---------------------------------------------------------------------------
  // Bindings
  // ---------------------------------------------------------------------------

  private async writeLines(
    manager: EntityManager | DataSource,
    tenantId: string,
    profileId: string,
    lines: ProfileLine[],
  ) {
    await manager.query(
      `DELETE FROM proxy_bindings WHERE tenant_id = $1 AND target_type = 'profile' AND target_id = $2`,
      [tenantId, profileId],
    );
    await manager.query(
      `DELETE FROM proxy_profile_lines WHERE tenant_id = $1 AND profile_id = $2`,
      [tenantId, profileId],
    );
    let position = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      await manager.query(
        `INSERT INTO proxy_profile_lines (tenant_id, profile_id, line, mode, on_failure, no_session)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [tenantId, profileId, i + 1, line.mode, line.on_failure, line.no_session],
      );
      const items: Array<string | null> = line.mode === 'direct' ? [null] : line.proxies;
      for (const proxyId of items) {
        await manager.query(
          `INSERT INTO proxy_bindings (tenant_id, target_type, target_id, position, proxy_id, line)
           VALUES ($1, 'profile', $2, $3, $4, $5)`,
          [tenantId, profileId, ++position, proxyId, i + 1],
        );
      }
    }
  }

  private parseTargetType(value: string): ProxyTargetType {
    if (!(PROXY_TARGET_TYPES as readonly string[]).includes(value)) {
      throw new NotFoundException('Unknown assignment target');
    }
    return value as ProxyTargetType;
  }

  /**
   * Checks the object exists in the workspace and may have an outbound
   * setting. Provider defaults are `api_key:<provider>` or
   * `subscription:<provider>`.
   */
  private async assertTarget(
    tenantId: string,
    type: ProxyTargetType,
    id: string,
  ): Promise<{ providerTarget?: string }> {
    switch (type) {
      case 'provider': {
        const match = /^(local|api_key|subscription):([a-z0-9:._-]{1,120})$/.exec(id.toLowerCase());
        if (!match) {
          bad(
            'Invalid provider default (expected local:, api_key: or subscription: and the provider)',
          );
        }
        return {};
      }
      case 'connection': {
        const rows = unwrap<{ provider: string; auth_type: string; local_type: string | null }>(
          await this.ds.query(
            `SELECT tp.provider, tp.auth_type, cp.local_type FROM tenant_providers tp
               LEFT JOIN custom_providers cp
                 ON cp.tenant_id = tp.tenant_id AND 'custom:' || cp.id = tp.provider
              WHERE tp.id = $1 AND tp.tenant_id = $2`,
            [id, tenantId],
          ),
        );
        if (!rows[0]) throw new NotFoundException('Connection not found');
        return {
          providerTarget: defaultTargetOf(
            authKindOf(rows[0].auth_type),
            rows[0].provider,
            rows[0].local_type,
          ),
        };
      }
      case 'trigger': {
        const rows = unwrap<{ type: string }>(
          await this.ds.query(`SELECT type FROM triggers WHERE id = $1 AND tenant_id = $2`, [
            id,
            tenantId,
          ]),
        );
        if (!rows[0]) throw new NotFoundException('Trigger not found');
        if (!TRIGGER_TYPES_WITH_PROXY.has(rows[0].type)) {
          bad('Only webhook, Telegram and e-mail triggers use outbound proxies');
        }
        return {};
      }
      case 'email_config': {
        const rows = unwrap<{ id: string }>(
          await this.ds.query(
            `SELECT id FROM email_provider_configs WHERE id = $1 AND tenant_id = $2`,
            [id, tenantId],
          ),
        );
        if (!rows[0]) throw new NotFoundException('E-mail configuration not found');
        return {};
      }
    }
  }

  /**
   * A profile for display: `lines` (each with its members) and `chain`, the
   * same items flattened in order with their line and line mode.
   */
  private async profileView(tenantId: string, profileId: string) {
    const lines = await this.profileLines(this.ds, tenantId, profileId);
    const ids = lines.flatMap((l) => l.proxies);
    const info = new Map(
      ids.length
        ? unwrap<{ id: string; name: string; enabled: boolean }>(
            await this.ds.query(
              `SELECT id, name, enabled FROM proxy_servers WHERE tenant_id = $1 AND id = ANY($2)`,
              [tenantId, ids],
            ),
          ).map((r) => [r.id, r])
        : [],
    );
    const member = (id: string) => ({
      kind: 'proxy' as const,
      proxy_id: id as string | null,
      name: info.get(id)?.name ?? '',
      enabled: !!info.get(id)?.enabled,
    });
    const direct = { kind: 'direct' as const, proxy_id: null, name: 'Direct', enabled: true };
    const view = lines.map((l, i) => ({
      line: i + 1,
      mode: l.mode,
      on_failure: l.on_failure,
      no_session: l.no_session,
      members: l.mode === 'direct' ? [direct] : l.proxies.map(member),
    }));
    return {
      lines: view,
      chain: view.flatMap((l) => l.members.map((m) => ({ ...m, line: l.line, mode: l.mode }))),
    };
  }

  // ---------------------------------------------------------------------------
  // Profiles
  // ---------------------------------------------------------------------------

  private async profileRow(tenantId: string | null, id: string) {
    const rows = tenantId
      ? unwrap<{
          id: string;
          tenant_id: string;
          name: string;
          created_at: string;
          updated_at: string;
        }>(
          await this.ds.query(`SELECT * FROM proxy_profiles WHERE id = $1 AND tenant_id = $2`, [
            id,
            tenantId,
          ]),
        )
      : [];
    if (!rows[0]) throw new NotFoundException('Outbound profile not found');
    return rows[0];
  }

  private async profileUsage(tenantId: string, profileId?: string) {
    const rows = unwrap<{ target_type: string; target_id: string; profile_id: string }>(
      await this.ds.query(
        `SELECT target_type, target_id, profile_id FROM proxy_assignments
          WHERE tenant_id = $1 AND mode = 'profile' ${profileId ? 'AND profile_id = $2' : ''}
          ORDER BY target_type, target_id`,
        profileId ? [tenantId, profileId] : [tenantId],
      ),
    );
    const labels = await this.targetLabels(
      tenantId,
      rows.map((r) => ({ type: r.target_type, id: r.target_id })),
    );
    return rows.map((r) => ({
      profile_id: r.profile_id,
      target_type: r.target_type,
      target_id: r.target_id,
      label: labels.get(`${r.target_type}:${r.target_id}`) ?? r.target_id,
    }));
  }

  async listProfiles(tenantId: string | null) {
    if (!tenantId) return { profiles: [] };
    const rows = unwrap<{ id: string; name: string; created_at: string; updated_at: string }>(
      await this.ds.query(
        `SELECT id, name, created_at, updated_at FROM proxy_profiles WHERE tenant_id = $1
          ORDER BY LOWER(name)`,
        [tenantId],
      ),
    );
    const usage = await this.profileUsage(tenantId);
    const profiles = [];
    for (const row of rows) {
      profiles.push({
        ...row,
        ...(await this.profileView(tenantId, row.id)),
        used_by: usage.filter((u) => u.profile_id === row.id),
      });
    }
    return { profiles };
  }

  private async profileInput(tenantId: string, input: ProxyProfileInput, exceptId?: string) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 100) bad('name is required (at most 100 characters)');
    const dup = unwrap<{ id: string }>(
      await this.ds.query(
        `SELECT id FROM proxy_profiles WHERE tenant_id = $1 AND LOWER(name) = LOWER($2)
           ${exceptId ? 'AND id <> $3' : ''}`,
        exceptId ? [tenantId, name, exceptId] : [tenantId, name],
      ),
    );
    if (dup.length > 0) throw new ConflictException('An outbound profile with this name exists');
    const known = new Set((await this.rows(tenantId)).map((r) => r.id));
    const lines = validateLines(
      input.lines !== undefined ? input.lines : linesFromChain(input.chain ?? []),
      known,
    );
    if (lines.length === 0) bad('A profile needs at least one proxy server');
    return { name, lines };
  }

  async createProfile(tenantId: string, input: ProxyProfileInput) {
    const { name, lines } = await this.profileInput(tenantId, input ?? {});
    const id = randomUUID();
    await this.ds.transaction(async (manager) => {
      await manager.query(`INSERT INTO proxy_profiles (id, tenant_id, name) VALUES ($1, $2, $3)`, [
        id,
        tenantId,
        name,
      ]);
      await this.writeLines(manager, tenantId, id, lines);
    });
    this.egress.invalidate(tenantId);
    return (await this.listProfiles(tenantId)).profiles.find((p) => p.id === id);
  }

  async updateProfile(tenantId: string | null, id: string, input: ProxyProfileInput) {
    const row = await this.profileRow(tenantId, id);
    const { name, lines } = await this.profileInput(row.tenant_id, input ?? {}, id);
    await this.ds.transaction(async (manager) => {
      await manager.query(
        `UPDATE proxy_profiles SET name = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
        [name, id, row.tenant_id],
      );
      await this.writeLines(manager, row.tenant_id, id, lines);
    });
    this.egress.invalidate(row.tenant_id);
    return (await this.listProfiles(row.tenant_id)).profiles.find((p) => p.id === id);
  }

  /** 409 with the objects using it unless `mode=remove` (they go back to inherit). */
  async removeProfile(tenantId: string | null, id: string, mode?: string) {
    const row = await this.profileRow(tenantId, id);
    const usedBy = await this.profileUsage(row.tenant_id, id);
    if (usedBy.length > 0 && mode !== 'remove') {
      throw new ConflictException({
        statusCode: 409,
        error: 'profile_in_use',
        message: 'This outbound profile is in use',
        used_by: usedBy,
      });
    }
    await this.ds.transaction(async (manager) => {
      await manager.query(
        `DELETE FROM proxy_assignments WHERE tenant_id = $1 AND profile_id = $2`,
        [row.tenant_id, id],
      );
      await this.writeLines(manager, row.tenant_id, id, []);
      await manager.query(`DELETE FROM proxy_profiles WHERE id = $1 AND tenant_id = $2`, [
        id,
        row.tenant_id,
      ]);
    });
    this.egress.invalidate(row.tenant_id);
    return { deleted: true, affected: usedBy.length };
  }

  // ---------------------------------------------------------------------------
  // Assignments
  // ---------------------------------------------------------------------------

  private async assignmentRow(tenantId: string, type: string, id: string) {
    const rows = unwrap<{
      mode: string;
      profile_id: string | null;
      profile_name: string | null;
      proxy_id: string | null;
      proxy_name: string | null;
      proxy_enabled: boolean | null;
    }>(
      await this.ds.query(
        `SELECT a.mode, a.profile_id, p.name AS profile_name, a.proxy_id, s.name AS proxy_name,
                s.enabled AS proxy_enabled
           FROM proxy_assignments a
           LEFT JOIN proxy_profiles p ON p.id = a.profile_id
           LEFT JOIN proxy_servers s ON s.id = a.proxy_id
          WHERE a.tenant_id = $1 AND a.target_type = $2 AND a.target_id = $3`,
        [tenantId, type, id],
      ),
    );
    return rows[0] ?? null;
  }

  /** Every assignment of the workspace, plus its custom providers (provider defaults tab). */
  async listAssignments(tenantId: string | null, targetType?: string) {
    if (!tenantId) return { assignments: [], custom_providers: [] };
    const custom = unwrap<{ id: string; name: string; local_type: string | null }>(
      await this.ds.query(
        `SELECT 'custom:' || id AS id, name, local_type FROM custom_providers
          WHERE tenant_id = $1 ORDER BY LOWER(name)`,
        [tenantId],
      ),
    );
    const rows = unwrap<{
      target_type: string;
      target_id: string;
      mode: string;
      profile_id: string | null;
      profile_name: string | null;
      proxy_id: string | null;
      proxy_name: string | null;
    }>(
      await this.ds.query(
        `SELECT a.target_type, a.target_id, a.mode, a.profile_id, p.name AS profile_name,
                a.proxy_id, s.name AS proxy_name
           FROM proxy_assignments a
           LEFT JOIN proxy_profiles p ON p.id = a.profile_id
           LEFT JOIN proxy_servers s ON s.id = a.proxy_id
          WHERE a.tenant_id = $1 ${targetType ? 'AND a.target_type = $2' : ''}
          ORDER BY a.target_type, a.target_id`,
        targetType ? [tenantId, targetType] : [tenantId],
      ),
    );
    return { assignments: rows, custom_providers: custom };
  }

  /**
   * How an object leaves, plus the effective path: own assignment > provider
   * default (connections) > global proxy > direct.
   */
  async getAssignment(tenantId: string | null, targetType: string, targetId: string) {
    const type = this.parseTargetType(targetType);
    if (!tenantId) throw new NotFoundException('Assignment target not found');
    const id = type === 'provider' ? targetId.toLowerCase() : targetId;
    const target = await this.assertTarget(tenantId, type, id);
    const own = await this.assignmentRow(tenantId, type, id);
    const inherited = target.providerTarget
      ? await this.assignmentRow(tenantId, 'provider', target.providerTarget)
      : null;
    const global = getGlobalProxyConfig();
    const used = own ?? inherited;
    const source = own ? type : inherited ? 'provider' : 'global';
    const mode = used?.mode ?? 'global';
    const effective =
      mode === 'profile' && used?.profile_id
        ? {
            source,
            mode,
            profile_id: used.profile_id,
            profile_name: used.profile_name,
            ...(await this.profileView(tenantId, used.profile_id)),
          }
        : mode === 'proxy'
          ? {
              source,
              mode,
              proxy_id: used?.proxy_id ?? null,
              proxy_name: used?.proxy_name ?? null,
              chain: [
                {
                  kind: 'proxy' as const,
                  proxy_id: used?.proxy_id ?? null,
                  name: used?.proxy_name ?? '',
                  enabled: !!used?.proxy_enabled,
                },
              ],
            }
          : mode === 'direct'
            ? { source, mode, chain: [] }
            : global
              ? { source, mode: 'global', chain: [], global: global.display }
              : { source, mode: 'global', chain: [], global: null };
    return {
      target_type: type,
      target_id: id,
      mode: own ? own.mode : 'inherit',
      profile_id: own?.profile_id ?? null,
      proxy_id: own?.proxy_id ?? null,
      inherited: target.providerTarget
        ? {
            target_id: target.providerTarget,
            mode: inherited?.mode ?? 'global',
            profile_id: inherited?.profile_id ?? null,
            profile_name: inherited?.profile_name ?? null,
            proxy_id: inherited?.proxy_id ?? null,
            proxy_name: inherited?.proxy_name ?? null,
          }
        : undefined,
      effective,
    };
  }

  /** Body `{ mode: 'inherit' | 'global' | 'direct' | 'profile' | 'proxy', profile_id?, proxy_id? }`. */
  async setAssignment(
    tenantId: string | null,
    targetType: string,
    targetId: string,
    body: unknown,
  ) {
    const type = this.parseTargetType(targetType);
    if (!tenantId) throw new NotFoundException('Assignment target not found');
    const id = type === 'provider' ? targetId.toLowerCase() : targetId;
    await this.assertTarget(tenantId, type, id);
    const input = (body ?? {}) as { mode?: unknown; profile_id?: unknown; proxy_id?: unknown };
    if (input.mode !== undefined && typeof input.mode !== 'string') {
      bad(MODE_ERROR);
    }
    const mode = input.mode ?? 'inherit';
    if (mode === 'inherit') {
      await this.ds.query(
        `DELETE FROM proxy_assignments WHERE tenant_id = $1 AND target_type = $2 AND target_id = $3`,
        [tenantId, type, id],
      );
    } else {
      if (!PROXY_MODES.has(mode)) bad(MODE_ERROR);
      let profileId: string | null = null;
      if (mode === 'profile') {
        if (typeof input.profile_id !== 'string') bad('profile_id is required');
        profileId = (await this.profileRow(tenantId, input.profile_id)).id;
      }
      let proxyId: string | null = null;
      if (mode === 'proxy') {
        if (typeof input.proxy_id !== 'string') bad('proxy_id is required');
        proxyId = (await this.row(tenantId, input.proxy_id)).id;
      }
      await this.ds.query(
        `INSERT INTO proxy_assignments
           (tenant_id, target_type, target_id, mode, profile_id, proxy_id, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())
         ON CONFLICT (tenant_id, target_type, target_id)
         DO UPDATE SET mode = EXCLUDED.mode, profile_id = EXCLUDED.profile_id,
                       proxy_id = EXCLUDED.proxy_id, updated_at = NOW()`,
        [tenantId, type, id, mode, profileId, proxyId],
      );
    }
    this.egress.invalidate(tenantId);
    return this.getAssignment(tenantId, type, id);
  }

  // ---------------------------------------------------------------------------
  // Test
  // ---------------------------------------------------------------------------

  private async suggestedTestUrl(tenantId: string, used: BindingRef[]): Promise<string | null> {
    const usage = await this.profileUsage(tenantId);
    const ids = new Set(used.filter((p) => p.target_type === 'profile').map((p) => p.target_id));
    const bindings: Array<{ target_type: string; target_id: string }> = [
      ...used.filter((p) => p.target_type !== 'profile'),
      ...usage.filter((u) => ids.has(u.profile_id)),
    ];
    for (const b of bindings) {
      if (b.target_type === 'trigger') {
        const rows = unwrap<{ type: string; config: Record<string, unknown> | string }>(
          await this.ds.query(
            `SELECT type, config FROM triggers WHERE id = $1 AND tenant_id = $2`,
            [b.target_id, tenantId],
          ),
        );
        const row = rows[0];
        if (!row) continue;
        const config = typeof row.config === 'string' ? JSON.parse(row.config) : row.config;
        if (row.type === 'telegram') return 'https://api.telegram.org/';
        if (
          row.type === 'webhook' &&
          typeof config.url === 'string' &&
          !config.url.includes('{{')
        ) {
          return config.url;
        }
        continue;
      }
      let provider: string | null = null;
      if (b.target_type === 'provider') provider = b.target_id.split(':').slice(1).join(':');
      if (b.target_type === 'connection') {
        const rows = unwrap<{ provider: string }>(
          await this.ds.query(`SELECT provider FROM tenant_providers WHERE id = $1`, [b.target_id]),
        );
        provider = rows[0]?.provider ?? null;
      }
      if (provider?.startsWith('custom:')) {
        const rows = unwrap<{ base_url: string }>(
          await this.ds
            .query(`SELECT base_url FROM custom_providers WHERE id = $1 AND tenant_id = $2`, [
              provider.slice('custom:'.length),
              tenantId,
            ])
            .catch(() => []),
        );
        if (rows[0]?.base_url) return rows[0].base_url;
        continue;
      }
      const key = provider ? resolveEndpointKey(provider) : null;
      const endpoint = key ? PROVIDER_ENDPOINTS[key] : undefined;
      if (endpoint?.baseUrl) return `${endpoint.baseUrl}/`;
    }
    return null;
  }

  /**
   * GET through this proxy (even disabled) with a fresh tunnel, so the tunnel
   * latency is measured. No periodic health check exists (no phone-home).
   */
  async test(
    tenantId: string | null,
    id: string,
    body: { url?: unknown } | undefined,
    callerCtx?: Pick<TenantContext, 'role' | 'isInstanceAdmin'>,
  ) {
    const row = await this.row(tenantId, id);
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      bad('url must be an absolute http:// or https:// URL');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      bad('url must be an absolute http:// or https:// URL');
    }
    const allowPrivateTestUrl = callerCtx ? canUsePrivateDestinations(callerCtx) : true;
    if (!allowPrivateTestUrl) {
      const targetHost = parsed.hostname.replace(/^\[|\]$/g, '');
      try {
        assertConnectableHost(targetHost, { allowPrivate: false });
        if (isIP(targetHost) === 0) {
          await resolveConnectableAddresses(targetHost, { allowPrivate: false });
        }
      } catch (err) {
        if ((err as { code?: string }).code === 'ESSRFBLOCKED') {
          bad(
            'Private, LAN, and loopback test URLs are not allowed by THINKER_PROVIDER_PRIVATE_URLS',
          );
        }
      }
    }
    const proxy = { ...toOutboundProxy(row), enabled: true, version: `test-${randomUUID()}` };
    const startedAt = new Date();
    const started = performance.now();
    const destination = `${parsed.hostname}:${parsed.port || (parsed.protocol === 'https:' ? '443' : '80')}`;
    let dispatcher: ReturnType<typeof buildProxyAgent> | null = null;
    let hop: EgressHop;
    try {
      dispatcher = buildProxyAgent(proxy);
      const { response, tunnelMs } = await fetchViaProxy(
        proxy,
        parsed.href,
        {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(proxy.connectTimeoutMs + 15_000),
        },
        dispatcher,
      );
      await response.body?.cancel().catch(() => undefined);
      hop = {
        kind: 'proxy',
        proxy_id: row.id,
        name: row.name,
        position: 1,
        result: 'ok',
        ms: Math.round(performance.now() - started),
        tunnel_ms: tunnelMs,
        status: response.status,
      };
    } catch (err) {
      const cls = classifyProxyError(err);
      const message =
        cls?.message ??
        (err instanceof Error
          ? `${err.message}${err.cause instanceof Error ? `: ${err.cause.message}` : ''}`
          : String(err));
      hop = {
        kind: 'proxy',
        proxy_id: row.id,
        name: row.name,
        position: 1,
        result:
          cls?.result ??
          (err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'error'),
        ms: Math.round(performance.now() - started),
        tunnel_ms: null,
        status: cls?.status ?? null,
        error: message.slice(0, 300),
      };
    } finally {
      if (dispatcher) void dispatcher.close().catch(() => undefined);
    }
    await this.egress
      .record({
        scope: {
          tenantId: row.tenant_id,
          sourceType: 'test',
          sourceId: null,
          sourceLabel: 'Test',
          chain: null,
          hops: [],
        },
        hop,
        proxy,
        destination,
        startedAt,
        bytesSent: 0,
        bytesReceived: 0,
      })
      .catch(() => undefined);
    return {
      ok: hop.result === 'ok',
      result: hop.result,
      status: hop.status,
      tunnel_ms: hop.tunnel_ms,
      total_ms: hop.ms,
      error: hop.error ?? null,
    };
  }

  // ---------------------------------------------------------------------------
  // Logs and statistics
  // ---------------------------------------------------------------------------

  async logs(
    tenantId: string | null,
    id: string,
    query: {
      result?: string;
      source_type?: string;
      from?: string;
      to?: string;
      before?: string;
      limit?: string;
    },
  ) {
    const row = await this.row(tenantId, id);
    const params: unknown[] = [row.tenant_id, id];
    const where = ['tenant_id = $1', 'proxy_id = $2'];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (query.result === 'ok') where.push(`result = 'ok'`);
    else if (query.result === 'failure') where.push(`result <> 'ok'`);
    else if (query.result) add('result = ?', query.result);
    if (query.source_type) add('source_type = ?', query.source_type);
    const date = (value: string | undefined, name: string) => {
      if (!value) return undefined;
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) bad(`${name} must be a date`);
      return d.toISOString();
    };
    const from = date(query.from, 'from');
    const to = date(query.to, 'to');
    const before = date(query.before, 'before');
    if (from) add('started_at >= ?', from);
    if (to) add('started_at <= ?', to);
    if (before) add('started_at < ?', before);
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
    // The cursor is formatted by PostgreSQL (microseconds, UTC wall clock), not
    // rebuilt from the Date the driver parsed, so it does not depend on the
    // process time zone or lose precision.
    const rows = unwrap<Record<string, unknown> & { cursor_at: string }>(
      await this.ds.query(
        `SELECT id, proxy_name, started_at, duration_ms, tunnel_ms, source_type, source_id,
                source_label, destination, position, result, status_code, bytes_sent,
                bytes_received, request_id, agent_message_id, error,
                to_char(started_at, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at
           FROM proxy_logs WHERE ${where.join(' AND ')}
          ORDER BY started_at DESC LIMIT ${limit + 1}`,
        params,
      ),
    );
    const hasMore = rows.length > limit;
    const logs = rows.slice(0, limit).map(({ cursor_at: _cursor, ...l }) => ({
      ...l,
      bytes_sent: Number(l.bytes_sent),
      bytes_received: Number(l.bytes_received),
    }));
    return {
      logs,
      next_before: hasMore ? rows[limit - 1]!.cursor_at : null,
    };
  }

  async stats(tenantId: string | null, id: string, daysParam?: string) {
    const row = await this.row(tenantId, id);
    const days = Math.min(Math.max(Math.round(Number(daysParam)) || 30, 1), 365);
    const params = [row.tenant_id, id, days - 1];
    const daily = unwrap<Record<string, string>>(
      await this.ds.query(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day, SUM(connections) AS connections,
                SUM(successes) AS successes, SUM(failures) AS failures,
                SUM(tunnel_ms_sum) AS tunnel_sum, SUM(tunnel_samples) AS tunnel_samples,
                MAX(tunnel_ms_max) AS tunnel_max, SUM(bytes_sent) AS bytes_sent,
                SUM(bytes_received) AS bytes_received, SUM(fallback_uses) AS fallback_uses
           FROM proxy_usage_daily
          WHERE tenant_id = $1 AND proxy_id = $2 AND day >= CURRENT_DATE - $3::int
          GROUP BY day ORDER BY day`,
        params,
      ),
    );
    const bySource = unwrap<Record<string, string>>(
      await this.ds.query(
        `SELECT source_type, source_id, SUM(connections) AS connections,
                SUM(successes) AS successes, SUM(failures) AS failures,
                SUM(bytes_sent) AS bytes_sent, SUM(bytes_received) AS bytes_received,
                SUM(fallback_uses) AS fallback_uses
           FROM proxy_usage_daily
          WHERE tenant_id = $1 AND proxy_id = $2 AND day >= CURRENT_DATE - $3::int
          GROUP BY source_type, source_id ORDER BY SUM(connections) DESC`,
        params,
      ),
    );
    const codes = unwrap<{ code: string; count: string }>(
      await this.ds.query(
        `SELECT kv.key AS code, SUM((kv.value)::int) AS count
           FROM proxy_usage_daily u, jsonb_each_text(u.failures_by_code) kv
          WHERE u.tenant_id = $1 AND u.proxy_id = $2 AND u.day >= CURRENT_DATE - $3::int
          GROUP BY kv.key ORDER BY SUM((kv.value)::int) DESC`,
        params,
      ),
    );
    const labels = await this.targetLabels(
      row.tenant_id,
      bySource
        .filter((s) => s.source_type !== 'test')
        .map((s) => ({ type: s.source_type!, id: s.source_id! })),
    );
    const n = (v: string | undefined) => Number(v ?? 0);
    return {
      days,
      daily: daily.map((d) => ({
        day: d.day,
        connections: n(d.connections),
        successes: n(d.successes),
        failures: n(d.failures),
        avg_tunnel_ms:
          n(d.tunnel_samples) > 0 ? Math.round(n(d.tunnel_sum) / n(d.tunnel_samples)) : null,
        max_tunnel_ms: n(d.tunnel_max),
        bytes_sent: n(d.bytes_sent),
        bytes_received: n(d.bytes_received),
        fallback_uses: n(d.fallback_uses),
      })),
      by_source: bySource.map((s) => ({
        source_type: s.source_type,
        source_id: s.source_id || null,
        label:
          s.source_type === 'test'
            ? 'Test'
            : (labels.get(`${s.source_type}:${s.source_id}`) ?? s.source_id ?? ''),
        connections: n(s.connections),
        successes: n(s.successes),
        failures: n(s.failures),
        bytes_sent: n(s.bytes_sent),
        bytes_received: n(s.bytes_received),
        fallback_uses: n(s.fallback_uses),
      })),
      failures_by_code: Object.fromEntries(codes.map((c) => [c.code, n(c.count)])),
    };
  }
}
