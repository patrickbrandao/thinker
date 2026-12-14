import { createElement } from 'react';
import {
  Bot,
  BrainCircuit,
  Cloud,
  CpuAi,
  CreditCard,
  GlobeLock,
  HandPlatter,
  HardDrive,
  House,
  KeyRound,
  Plug,
  Server,
  Waypoints,
} from 'lucide-react';
import { platformIcon } from 'thinker-shared';
import type { FlowEdge, FlowListItem, FlowNode, Graph } from '../components/flow/types.js';
import type { FlowLegendItem } from '../components/flow/FlowCanvas.jsx';
import { columnLayout } from '../components/flow/layout.js';
import { ThemedIcon } from '../components/setup-ui.jsx';
import { providerIcon } from '../components/ProviderIcon.jsx';
import type { Topology, TopologyLink } from '../services/api/console.js';
import { formatCost, formatNumber } from '../services/formatters.js';
import { PROVIDERS } from '../services/providers.js';
import { t, tMaybe } from '../i18n/index.js';

const ICON = 40;
const COLUMN = {
  client: 0,
  harness: 1,
  connection: 2,
  proxy: 3,
  server: 4,
  egress: 5,
  destination: 6,
} as const;
const EGRESS_ICON = { internet: Cloud, gateway: GlobeLock, local: House } as const;
/** Kind of provider connection, with the sidebar icon of its page. */
const AUTH_ICON: Record<string, typeof Bot> = {
  local: HardDrive,
  api_key: KeyRound,
  subscription: CreditCard,
};
/** Vertical room of a step node (box + name + subtitle) and of a one-line source. */
const STEP_HEIGHT = 144;
/** A list node: icon and paddings, one row of four dots at a time, then the names below. */
const LIST_BASE = 56;
const LIST_ROW = 18;
const LIST_PER_ROW = 4;
const LIST_NAMES = 76;
const SOURCE_LINE = 18;
const SOURCE_GAP = 40;

export function topologyLegend(): FlowLegendItem[] {
  return [
    { id: 'route', label: t('shell.flow.links.route') },
    { id: 'fallback', label: t('shell.flow.links.fallback'), dashed: true },
    { id: 'error', label: t('shell.flow.links.error'), error: true },
    { id: 'idle', label: t('shell.flow.links.idle'), idle: true },
  ];
}

const lucide = (icon: typeof Bot) => createElement(icon, { size: ICON, strokeWidth: 1.5 });

/** IPv4-mapped addresses show as IPv4; a zone id is dropped. */
function plainIp(ip: string): string {
  const bare = ip.split('%')[0] ?? ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(bare);
  return mapped?.[1] ?? bare;
}

/** Eight 4-digit groups: no zero compression, leading zeros kept. */
export function expandIpv6(ip: string): string[] | null {
  let text = ip.toLowerCase();
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) {
    const [a = 0, b = 0, c = 0, d = 0] = v4.slice(1).map(Number);
    text = `${text.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array<string>(Math.max(0, fill)).fill('0'), ...tail];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, '0'));
}

/** Text lines of a client node: IPv6 in two lines of four groups, IPv4 on one line. */
export function ipLines(ip: string): string[] {
  const plain = plainIp(ip);
  if (!plain.includes(':')) return [plain];
  const groups = expandIpv6(plain);
  if (!groups) return [plain];
  return [groups.slice(0, 4).join(':'), groups.slice(4).join(':')];
}

function usageTooltip(
  title: string,
  u: { requests: number; errors: number; costUsd?: number; tokens?: number },
  extra: Array<string | null | undefined> = [],
): string {
  const lines = [title, ...extra.filter(Boolean)];
  if (u.requests > 0) {
    lines.push(t('shell.flow.metrics.requests', formatNumber(u.requests)));
    if (u.errors > 0) lines.push(t('shell.flow.metrics.errors', formatNumber(u.errors)));
    if (u.tokens) lines.push(t('shell.flow.metrics.tokens', formatNumber(u.tokens)));
    if (u.costUsd) lines.push(formatCost(u.costUsd) ?? '');
  } else {
    lines.push(t('shell.flow.metrics.idle'));
  }
  return lines.filter(Boolean).join('\n');
}

/** An edge turns red when half or more of its requests failed. */
const failing = (u: { requests: number; errors: number }) =>
  u.requests > 0 && u.errors * 2 >= u.requests;

/** Node border: red with any error in the window, blue with traffic, plain when idle. */
const nodeState = (u: { requests: number; errors: number }) =>
  u.errors > 0 ? 'error' : u.requests > 0 ? 'active' : 'idle';

/** Stroke width of a link: the base for the quietest one, up to 4x for the busiest. */
const BASE_WIDTH = 1.6;
export function linkWidths(recent: number[]): (value: number) => number {
  const min = Math.min(...recent);
  const max = Math.max(...recent);
  if (!(max > min)) return () => BASE_WIDTH;
  return (value) => BASE_WIDTH * (1 + (3 * (value - min)) / (max - min));
}

const harnessHref = (name: string) => `/harnesses/${encodeURIComponent(name)}`;

const providerName = (provider: string, fallback: string) =>
  PROVIDERS.find((p) => p.id === provider.toLowerCase())?.name ?? fallback;

/** Provider types present in the topology, as select options sorted by label. */
export function topologyProviderTypes(data: Topology): Array<{ value: string; label: string }> {
  const seen = new Map<string, string>();
  for (const p of data.providers) {
    const key = p.provider.toLowerCase();
    if (!seen.has(key)) seen.set(key, providerName(p.provider, p.name));
  }
  return [...seen]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Narrows the topology to one harness and/or one provider type (empty: all).
 * Keeps the chosen harnesses, the clients calling them, their connections of
 * the chosen type and everything downstream of those connections.
 */
export function filterTopology(
  data: Topology,
  filter: { harness?: string; provider?: string },
): Topology {
  if (!filter.harness && !filter.provider) return data;
  const harnessIds = new Set(data.harnesses.map((h) => h.id));
  const providerIds = new Set(
    data.providers
      .filter((p) => !filter.provider || p.provider.toLowerCase() === filter.provider)
      .map((p) => p.id),
  );
  const allProviders = new Set(data.providers.map((p) => p.id));
  let harnesses = data.harnesses.filter((h) => !filter.harness || h.id === filter.harness);
  if (filter.provider) {
    const linked = new Set(
      data.links
        .filter((l) => providerIds.has(l.target) && harnessIds.has(l.source))
        .map((l) => l.source),
    );
    harnesses = harnesses.filter((h) => linked.has(h.id));
  }
  const keep = new Set(harnesses.map((h) => h.id));
  // Clients of the kept harnesses.
  for (const l of data.links)
    if (keep.has(l.target) && !harnessIds.has(l.source)) keep.add(l.source);
  // Connections of the kept harnesses (of the chosen type), then downstream.
  const queue: string[] = [];
  for (const l of data.links) {
    if (
      harnessIds.has(l.source) &&
      keep.has(l.source) &&
      providerIds.has(l.target) &&
      !keep.has(l.target)
    ) {
      keep.add(l.target);
      queue.push(l.target);
    }
  }
  while (queue.length) {
    const id = queue.shift()!;
    for (const l of data.links) {
      if (
        l.source !== id ||
        keep.has(l.target) ||
        harnessIds.has(l.target) ||
        allProviders.has(l.target)
      )
        continue;
      keep.add(l.target);
      queue.push(l.target);
    }
  }
  const only = <T extends { id: string }>(list: T[] | undefined) =>
    list?.filter((n) => keep.has(n.id));
  return {
    ...data,
    clients: only(data.clients)!,
    harnesses: only(data.harnesses)!,
    providers: only(data.providers)!,
    proxies: only(data.proxies)!,
    servers: only(data.servers)!,
    egress: only(data.egress)!,
    destinations: only(data.destinations),
    links: data.links.filter((l) => keep.has(l.source) && keep.has(l.target)),
  };
}

function linkTooltip(l: TopologyLink): string | undefined {
  const lines: string[] = [];
  for (const m of [...(l.models ?? [])].sort((a, b) => b.requests - a.requests)) {
    const tag = m.kind === 'fallback' ? ` (${t('shell.flow.links.fallback').toLowerCase()})` : '';
    const count = m.requests > 0 ? ` · ${formatNumber(m.requests)}` : '';
    lines.push(`${m.via} → ${m.model}${tag}${count}`);
  }
  if (l.requests > 0) {
    lines.push(t('shell.flow.metrics.requests', formatNumber(l.requests)));
    if (l.errors > 0) lines.push(t('shell.flow.metrics.errors', formatNumber(l.errors)));
    if (l.costUsd > 0) lines.push(formatCost(l.costUsd) ?? '');
  }
  if (l.recent > 0) lines.push(t('shell.flow.metrics.lastMinute', formatNumber(l.recent)));
  return lines.length ? lines.filter(Boolean).join('\n') : undefined;
}

/**
 * Turns the topology API payload into a laid-out flow graph, one column per
 * kind: client address → harness → provider connection → proxy profile →
 * proxy server → internet, local gateway or local network (drawn round) →
 * destination host. Saved positions win over the column layout.
 * With `activeOnly`, nodes and links without traffic in the window are left
 * out. With `live` (data of the `live` range), a link is lit while a request on
 * it is in flight or just ended, and counts the requests still waiting for an
 * answer (`recent`).
 */
export function buildTopologyGraph(
  data: Topology,
  options: { activeOnly?: boolean; live?: boolean } = {},
): Graph {
  const { links, members } = collapseServers(
    data,
    options.activeOnly ? data.links.filter((l) => l.requests > 0) : data.links,
  );
  const used = new Set(links.flatMap((l) => [l.source, l.target]));
  const keep = (id: string) => !options.activeOnly || used.has(id);
  const targets = new Set(links.map((l) => l.target));
  const sources = new Set(links.map((l) => l.source));
  const columns = new Map<string, number>();

  const nodes: FlowNode[] = [];
  const push = (node: Omit<FlowNode, 'position'>, column: number) => {
    columns.set(node.id, column);
    nodes.push({
      ...node,
      position: { x: 0, y: 0 },
      data: { ...node.data, inbound: targets.has(node.id), outbound: sources.has(node.id) },
    });
  };

  for (const c of data.clients) {
    if (!keep(c.id)) continue;
    push(
      {
        id: c.id,
        type: 'source',
        data: {
          kind: 'source',
          icon: createElement(Bot, { size: 22, strokeWidth: 1.6 }),
          title: c.ip,
          lines: ipLines(c.ip),
          dense: plainIp(c.ip).includes(':'),
          tooltip: usageTooltip(plainIp(c.ip), c),
          state: nodeState(c),
        },
      },
      COLUMN.client,
    );
  }
  for (const h of data.harnesses) {
    if (!keep(h.id)) continue;
    const icon = platformIcon(h.platform, null);
    push(
      {
        id: h.id,
        type: 'node',
        data: {
          kind: 'node',
          icon: icon ? createElement(ThemedIcon, { src: icon, size: ICON }) : lucide(BrainCircuit),
          title: h.displayName || h.name,
          tooltip: usageTooltip(h.displayName || h.name, h, [h.platform]),
          state: nodeState(h),
          href: harnessHref(h.name),
        },
      },
      COLUMN.harness,
    );
  }
  for (const p of data.providers) {
    if (!keep(p.id)) continue;
    const name = providerName(p.provider, p.name);
    const auth = tMaybe(`shell.flow.auth.${p.authType}`) ?? p.authType;
    const authIcon = AUTH_ICON[p.authType];
    push(
      {
        id: p.id,
        type: 'node',
        data: {
          kind: 'node',
          // A local server added as a custom provider shows its runtime's icon.
          icon:
            providerIcon((p.localType ?? p.provider).toLowerCase(), ICON) ??
            lucide(p.authType === 'local' || p.localType ? Server : Plug),
          badge: authIcon ? createElement(authIcon, { size: 14, strokeWidth: 2 }) : undefined,
          badgeLabel: auth,
          title: name,
          subtitle: p.label,
          tooltip: usageTooltip(`${name} · ${p.label}`, p, [
            auth,
            p.active ? null : t('shell.flow.disabled'),
          ]),
          state: nodeState(p),
          href: `/providers/connections/${encodeURIComponent(p.connectionId)}`,
        },
      },
      COLUMN.connection,
    );
  }
  for (const proxy of data.proxies) {
    if (!keep(proxy.id)) continue;
    const name = proxy.profileId || proxy.serverId ? proxy.name : t('shell.flow.globalProxy');
    const title = t(proxy.serverId ? 'shell.flow.proxyServer' : 'shell.flow.proxy');
    const items = members.get(proxy.id);
    push(
      {
        id: proxy.id,
        type: items ? 'list' : 'node',
        data: {
          kind: items ? 'list' : 'node',
          icon: items
            ? createElement(Waypoints, { size: 24, strokeWidth: 1.5 })
            : lucide(proxy.serverId ? HandPlatter : Waypoints),
          items,
          title,
          subtitle: name,
          tooltip: usageTooltip(`${title} · ${name}`, proxy),
          state: nodeState(proxy),
          href: '/proxy-servers',
        },
      },
      COLUMN.proxy,
    );
  }
  for (const server of data.servers ?? []) {
    if (!keep(server.id) || collapsed(members, server.id)) continue;
    const address = server.host ? `${server.host}:${server.port ?? ''}` : null;
    push(
      {
        id: server.id,
        type: 'node',
        data: {
          kind: 'node',
          icon: lucide(HandPlatter),
          title: server.name,
          subtitle: address,
          tooltip: usageTooltip(`${t('shell.flow.proxyServer')} · ${server.name}`, server, [
            address,
            server.enabled ? null : t('shell.flow.disabled'),
          ]),
          state: nodeState(server),
          href: '/proxy-servers',
        },
      },
      COLUMN.server,
    );
  }
  for (const end of data.egress) {
    if (!keep(end.id)) continue;
    const title = t(`shell.flow.egress.${end.id}`);
    const subtitle =
      end.id === 'internet'
        ? t('shell.flow.viaProxy')
        : end.id === 'gateway'
          ? t('shell.flow.viaGateway')
          : undefined;
    push(
      {
        id: end.id,
        type: 'node',
        data: {
          kind: 'node',
          icon: lucide(EGRESS_ICON[end.id]),
          title,
          subtitle,
          round: true,
          tooltip: usageTooltip(subtitle ? `${title} · ${subtitle}` : title, end),
          state: nodeState(end),
        },
      },
      COLUMN.egress,
    );
  }
  for (const dest of data.destinations ?? []) {
    if (!keep(dest.id)) continue;
    push(
      {
        id: dest.id,
        type: 'node',
        data: {
          kind: 'node',
          icon: lucide(CpuAi),
          title: dest.host,
          sink: true,
          subtitle: t('shell.flow.destination'),
          tooltip: usageTooltip(`${t('shell.flow.destination')} · ${dest.host}`, dest),
          state: nodeState(dest),
        },
      },
      COLUMN.destination,
    );
  }

  const ids = new Set(nodes.map((n) => n.id));
  const shown = links.filter((l) => ids.has(l.source) && ids.has(l.target));
  const width = linkWidths(shown.map((l) => l.recent ?? 0));
  const edges: FlowEdge[] = shown.map((l) => ({
    id: `${l.source}>${l.target}`,
    source: l.source,
    target: l.target,
    data: {
      live: l.requests,
      label: options.live
        ? l.recent > 0
          ? formatNumber(l.recent)
          : undefined
        : l.requests > 0
          ? formatNumber(l.requests)
          : undefined,
      tooltip: linkTooltip(l),
      dashed: l.kind === 'fallback',
      idle: l.requests === 0,
      arrow: l.kind === 'client',
      width: width(l.recent ?? 0),
      state: failing(l) ? 'error' : undefined,
    },
  }));

  const laid = columnLayout(
    { nodes, edges },
    {
      columnOf: (node) => columns.get(node.id) ?? 0,
      heightOf: (node) =>
        node.type === 'source'
          ? (node.data.lines?.length ?? 1) * SOURCE_LINE + SOURCE_GAP
          : node.type === 'list'
            ? Math.max(
                STEP_HEIGHT,
                LIST_BASE +
                  Math.ceil((node.data.items?.length ?? 0) / LIST_PER_ROW) * LIST_ROW +
                  LIST_NAMES,
              )
            : STEP_HEIGHT,
      positions: data.positions,
    },
  );
  return { nodes: laid.nodes, edges: staggerLabels(laid.nodes, laid.edges) };
}

const collapsed = (members: Map<string, FlowListItem[]>, id: string) =>
  [...members.values()].some((items) => items.some((item) => item.id === id));

/**
 * A proxy profile draws its proxy servers inside its own node, as a list, so a
 * profile balancing many servers is one node instead of a fan of lines. The
 * links profile → server → next hop become one link profile → next hop; a
 * server used by a single profile keeps the usage of its own way out (its
 * failed hops stay on the server), a shared one counts what the profile sent
 * it. A member's border turns green when it carried traffic in the window.
 */
export function collapseServers(
  data: Topology,
  links: TopologyLink[],
): { links: TopologyLink[]; members: Map<string, FlowListItem[]> } {
  const proxyIds = new Set(data.proxies.map((p) => p.id));
  const servers = new Map((data.servers ?? []).map((s) => [s.id, s]));
  const into = links.filter((l) => proxyIds.has(l.source) && servers.has(l.target));
  if (!into.length) return { links, members: new Map() };
  const owners = new Map<string, number>();
  for (const l of into) owners.set(l.target, (owners.get(l.target) ?? 0) + 1);

  const members = new Map<string, FlowListItem[]>();
  const merged = new Map<string, TopologyLink>();
  const merge = (source: string, target: string, u: TopologyLink) => {
    const key = `${source}>${target}`;
    const link = merged.get(key) ?? {
      source,
      target,
      kind: 'egress',
      requests: 0,
      errors: 0,
      costUsd: 0,
      recent: 0,
    };
    link.requests += u.requests;
    link.errors += u.errors;
    link.costUsd += u.costUsd;
    link.recent += u.recent;
    merged.set(key, link);
  };
  for (const l of into) {
    const server = servers.get(l.target)!;
    const address = server.host ? `${server.host}:${server.port ?? ''}` : null;
    members.set(l.source, [
      ...(members.get(l.source) ?? []),
      {
        id: server.id,
        label: server.name,
        state: nodeState(l),
        disabled: !server.enabled,
        tooltip: usageTooltip(`${t('shell.flow.proxyServer')} · ${server.name}`, l, [
          address,
          server.enabled ? null : t('shell.flow.disabled'),
        ]),
      },
    ]);
    for (const out of links.filter((o) => o.source === server.id)) {
      merge(l.source, out.target, owners.get(server.id) === 1 ? out : { ...out, ...usageOf(l) });
    }
  }
  const rest: TopologyLink[] = [];
  for (const l of links) {
    if (into.includes(l) || servers.has(l.source)) continue;
    const key = `${l.source}>${l.target}`;
    if (merged.has(key)) merge(l.source, l.target, l);
    else rest.push(l);
  }
  return { links: [...rest, ...merged.values()], members };
}

const usageOf = (l: TopologyLink) => ({
  requests: l.requests,
  errors: l.errors,
  costUsd: l.costUsd,
  recent: l.recent,
});

const LABEL_FIRST = 0.2;
const LABEL_STEP = 0.12;

/**
 * Counters sit 20% along the line from the source. Lines leaving the same
 * node start together, so their counters step further along (top target first)
 * instead of piling up.
 */
function staggerLabels(nodes: FlowNode[], edges: FlowEdge[]): FlowEdge[] {
  const y = new Map(nodes.map((n) => [n.id, n.position.y]));
  const bySource = new Map<string, FlowEdge[]>();
  for (const e of edges) {
    if (e.data?.label) bySource.set(e.source, [...(bySource.get(e.source) ?? []), e]);
  }
  const labelAt = new Map<string, number>();
  for (const group of bySource.values()) {
    group
      .sort((a, b) => (y.get(a.target) ?? 0) - (y.get(b.target) ?? 0))
      .forEach((e, i) => labelAt.set(e.id, Math.min(0.8, LABEL_FIRST + i * LABEL_STEP)));
  }
  return edges.map((e) =>
    labelAt.has(e.id) ? { ...e, data: { ...e.data, labelAt: labelAt.get(e.id) } } : e,
  );
}
