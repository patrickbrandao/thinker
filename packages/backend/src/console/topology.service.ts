import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PENDING_STATUS, type ModelRoute } from 'thinker-shared';
import { ERROR_MESSAGE_STATUSES } from '../analytics/services/query-helpers';
import { getGlobalProxyConfig } from '../common/outbound/outbound-proxy';
import { authKindOf, defaultTargetOf } from '../proxy-servers/proxy-egress.service';
import { defaultAccountBaseUrl } from '../routing/account-base-url';

/** Units of a range (`<n>m`, `<n>h`, `<n>d`): minutes per step and the largest count. */
export const TOPOLOGY_UNITS = {
  m: { minutes: 1, max: 120 },
  h: { minutes: 60, max: 24 },
  d: { minutes: 60 * 24, max: 60 },
} as const;
/**
 * A recent window such as `5m`, `24h` or `7d`, or `live`: only requests still
 * being processed, and those that ended in the last few seconds.
 */
export type TopologyRange = `${number}${keyof typeof TOPOLOGY_UNITS}` | 'live' | 'interval';
/** Bounds of the `interval` range. */
export interface TopologyInterval {
  from: Date;
  to: Date;
}
/** How long a finished request keeps its path lit in `live`. */
const LIVE_LINGER = "interval '3 seconds'";
/** Oldest request `live` still waits on: older pending rows are taken as stale. */
const LIVE_MAX_MINUTES = 60;

/** Bounds of an `interval` range, or undefined unless both are dates and start precedes end. */
export function topologyInterval(from?: string, to?: string): TopologyInterval | undefined {
  const start = from ? new Date(from) : null;
  const end = to ? new Date(to) : null;
  if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return;
  return start < end ? { from: start, to: end } : undefined;
}

/** Minutes of a range, or null when it is malformed or out of bounds. */
export function topologyMinutes(range: string): number | null {
  const match = /^([1-9]\d{0,2})([mhd])$/.exec(range);
  if (!match) return null;
  const unit = TOPOLOGY_UNITS[match[2] as keyof typeof TOPOLOGY_UNITS];
  const count = Number(match[1]);
  return count <= unit.max ? count * unit.minutes : null;
}

export interface Usage {
  requests: number;
  errors: number;
  costUsd: number;
  tokens: number;
  /** Requests of the last minute, whatever the window (sizes the links); in `live`, those in flight. */
  recent: number;
}

/** A client address that called a harness in the window. */
export interface TopologyClient {
  id: string;
  ip: string;
  requests: number;
  errors: number;
  recent: number;
}

export interface TopologyHarness extends Usage {
  id: string;
  name: string;
  displayName: string | null;
  platform: string | null;
}

/** A provider connection (API key, subscription or local server). */
export interface TopologyProvider extends Usage {
  id: string;
  connectionId: string;
  provider: string;
  authType: string;
  /** Display name (custom providers have one; others repeat `provider`). */
  name: string;
  label: string;
  active: boolean;
  /** Runtime of a local server added as a custom provider (lmstudio, ollama, llamacpp). */
  localType: string | null;
}

/**
 * An outbound proxy profile, a proxy server objects are assigned straight to
 * (`serverId`), or the global proxy of the environment (both null).
 */
export interface TopologyProxy extends Usage {
  id: string;
  profileId: string | null;
  serverId: string | null;
  name: string;
}

/** A proxy server a profile sends through (shared by every profile that lists it). */
export interface TopologyServer extends Usage {
  id: string;
  proxyId: string;
  name: string;
  host: string | null;
  port: number | null;
  enabled: boolean;
}

/**
 * Where traffic finally leaves: `internet` behind a proxy, `gateway` (the
 * instance's own internet access: direct connections and a profile's Direct
 * fallback) or `local` (local servers).
 */
export type EgressId = 'internet' | 'gateway' | 'local';

export interface TopologyEgress extends Usage {
  id: EgressId;
}

/** A host the traffic finally reaches (`api.anthropic.com`, `192.168.0.10:11434`), shared by the connections that use it. */
export interface TopologyDestination extends Usage {
  id: string;
  host: string;
}

export type LinkKind = 'client' | 'primary' | 'fallback' | 'usage' | 'egress';

/** A model a harness reaches through a provider link (`via`: virtual model, or "auto"). */
export interface TopologyLinkModel {
  via: string;
  model: string;
  kind: 'primary' | 'fallback' | 'usage';
  requests: number;
}

export interface TopologyLink {
  source: string;
  target: string;
  kind: LinkKind;
  requests: number;
  errors: number;
  costUsd: number;
  /** Requests of the last minute; in `live`, those in flight. */
  recent: number;
  models?: TopologyLinkModel[];
}

export interface Topology {
  range: TopologyRange;
  clients: TopologyClient[];
  harnesses: TopologyHarness[];
  providers: TopologyProvider[];
  proxies: TopologyProxy[];
  servers: TopologyServer[];
  egress: TopologyEgress[];
  destinations: TopologyDestination[];
  links: TopologyLink[];
  /** Positions the user saved on the canvas, by node id. */
  positions: Record<string, { x: number; y: number }>;
}

const CUSTOM_PREFIX = 'custom:';
const zero = (): Usage => ({ requests: 0, errors: 0, costUsd: 0, tokens: 0, recent: 0 });
const add = (target: Usage, u: Usage) => {
  target.requests += u.requests;
  target.errors += u.errors;
  target.costUsd += u.costUsd;
  target.tokens += u.tokens;
  target.recent += u.recent;
};

export const clientNodeId = (ip: string) => `client:${ip}`;

/**
 * The client node an address belongs to. IPv6 clients rotate the last 64 bits
 * (privacy addresses), so every address of one /64 is one client: the key is
 * the /64 prefix ("2804:14c:65a1:4001::/64"). IPv4, IPv4-mapped IPv6 and
 * anything unparsable keep the address itself.
 */
export function clientKey(ip: string): string {
  const bare = (ip.split('%')[0] ?? ip).toLowerCase();
  if (!bare.includes(':') || /^::ffff:\d+\.\d+\.\d+\.\d+$/.test(bare)) return ip;
  const halves = bare.split('::');
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  // An embedded IPv4 tail ("::1.2.3.4") counts as two groups.
  const groups = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (groups < 0 || (halves.length === 1 && head.length !== 8)) return ip;
  const all = [...head, ...Array<string>(groups).fill('0'), ...tail];
  const prefix = all.slice(0, 4);
  if (prefix.length < 4 || !prefix.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return ip;
  return `${prefix.map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
export const harnessNodeId = (agentId: string) => `harness:${agentId}`;
export const connectionNodeId = (id: string) => `connection:${id}`;
export const profileNodeId = (id: string) => `proxy:${id}`;
export const assignedServerNodeId = (id: string) => `proxy:server:${id}`;
export const GLOBAL_PROXY_NODE = 'proxy:global';
export const serverNodeId = (id: string) => `server:${id}`;
export const destinationNodeId = (host: string) => `dest:${host}`;

/** Host (with a non-default port) of a URL, lowercased; null when it does not parse. */
export function urlHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** Link kinds ranked: a link drawn for several reasons takes the strongest. */
const KIND_RANK: Record<LinkKind, number> = {
  primary: 3,
  usage: 2,
  fallback: 1,
  client: 0,
  egress: 0,
};

/** Maximum saved positions per workspace (the canvas sends the moved nodes only). */
export const MAX_POSITIONS = 2_000;

interface RouteRow {
  id: string;
  agent_id: string;
  name: string;
  enabled: boolean;
  override_route: ModelRoute | null;
  fallback_routes: ModelRoute[] | null;
}

interface ConnectionRow {
  id: string;
  provider: string;
  auth_type: string | null;
  label: string;
  is_active: boolean;
  base_url?: string | null;
  region?: string | null;
}

interface UsageRow {
  agent_id: string;
  virtual_model_id: string | null;
  tenant_provider_id: string | null;
  provider: string | null;
  auth_type: string | null;
  model: string | null;
  attempts: number;
  requests: number;
  errors: number;
  recent_attempts: number;
  recent_requests: number;
  cost: string | number | null;
  tokens: string | number | null;
}

/** Attempts of a connection by where they left (`agent_messages.egress`). */
interface EgressRow {
  tenant_provider_id: string | null;
  provider: string | null;
  auth_type: string | null;
  kind: string | null;
  proxy_id: string | null;
  name: string | null;
  attempts: number;
  errors: number;
  recent: number;
  cost: string | number | null;
  failed_hops: number;
}

/**
 * Builds the topology of the active organization as the path a request takes:
 * client address → harness → provider connection → outbound proxy profile →
 * internet (or the local network for local servers). Harnesses link to the
 * connections that serve their virtual models (primary and fallbacks); other
 * routes (auto) show only when they carried traffic in the window. Scoped to
 * one tenant; the playground agent is left out.
 */
@Injectable()
export class TopologyService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async build(
    tenantId: string,
    range: TopologyRange,
    interval?: TopologyInterval,
  ): Promise<Topology> {
    const live = range === 'live';
    const between = range === 'interval' && interval ? interval : null;
    const minutes = live ? LIVE_MAX_MINUTES : (topologyMinutes(range) ?? 24 * 60);
    // Rows of the window, and the ones counted as `recent`. In `live` the window
    // is what is in flight or ended within the linger, and `recent` counts what
    // is still waiting for an answer.
    // In `interval` ($2 the start, $4 the end) a request counts when it started
    // or ended inside the bounds; one that started over an hour earlier is left out.
    const inWindow = (t = '') =>
      between
        ? `${t}timestamp >= $2::timestamptz - interval '1 hour' AND ${t}timestamp <= $4::timestamptz
           AND (${t}timestamp >= $2::timestamptz
                OR ${t}timestamp + make_interval(secs => COALESCE(${t}duration_ms, 0) / 1000.0)
                   >= $2::timestamptz)`
        : live
          ? `${t}timestamp >= now() - make_interval(mins => $2)
           AND (${t}status = '${PENDING_STATUS}'
                OR ${t}timestamp + make_interval(secs => COALESCE(${t}duration_ms, 0) / 1000.0)
                   >= now() - ${LIVE_LINGER})`
          : `${t}timestamp >= now() - make_interval(mins => $2)`;
    const params = between
      ? [
          tenantId,
          between.from.toISOString(),
          [...ERROR_MESSAGE_STATUSES],
          between.to.toISOString(),
        ]
      : [tenantId, minutes, [...ERROR_MESSAGE_STATUSES]];
    const recentOnly = live
      ? `status = '${PENDING_STATUS}'`
      : `timestamp >= now() - interval '1 minute'`;
    const [
      agents,
      virtuals,
      autoRoutes,
      connections,
      customs,
      profiles,
      bindings,
      servers,
      assignments,
      usage,
      egressUsage,
      callers,
      saved,
    ] = await Promise.all([
      this.ds.query(
        `SELECT id, name, display_name, agent_platform
             FROM agents
            WHERE tenant_id = $1 AND deleted_at IS NULL AND is_playground = false
            ORDER BY name`,
        [tenantId],
      ) as Promise<
        Array<{
          id: string;
          name: string;
          display_name: string | null;
          agent_platform: string | null;
        }>
      >,
      this.ds.query(
        `SELECT id, agent_id, name, enabled, override_route, fallback_routes
             FROM virtual_models WHERE tenant_id = $1 ORDER BY sort_order, name`,
        [tenantId],
      ) as Promise<RouteRow[]>,
      // Auto routing (the Default tier), drawn only for harnesses without traffic.
      this.ds.query(
        `SELECT t.agent_id, COALESCE(t.override_route, t.auto_assigned_route) AS override_route,
                  t.fallback_routes
             FROM tier_assignments t JOIN agents a ON a.id = t.agent_id
            WHERE a.tenant_id = $1 AND a.deleted_at IS NULL`,
        [tenantId],
      ) as Promise<Array<Pick<RouteRow, 'agent_id' | 'override_route' | 'fallback_routes'>>>,
      this.ds.query(
        `SELECT id, provider, auth_type, label, is_active, base_url, region
             FROM tenant_providers WHERE tenant_id = $1 ORDER BY provider, priority, label`,
        [tenantId],
      ) as Promise<ConnectionRow[]>,
      this.ds.query(
        `SELECT id, name, local_type, base_url FROM custom_providers WHERE tenant_id = $1`,
        [tenantId],
      ) as Promise<
        Array<{ id: string; name: string; local_type: string | null; base_url: string | null }>
      >,
      this.ds.query(
        `SELECT p.id, p.name,
                  COALESCE(bool_or(b.proxy_id IS NOT NULL), false) AS has_proxy,
                  COALESCE(bool_or(b.target_id IS NOT NULL AND b.proxy_id IS NULL), false)
                    AS has_direct
             FROM proxy_profiles p
             LEFT JOIN proxy_bindings b ON b.tenant_id = p.tenant_id
                  AND b.target_type = 'profile' AND b.target_id = p.id
            WHERE p.tenant_id = $1
            GROUP BY p.id, p.name`,
        [tenantId],
      ) as Promise<Array<{ id: string; name: string; has_proxy: boolean; has_direct: boolean }>>,
      this.ds.query(
        `SELECT target_id AS profile_id, proxy_id FROM proxy_bindings
            WHERE tenant_id = $1 AND target_type = 'profile' AND proxy_id IS NOT NULL
            ORDER BY target_id, position`,
        [tenantId],
      ) as Promise<Array<{ profile_id: string; proxy_id: string }>>,
      this.ds.query(
        `SELECT id, name, host, port, enabled FROM proxy_servers WHERE tenant_id = $1`,
        [tenantId],
      ) as Promise<
        Array<{ id: string; name: string; host: string; port: number; enabled: boolean }>
      >,
      this.ds.query(
        `SELECT target_type, target_id, mode, profile_id, proxy_id FROM proxy_assignments
            WHERE tenant_id = $1 AND target_type IN ('provider', 'connection')`,
        [tenantId],
      ) as Promise<
        Array<{
          target_type: string;
          target_id: string;
          mode: string;
          profile_id: string | null;
          proxy_id: string | null;
        }>
      >,
      this.ds.query(
        `SELECT agent_id, virtual_model_id, tenant_provider_id, provider, auth_type, model,
                  count(*)::int AS attempts,
                  count(*) FILTER (WHERE superseded = false)::int AS requests,
                  count(*) FILTER (WHERE status = ANY($3))::int AS errors,
                  count(*) FILTER (WHERE ${recentOnly})::int AS recent_attempts,
                  count(*) FILTER (WHERE ${recentOnly} AND superseded = false)::int
                    AS recent_requests,
                  COALESCE(sum(cost_usd), 0) AS cost,
                  COALESCE(sum(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0)), 0) AS tokens
             FROM agent_messages
            WHERE tenant_id = $1 AND agent_id IS NOT NULL
              AND ${inWindow()}
            GROUP BY agent_id, virtual_model_id, tenant_provider_id, provider, auth_type, model`,
        params,
      ) as Promise<UsageRow[]>,
      // Where each attempt left: a proxy server, a profile's Direct item or the
      // global proxy. Failed hops (a proxy refused, fell to the next) count apart.
      this.ds.query(
        `SELECT tenant_provider_id, provider, auth_type,
                  egress->>'kind' AS kind, egress->>'proxy_id' AS proxy_id,
                  max(egress->>'name') AS name,
                  count(*)::int AS attempts,
                  count(*) FILTER (WHERE status = ANY($3))::int AS errors,
                  count(*) FILTER (WHERE ${recentOnly})::int AS recent,
                  COALESCE(sum(cost_usd), 0) AS cost,
                  0 AS failed_hops
             FROM agent_messages
            WHERE tenant_id = $1 AND agent_id IS NOT NULL AND egress IS NOT NULL
              AND ${inWindow()}
            GROUP BY tenant_provider_id, provider, auth_type, egress->>'kind', egress->>'proxy_id'
           UNION ALL
           SELECT m.tenant_provider_id, m.provider, m.auth_type, 'proxy', h->>'proxy_id',
                  max(h->>'name'), 0, 0, 0, 0, count(*)::int
             FROM agent_messages m, jsonb_array_elements(m.egress_hops) h
            WHERE m.tenant_id = $1 AND m.agent_id IS NOT NULL
              AND jsonb_typeof(m.egress_hops) = 'array'
              AND ${inWindow('m.')}
              AND h->>'kind' = 'proxy' AND h->>'proxy_id' IS NOT NULL
              AND h->>'result' NOT IN ('ok', 'skipped_disabled')
            GROUP BY m.tenant_provider_id, m.provider, m.auth_type, h->>'proxy_id'`,
        params,
      ) as Promise<EgressRow[]>,
      // The proxy stamps the client address into caller_attribution (JSON text).
      // In `live` it comes from the Request, written pending at ingress, so the
      // client's line lights up before any provider is called.
      this.ds.query(
        live
          ? `SELECT agent_id, ip, max(timestamp) AS last_at,
                    count(*)::int AS requests,
                    count(*) FILTER (WHERE status = ANY($3))::int AS errors,
                    count(*) FILTER (WHERE ${recentOnly})::int AS recent
               FROM (SELECT agent_id, status, timestamp, duration_ms,
                            substring(caller_attribution::text from '"clientIp":"([^"]+)"') AS ip
                       FROM requests
                      WHERE tenant_id = $1 AND agent_id IS NOT NULL AND ${inWindow()}) m
              WHERE ip IS NOT NULL
              GROUP BY agent_id, ip`
          : `SELECT agent_id, ip, max(timestamp) AS last_at,
                  count(*) FILTER (WHERE superseded = false)::int AS requests,
                  count(*) FILTER (WHERE status = ANY($3) AND superseded = false)::int AS errors,
                  count(*) FILTER (WHERE ${recentOnly} AND superseded = false)::int AS recent
             FROM (SELECT agent_id, superseded, status, timestamp,
                          substring(caller_attribution from '"clientIp":"([^"]+)"') AS ip
                     FROM agent_messages
                    WHERE tenant_id = $1 AND agent_id IS NOT NULL
                      AND ${inWindow()}) m
            WHERE ip IS NOT NULL
            GROUP BY agent_id, ip`,
        params,
      ) as Promise<
        Array<{
          agent_id: string;
          ip: string;
          last_at: Date | string | null;
          requests: number;
          errors: number;
          recent: number;
        }>
      >,
      this.ds.query(`SELECT node_id, x, y FROM topology_positions WHERE tenant_id = $1`, [
        tenantId,
      ]) as Promise<Array<{ node_id: string; x: number; y: number }>>,
    ]);

    const customById = new Map(customs.map((c) => [`${CUSTOM_PREFIX}${c.id}`.toLowerCase(), c]));
    const harnesses = new Map<string, TopologyHarness>();
    for (const a of agents) {
      harnesses.set(harnessNodeId(a.id), {
        id: harnessNodeId(a.id),
        name: a.name,
        displayName: a.display_name,
        platform: a.agent_platform,
        ...zero(),
      });
    }
    const virtualNames = new Map(virtuals.map((v) => [v.id, v.name]));

    const providers = new Map<string, TopologyProvider>();
    for (const c of connections) {
      providers.set(connectionNodeId(c.id), {
        id: connectionNodeId(c.id),
        connectionId: c.id,
        provider: c.provider,
        authType: c.auth_type ?? 'api_key',
        name: customById.get(c.provider.toLowerCase())?.name ?? c.provider,
        label: c.label,
        active: c.is_active,
        localType: customById.get(c.provider.toLowerCase())?.local_type ?? null,
        ...zero(),
      });
    }
    const sameProvider = (p: TopologyProvider, provider: string, authType: string | null) =>
      p.provider.toLowerCase() === provider.toLowerCase() && p.authType === (authType ?? 'api_key');
    /** Connections a configured route can use: the pinned one, else every active one. */
    const connectionsOf = (route: ModelRoute): TopologyProvider[] => {
      const all = [...providers.values()].filter((p) =>
        sameProvider(p, route.provider, route.authType),
      );
      if (route.keyLabel) {
        const pinned = all.filter((p) => p.label === route.keyLabel);
        if (pinned.length) return pinned;
      }
      const active = all.filter((p) => p.active);
      return active.length ? active : all;
    };

    const links = new Map<string, TopologyLink>();
    const link = (source: string, target: string, kind: LinkKind): TopologyLink => {
      const key = `${source}>${target}`;
      let edge = links.get(key);
      if (!edge) {
        edge = { source, target, kind, requests: 0, errors: 0, costUsd: 0, recent: 0 };
        links.set(key, edge);
      } else if (KIND_RANK[kind] > KIND_RANK[edge.kind]) {
        edge.kind = kind;
      }
      return edge;
    };
    const addModel = (
      edge: TopologyLink,
      via: string,
      model: string,
      kind: TopologyLinkModel['kind'],
      requests = 0,
    ) => {
      edge.models ??= [];
      const known = edge.models.find((m) => m.via === via && m.model === model);
      if (known) {
        known.requests += requests;
        if (KIND_RANK[kind] > KIND_RANK[known.kind]) known.kind = kind;
      } else {
        edge.models.push({ via, model, kind, requests });
      }
    };

    // Configured routes: primary and fallbacks to every connection that can serve them.
    const addRoutes = (
      harnessId: string,
      via: string,
      row: Pick<RouteRow, 'override_route' | 'fallback_routes'>,
    ) => {
      const routes: Array<[ModelRoute, 'primary' | 'fallback']> = [
        ...(row.override_route ? [[row.override_route, 'primary'] as [ModelRoute, 'primary']] : []),
        ...(row.fallback_routes ?? []).map((r) => [r, 'fallback'] as [ModelRoute, 'fallback']),
      ];
      for (const [route, kind] of routes) {
        if (!route?.provider || !route.model) continue;
        for (const p of connectionsOf(route)) {
          addModel(link(harnessId, p.id, kind), via, route.model, kind);
        }
      }
    };
    for (const v of virtuals) {
      const harnessId = harnessNodeId(v.agent_id);
      if (harnesses.has(harnessId) && v.enabled) addRoutes(harnessId, v.name, v);
    }

    // Traffic of the window; a row without a connection falls on the first match.
    const providerOf = (row: Pick<UsageRow, 'tenant_provider_id' | 'provider' | 'auth_type'>) =>
      row.provider
        ? ((row.tenant_provider_id
            ? providers.get(connectionNodeId(row.tenant_provider_id))
            : null) ??
          connectionsOf({
            provider: row.provider,
            authType: row.auth_type,
            model: '',
          } as ModelRoute)[0])
        : undefined;
    for (const row of usage) {
      const harness = harnesses.get(harnessNodeId(row.agent_id));
      if (!harness) continue;
      const u: Usage = {
        requests: row.requests,
        errors: row.errors,
        costUsd: Number(row.cost) || 0,
        tokens: Number(row.tokens) || 0,
        recent: row.recent_requests,
      };
      add(harness, u);
      const provider = providerOf(row);
      if (!provider) continue;
      add(provider, { ...u, requests: row.attempts, recent: row.recent_attempts });
      const edge = link(harness.id, provider.id, 'usage');
      edge.requests += row.attempts;
      edge.recent += row.recent_attempts;
      edge.errors += row.errors;
      edge.costUsd += u.costUsd;
      const via = (row.virtual_model_id && virtualNames.get(row.virtual_model_id)) || 'auto';
      if (row.model) addModel(edge, via, row.model, 'usage', row.attempts);
    }

    // A harness without traffic shows its auto routes, so it is never left unlinked.
    for (const row of autoRoutes) {
      const harness = harnesses.get(harnessNodeId(row.agent_id));
      if (harness && harness.requests === 0) addRoutes(harness.id, 'auto', row);
    }

    // Client addresses, each linked to the harnesses it called. The IPv6
    // addresses of one /64 are one client, shown by its most recent address.
    const clients = new Map<string, TopologyClient>();
    const clientSeen = new Map<string, number>();
    for (const row of callers) {
      if (!harnesses.has(harnessNodeId(row.agent_id))) continue;
      const id = clientNodeId(clientKey(row.ip));
      const client = clients.get(id) ?? { id, ip: row.ip, requests: 0, errors: 0, recent: 0 };
      const seen = row.last_at ? new Date(row.last_at).getTime() : 0;
      if (seen >= (clientSeen.get(id) ?? -1)) {
        client.ip = row.ip;
        clientSeen.set(id, seen);
      }
      client.requests += row.requests;
      client.errors += row.errors;
      client.recent += row.recent;
      clients.set(id, client);
      const edge = link(id, harnessNodeId(row.agent_id), 'client');
      edge.requests += row.requests;
      edge.errors += row.errors;
      edge.recent += row.recent;
    }

    // Only connections a harness reaches stay; each one leads to its egress.
    const reached = new Set([...links.values()].map((l) => l.target));
    const providerList = [...providers.values()].filter((p) => reached.has(p.id));

    const assigned = new Map(assignments.map((a) => [`${a.target_type}:${a.target_id}`, a]));
    const profileById = new Map(profiles.map((p) => [p.id, p]));
    const globalProxy = getGlobalProxyConfig() !== null;
    const egress = new Map<string, TopologyEgress>();
    const flow = (source: string, target: string, from: Usage) => {
      const edge = link(source, target, 'egress');
      edge.requests += from.requests;
      edge.errors += from.errors;
      edge.costUsd += from.costUsd;
      edge.recent += from.recent;
    };
    const reach = (id: EgressId, from: Usage) => {
      const node = egress.get(id) ?? { id, ...zero() };
      add(node, from);
      egress.set(id, node);
    };

    // Where each connection's attempts left: `direct` or `server:<id>`.
    const leftBy = new Map<string, Map<string, Usage>>();
    const serverNames = new Map<string, string>();
    /** Failed hops per server: they mark the server, never its way to the internet. */
    const hopErrors = new Map<string, number>();
    for (const row of egressUsage) {
      const provider = providerOf(row);
      if (!provider) continue;
      const key =
        row.kind === 'direct'
          ? 'direct'
          : row.kind === 'proxy' && row.proxy_id
            ? serverNodeId(row.proxy_id)
            : null;
      if (!key) continue;
      if (row.proxy_id && row.name) serverNames.set(row.proxy_id, row.name);
      if (row.failed_hops > 0) hopErrors.set(key, (hopErrors.get(key) ?? 0) + row.failed_hops);
      const split = leftBy.get(provider.id) ?? new Map<string, Usage>();
      const u = split.get(key) ?? zero();
      add(u, {
        requests: row.attempts,
        errors: row.errors + row.failed_hops,
        costUsd: Number(row.cost) || 0,
        tokens: 0,
        recent: row.recent,
      });
      split.set(key, u);
      leftBy.set(provider.id, split);
    }

    // The host each connection finally reaches: its own base URL, the custom
    // provider's, else the provider's built-in (region-aware) endpoint.
    const connectionById = new Map(connections.map((c) => [connectionNodeId(c.id), c]));
    const destinations = new Map<string, TopologyDestination>();
    const toDestination = (from: EgressId, p: TopologyProvider, u: Usage) => {
      const c = connectionById.get(p.id);
      const custom = customById.get(p.provider.toLowerCase());
      const host = urlHost(
        c?.base_url ||
          (custom ? custom.base_url : defaultAccountBaseUrl(p.provider, p.authType, c?.region)),
      );
      if (!host) return;
      const id = destinationNodeId(host);
      const node = destinations.get(id) ?? { id, host, ...zero() };
      add(node, u);
      destinations.set(id, node);
      flow(from, id, u);
    };

    const proxies = new Map<string, TopologyProxy>();
    const proxySplit = new Map<string, Map<string, Usage>>();
    for (const p of providerList) {
      const kind = authKindOf(p.authType);
      const localType = customById.get(p.provider.toLowerCase())?.local_type ?? null;
      const target = defaultTargetOf(kind, p.provider, localType);
      const assignment =
        assigned.get(`connection:${p.connectionId}`) ?? assigned.get(`provider:${target}`);
      const profile =
        assignment?.mode === 'profile' && assignment.profile_id
          ? profileById.get(assignment.profile_id)
          : undefined;
      // An empty profile and "global" both fall back to the global proxy, which
      // local servers never use.
      const hasItems = !!profile && (profile.has_proxy || profile.has_direct);
      const serverId = assignment?.mode === 'proxy' ? assignment.proxy_id : null;
      const proxyId = hasItems
        ? profileNodeId(profile.id)
        : serverId
          ? assignedServerNodeId(serverId)
          : assignment?.mode !== 'direct' && globalProxy && kind !== 'local'
            ? GLOBAL_PROXY_NODE
            : null;
      const end = kind === 'local' ? 'local' : 'gateway';
      if (!proxyId) {
        flow(p.id, end, p);
        reach(end, p);
        toDestination(end, p, p);
        continue;
      }
      // Through a proxy, attempts recorded as Direct left by the gateway; the rest by the internet.
      const direct = hasItems ? leftBy.get(p.id)?.get('direct') : undefined;
      if (direct && direct.requests > 0) toDestination('gateway', p, direct);
      const viaProxy: Usage = { ...p, tokens: 0 };
      if (direct) {
        viaProxy.requests = Math.max(0, viaProxy.requests - direct.requests);
        viaProxy.errors = Math.max(0, viaProxy.errors - direct.errors);
        viaProxy.costUsd = Math.max(0, viaProxy.costUsd - direct.costUsd);
        viaProxy.recent = Math.max(0, viaProxy.recent - direct.recent);
      }
      if (viaProxy.requests > 0 || !direct) toDestination('internet', p, viaProxy);
      const proxy = proxies.get(proxyId) ?? {
        id: proxyId,
        profileId: hasItems ? profile.id : null,
        serverId,
        name: hasItems
          ? profile.name
          : serverId
            ? (servers.find((s) => s.id === serverId)?.name ?? serverId)
            : 'Global',
        ...zero(),
      };
      add(proxy, p);
      proxies.set(proxyId, proxy);
      const split = proxySplit.get(proxyId) ?? new Map<string, Usage>();
      for (const [key, u] of leftBy.get(p.id) ?? []) {
        const total = split.get(key) ?? zero();
        add(total, u);
        split.set(key, total);
      }
      proxySplit.set(proxyId, split);
      flow(p.id, proxyId, p);
    }

    // A profile links to every proxy server of its chain, each server to the
    // internet, and to the gateway when the chain has a Direct item. The split
    // comes from where each attempt left (`agent_messages.egress`); attempts
    // without that record fall on the first enabled server.
    const serverById = new Map(servers.map((s) => [serverNodeId(s.id), s]));
    const serverNodes = new Map<string, TopologyServer>();
    const server = (id: string): TopologyServer => {
      let node = serverNodes.get(id);
      if (!node) {
        const row = serverById.get(id);
        const proxyId = id.slice('server:'.length);
        node = {
          id,
          proxyId,
          name: row?.name ?? serverNames.get(proxyId) ?? proxyId,
          host: row?.host ?? null,
          port: row?.port ?? null,
          enabled: row?.enabled ?? false,
          ...zero(),
        };
        serverNodes.set(id, node);
      }
      return node;
    };
    const boundTo = new Map<string, string[]>();
    for (const b of bindings) {
      boundTo.set(b.profile_id, [...(boundTo.get(b.profile_id) ?? []), serverNodeId(b.proxy_id)]);
    }
    const passed = new Map<string, Usage>();
    for (const proxy of proxies.values()) {
      const profile = proxy.profileId ? profileById.get(proxy.profileId) : undefined;
      if (!profile) {
        flow(proxy.id, 'internet', proxy);
        reach('internet', proxy);
        continue;
      }
      const split = proxySplit.get(proxy.id) ?? new Map<string, Usage>();
      const direct = split.get('direct') ?? zero();
      const bound = boundTo.get(profile.id) ?? [];
      const ids = [...new Set([...bound, ...[...split.keys()].filter((k) => k !== 'direct')])];
      const rest: Usage = { ...proxy, tokens: 0 };
      for (const u of split.values()) {
        rest.requests -= u.requests;
        rest.errors -= u.errors;
        rest.costUsd -= u.costUsd;
        rest.recent -= u.recent;
      }
      const first = bound.find((id) => serverById.get(id)?.enabled) ?? bound[0];
      if (rest.requests > 0) {
        const into = first ? (split.get(first) ?? zero()) : null;
        const extra = {
          requests: rest.requests,
          errors: Math.max(0, rest.errors),
          costUsd: Math.max(0, rest.costUsd),
          tokens: 0,
          recent: Math.max(0, rest.recent),
        };
        if (into && first) {
          add(into, extra);
          split.set(first, into);
          if (!ids.includes(first)) ids.push(first);
        } else {
          flow(proxy.id, 'internet', extra);
          reach('internet', extra);
        }
      }
      for (const id of ids) {
        const u = split.get(id) ?? zero();
        add(server(id), u);
        flow(proxy.id, id, u);
        const through = passed.get(id) ?? zero();
        add(through, u);
        passed.set(id, through);
      }
      if (profile.has_direct || direct.requests > 0) {
        flow(proxy.id, 'gateway', direct);
        reach('gateway', direct);
      }
    }
    for (const node of serverNodes.values()) {
      const through = passed.get(node.id) ?? zero();
      const u = { ...through, errors: Math.max(0, through.errors - (hopErrors.get(node.id) ?? 0)) };
      flow(node.id, 'internet', u);
      reach('internet', u);
    }

    return {
      range,
      clients: [...clients.values()].sort((a, b) => b.requests - a.requests),
      harnesses: [...harnesses.values()],
      providers: providerList,
      proxies: [...proxies.values()].sort((a, b) => a.name.localeCompare(b.name)),
      servers: [...serverNodes.values()].sort((a, b) => a.name.localeCompare(b.name)),
      egress: [...egress.values()],
      destinations: [...destinations.values()].sort((a, b) => a.host.localeCompare(b.host)),
      links: [...links.values()],
      positions: Object.fromEntries(saved.map((r) => [r.node_id, { x: r.x, y: r.y }])),
    };
  }

  /** Saves the positions of moved nodes (upsert). */
  async savePositions(
    tenantId: string,
    positions: Array<{ id: string; x: number; y: number }>,
  ): Promise<void> {
    const valid = positions
      .filter(
        (p) =>
          typeof p?.id === 'string' &&
          p.id.length > 0 &&
          p.id.length <= 300 &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.y),
      )
      .slice(0, MAX_POSITIONS);
    if (valid.length === 0) return;
    await this.ds.query(
      `INSERT INTO topology_positions (tenant_id, node_id, x, y, updated_at)
       SELECT $1, p.id, p.x, p.y, now()
         FROM jsonb_to_recordset($2::jsonb) AS p(id varchar, x integer, y integer)
       ON CONFLICT (tenant_id, node_id) DO UPDATE SET x = EXCLUDED.x, y = EXCLUDED.y,
         updated_at = now()`,
      [
        tenantId,
        JSON.stringify(valid.map((p) => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y) }))),
      ],
    );
  }

  /** Drops every saved position, so the canvas goes back to the column layout. */
  async resetPositions(tenantId: string): Promise<void> {
    await this.ds.query(`DELETE FROM topology_positions WHERE tenant_id = $1`, [tenantId]);
  }
}
