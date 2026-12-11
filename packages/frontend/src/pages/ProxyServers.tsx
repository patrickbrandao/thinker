import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Network, Plus, Server } from 'lucide-react';
import ErrorState from '../components/ErrorState.js';
import { endpointOf, ProxyStatusBadge } from '../components/proxy/ProxyParts.js';
import ProviderDefaultsTab from '../components/proxy/ProviderDefaultsTab.js';
import ProxyProfilesTab from '../components/proxy/ProxyProfilesTab.js';
import { Badge, Button, EmptyState, Switch, Tabs } from '../components/ui.js';
import { NewProxyWindow } from './ProxyServer.js';
import {
  listProxies,
  proxyPath,
  updateProxy,
  type ProxyStatus,
  type ProxyView,
} from '../services/api/proxies.js';
import { formatNumber } from '../services/formatters.js';
import { roleCan } from '../services/session-store.js';
import { toast } from '../services/toast-store.js';
import { useResource } from '../lib/use-resource.js';
import { SortableTh, useTableSort } from '../lib/table-sort.js';
import { t } from '../i18n/index.js';

type Tab = 'servers' | 'profiles' | 'providers';
const TABS: Tab[] = ['servers', 'profiles', 'providers'];
/** Status column order: healthy first, then trouble, then unused and disabled. */
const STATUS_RANK: Record<ProxyStatus, number> = {
  ok: 0,
  degraded: 1,
  failing: 2,
  idle: 3,
  disabled: 4,
};

/**
 * Proxy configuration (/proxy-servers): proxy servers, outbound profiles
 * (ordered chains) and the default outbound path of each provider.
 */
export default function ProxyServers() {
  const canManage = roleCan.manageProviders();
  const [params] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = TABS.includes(raw as Tab) ? (raw as Tab) : 'servers';

  return (
    <div className="page">
      <title>{t('common.pageTitle', { page: t('proxies.title') })}</title>
      <meta name="description" content={t('proxies.metaDescription')} />
      {!canManage ? (
        <div className="notice is-info">
          <span>{t('proxies.adminOnly')}</span>
        </div>
      ) : (
        <>
          <Tabs<Tab>
            className="mb-4"
            label={t('proxies.title')}
            value={tab}
            items={[
              { key: 'servers', label: t('proxies.tabs.servers'), to: '/proxy-servers' },
              {
                key: 'profiles',
                label: t('proxies.tabs.profiles'),
                to: '/proxy-servers?tab=profiles',
              },
              {
                key: 'providers',
                label: t('proxies.tabs.providers'),
                to: '/proxy-servers?tab=providers',
              },
            ]}
          />
          {tab === 'profiles' ? (
            <ProxyProfilesTab />
          ) : tab === 'providers' ? (
            <ProviderDefaultsTab />
          ) : (
            <ServersTab />
          )}
        </>
      )}
    </div>
  );
}

/** Workspace proxy servers: outbound HTTP proxies and their 7-day health. */
function ServersTab() {
  const res = useResource(listProxies, []);
  const [toggling, setToggling] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = res.data?.proxies ?? [];
  const global = res.data?.global ?? null;
  const proxySort = useTableSort(
    list,
    (
      proxy,
      key:
        | 'name'
        | 'endpoint'
        | 'status'
        | 'connections'
        | 'failures'
        | 'avgTunnel'
        | 'bindings'
        | 'enabled',
    ) =>
      key === 'name'
        ? proxy.name
        : key === 'endpoint'
          ? endpointOf(proxy)
          : key === 'status'
            ? STATUS_RANK[proxy.status]
            : key === 'connections'
              ? (proxy.stats_7d?.connections ?? 0)
              : key === 'failures'
                ? (proxy.stats_7d?.failures ?? 0)
                : key === 'avgTunnel'
                  ? proxy.stats_7d?.avg_tunnel_ms
                  : key === 'bindings'
                    ? proxy.binding_count
                    : proxy.enabled,
  );

  const toggle = async (proxy: ProxyView, enabled: boolean) => {
    setToggling(proxy.id);
    try {
      const saved = await updateProxy(proxy.id, { enabled });
      res.setData((prev) =>
        prev
          ? {
              ...prev,
              proxies: prev.proxies.map((x) => (x.id === proxy.id ? { ...x, ...saved } : x)),
            }
          : prev,
      );
      toast.success(enabled ? t('proxies.toast.enabled') : t('proxies.toast.disabled'));
    } catch {
      // toasted
    } finally {
      setToggling(null);
    }
  };

  return (
    <div>
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <p className="m-0 max-w-3xl text-sm text-muted">{t('proxies.subtitle')}</p>
          <Button size="sm" className="shrink-0" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            {t('proxies.create')}
          </Button>
        </div>
        {creating ? (
          <NewProxyWindow
            onClose={() => setCreating(false)}
            onCreated={() => {
              setCreating(false);
              void res.reload();
            }}
          />
        ) : null}

        <>
          {global ? (
            <div className="notice is-info">
              <span>
                {t('proxies.global.note')} <code>{global.url}</code>
                {global.no_proxy.length ? (
                  <>
                    {' '}
                    {t('proxies.global.noProxy')} <code>{global.no_proxy.join(', ')}</code>
                  </>
                ) : null}
              </span>
            </div>
          ) : null}

          {res.error ? (
            <ErrorState error={res.error} onRetry={() => void res.reload()} />
          ) : !res.loading && list.length === 0 ? (
            <EmptyState
              icon={<Network aria-hidden="true" />}
              title={t('proxies.list.emptyTitle')}
              description={t('proxies.list.emptyBody')}
            />
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <SortableTh sortKey="name" sort={proxySort.sort} onSort={proxySort.toggle}>
                      {t('proxies.list.name')}
                    </SortableTh>
                    <SortableTh sortKey="endpoint" sort={proxySort.sort} onSort={proxySort.toggle}>
                      {t('proxies.list.endpoint')}
                    </SortableTh>
                    <SortableTh sortKey="status" sort={proxySort.sort} onSort={proxySort.toggle}>
                      {t('proxies.list.status')}
                    </SortableTh>
                    <SortableTh
                      sortKey="connections"
                      sort={proxySort.sort}
                      onSort={proxySort.toggle}
                      num
                    >
                      {t('proxies.list.connections')}
                    </SortableTh>
                    <SortableTh
                      sortKey="failures"
                      sort={proxySort.sort}
                      onSort={proxySort.toggle}
                      num
                    >
                      {t('proxies.list.failures')}
                    </SortableTh>
                    <SortableTh
                      sortKey="avgTunnel"
                      sort={proxySort.sort}
                      onSort={proxySort.toggle}
                      num
                    >
                      {t('proxies.list.avgTunnel')}
                    </SortableTh>
                    <SortableTh
                      sortKey="bindings"
                      sort={proxySort.sort}
                      onSort={proxySort.toggle}
                      num
                    >
                      {t('proxies.list.bindings')}
                    </SortableTh>
                    <SortableTh sortKey="enabled" sort={proxySort.sort} onSort={proxySort.toggle}>
                      {t('proxies.list.enabled')}
                    </SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {res.loading && list.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-muted">
                        {t('common.loading')}
                      </td>
                    </tr>
                  ) : null}
                  {proxySort.sorted.map((proxy) => (
                    <tr key={proxy.id}>
                      <td>
                        <Link
                          to={proxyPath(proxy.id)}
                          className="row-title inline-flex items-center gap-2 hover:underline"
                        >
                          <Server aria-hidden="true" className="size-4 shrink-0 text-muted" />
                          {proxy.name}
                        </Link>
                        {proxy.debug_enabled ? (
                          <div className="row-sub">
                            <Badge tone="info">{t('proxies.list.debug')}</Badge>
                          </div>
                        ) : null}
                      </td>
                      <td className="font-mono text-xs text-dim">{endpointOf(proxy)}</td>
                      <td>
                        <ProxyStatusBadge status={proxy.status} />
                      </td>
                      <td className="num">{formatNumber(proxy.stats_7d?.connections ?? 0)}</td>
                      <td className="num">
                        {proxy.stats_7d?.failures ? (
                          <span className="text-danger">
                            {formatNumber(proxy.stats_7d.failures)}
                          </span>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td className="num">
                        {proxy.stats_7d?.avg_tunnel_ms != null
                          ? t('proxies.common.ms', {
                              ms: Math.round(proxy.stats_7d.avg_tunnel_ms),
                            })
                          : '—'}
                      </td>
                      <td className="num">{proxy.binding_count}</td>
                      <td>
                        <Switch
                          checked={proxy.enabled}
                          disabled={toggling === proxy.id}
                          label={t('proxies.list.toggle', { name: proxy.name })}
                          onChange={(v) => void toggle(proxy, v)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      </div>
    </div>
  );
}
