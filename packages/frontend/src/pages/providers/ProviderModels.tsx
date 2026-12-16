import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Boxes, List, RefreshCw, Rows3 } from 'lucide-react';
import { retirementStatus, type ModelCapability } from 'thinker-shared';
import ErrorState from '../../components/ErrorState.js';
import RetirementBadge from '../../components/RetirementBadge.js';
import ModelCapabilityBadges, {
  CAPABILITY_LABELS,
  ModelModalityBadges,
} from '../../components/ModelCapabilityBadges.js';
import { providerIcon } from '../../components/ProviderIcon.jsx';
import Select, { type SelectOption } from '../../components/Select.js';
import { Badge, Button, FloatingWindow, Skel } from '../../components/ui.js';
import { t } from '../../i18n/index.js';
import { useResource } from '../../lib/use-resource.js';
import { SortableTh, useTableSort } from '../../lib/table-sort.js';
import {
  getProviderModels,
  type ModelAccountKind,
  type ProviderModelAccount,
  type ProviderModelEntry,
} from '../../services/api/provider-models.js';
import { refreshConnectionModels } from '../../services/api/routing.js';
import { formatDateTime, formatNumber, usd } from '../../services/formatters.js';
import {
  billingClass,
  billingHint,
  billingLabel,
  modelBilling,
} from '../../services/model-billing.js';
import { PROVIDERS } from '../../services/providers.js';
import { toast } from '../../services/toast-store.js';

/**
 * Providers → Models: every model the workspace's connections offer. Views
 * are a registry, so another one is a new entry in {@link VIEWS}.
 */

const perMillion = (perToken: number) => {
  const price = perToken * 1_000_000;
  return price < 0.01 ? usd(price, 4) : price < 1 ? usd(price, 3) : usd(price, 2);
};

export const providerName = (m: Pick<ProviderModelEntry, 'provider' | 'provider_name'>) =>
  m.provider_name ?? PROVIDERS.find((p) => p.id === m.provider)?.name ?? m.provider;

const kindLabel = (kind: ModelAccountKind) =>
  t(`providers.models.kind.${kind}` as 'providers.models.kind.api_key');

type PricedAccount = Pick<
  ProviderModelAccount,
  'kind' | 'input_price_per_token' | 'output_price_per_token'
>;

/** How `account` is billed for a model of `provider` (see {@link modelBilling}). */
export const accountBilling = (account: PricedAccount, provider: string) =>
  modelBilling({
    authType: account.kind,
    provider,
    input: account.input_price_per_token,
    output: account.output_price_per_token,
  });

/**
 * A free model: a usage-based account with input and output both priced at
 * zero (a missing price is unknown, not free). Models included in a
 * subscription draw on the plan's quota and local ones run on your hardware,
 * so neither is "free".
 */
export const isFree = (account: PricedAccount, provider: string) =>
  accountBilling(account, provider) === 'free';

/**
 * Subscription for a model included in a plan, whatever price a catalog
 * lists; Local for a local server; Free for a usage-based account priced at
 * zero; "$x / $y" per million tokens otherwise, and a dash when unknown.
 */
export function priceCell(account: PricedAccount, provider: string) {
  const kind = accountBilling(account, provider);
  if (kind === 'unknown') {
    return (
      <span className="text-muted" title={billingHint(kind)}>
        —
      </span>
    );
  }
  if (kind !== 'priced') {
    return (
      <span className={billingClass(kind, 'text-muted')} title={billingHint(kind)}>
        {billingLabel(kind)}
      </span>
    );
  }
  return (
    <span className="tabular-nums">
      {account.input_price_per_token != null ? perMillion(account.input_price_per_token) : '—'}
      {' / '}
      {account.output_price_per_token != null ? perMillion(account.output_price_per_token) : '—'}
    </span>
  );
}

/** Price to sort by: the input price, none when the cell shows a label instead. */
export const priceSortValue = (account: PricedAccount | undefined, provider: string) =>
  account && accountBilling(account, provider) === 'priced' ? account.input_price_per_token : null;

/** Cheapest usage-based account of a model (a free one first), else its first account. */
function headlineAccount(m: ProviderModelEntry): ProviderModelAccount | undefined {
  const priced = m.accounts
    .filter((a) => {
      const kind = accountBilling(a, m.provider);
      return (kind === 'priced' || kind === 'free') && a.input_price_per_token != null;
    })
    .sort((a, b) => (a.input_price_per_token ?? 0) - (b.input_price_per_token ?? 0));
  return priced[0] ?? m.accounts[0];
}

/** Number of capabilities a model shows (reasoning counts as one). */
export const capabilityCount = (m: ProviderModelEntry) =>
  m.capabilities.length + (m.capability_reasoning ? 1 : 0);

export function ProviderCell({ m }: { m: ProviderModelEntry }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {m.provider.startsWith('custom:') ? null : providerIcon(m.provider, 14)}
      {providerName(m)}
    </span>
  );
}

export function ModelCell({ m }: { m: ProviderModelEntry }) {
  const retirement = retirementStatus(m.retires_at);
  return (
    <div className="min-w-0">
      <div className="row-title flex min-w-0 items-center gap-1.5">
        <span className="truncate">{m.display_name}</span>
        {retirement ? <RetirementBadge status={retirement} /> : null}
      </div>
      {m.display_name !== m.id ? <div className="row-sub mono truncate">{m.id}</div> : null}
    </div>
  );
}

export const contextCell = (m: ProviderModelEntry) =>
  m.context_window ? formatNumber(m.context_window) : '—';

export function Capabilities({ m }: { m: ProviderModelEntry }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <ModelCapabilityBadges capabilities={m.capabilities} iconOnly />
      {m.capability_reasoning ? <Badge>{t('providers.models.reasoning')}</Badge> : null}
    </div>
  );
}

interface ViewProps {
  models: ProviderModelEntry[];
  onOpen: (m: ProviderModelEntry) => void;
}

function ByModel({ models, onOpen }: ViewProps) {
  const { sorted, sort, toggle } = useTableSort(
    models,
    (m, key: 'model' | 'provider' | 'accounts' | 'price' | 'context' | 'capabilities') =>
      key === 'model'
        ? m.display_name
        : key === 'provider'
          ? providerName(m)
          : key === 'accounts'
            ? m.accounts.length
            : key === 'price'
              ? priceSortValue(headlineAccount(m), m.provider)
              : key === 'context'
                ? m.context_window || null
                : capabilityCount(m),
  );
  return (
    <table className="data data-table">
      <thead>
        <tr>
          <SortableTh sortKey="model" sort={sort} onSort={toggle}>
            {t('providers.models.col.model')}
          </SortableTh>
          <SortableTh sortKey="provider" sort={sort} onSort={toggle}>
            {t('providers.models.col.provider')}
          </SortableTh>
          <SortableTh sortKey="accounts" sort={sort} onSort={toggle}>
            {t('providers.models.col.accounts')}
          </SortableTh>
          <SortableTh sortKey="price" sort={sort} onSort={toggle} className="text-right">
            {t('providers.models.col.price')}
          </SortableTh>
          <SortableTh sortKey="context" sort={sort} onSort={toggle} className="text-right">
            {t('providers.models.col.context')}
          </SortableTh>
          <SortableTh sortKey="capabilities" sort={sort} onSort={toggle}>
            {t('providers.models.col.capabilities')}
          </SortableTh>
        </tr>
      </thead>
      <tbody>
        {sorted.map((m) => {
          const head = headlineAccount(m);
          return (
            <tr key={m.key} className="msg-row--clickable cursor-pointer" onClick={() => onOpen(m)}>
              <td className="max-w-[320px]">
                <ModelCell m={m} />
              </td>
              <td>
                <ProviderCell m={m} />
              </td>
              <td>
                <div className="flex flex-wrap gap-1">
                  {m.accounts.map((a) => (
                    <Badge
                      key={a.connection_id}
                      tone={a.is_active ? undefined : 'outline'}
                      title={kindLabel(a.kind)}
                    >
                      {a.label}
                    </Badge>
                  ))}
                </div>
              </td>
              <td className="whitespace-nowrap text-right">
                {head ? priceCell(head, m.provider) : '—'}
              </td>
              <td className="text-right tabular-nums">{contextCell(m)}</td>
              <td>
                <Capabilities m={m} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ByAccount({ models, onOpen }: ViewProps) {
  const rows = useMemo(() => models.flatMap((m) => m.accounts.map((a) => ({ m, a }))), [models]);
  const { sorted, sort, toggle } = useTableSort(
    rows,
    ({ m, a }, key: 'model' | 'provider' | 'account' | 'type' | 'price' | 'context') =>
      key === 'model'
        ? m.display_name
        : key === 'provider'
          ? providerName(m)
          : key === 'account'
            ? a.label
            : key === 'type'
              ? kindLabel(a.kind)
              : key === 'price'
                ? priceSortValue(a, m.provider)
                : m.context_window || null,
  );
  return (
    <table className="data data-table">
      <thead>
        <tr>
          <SortableTh sortKey="model" sort={sort} onSort={toggle}>
            {t('providers.models.col.model')}
          </SortableTh>
          <SortableTh sortKey="provider" sort={sort} onSort={toggle}>
            {t('providers.models.col.provider')}
          </SortableTh>
          <SortableTh sortKey="account" sort={sort} onSort={toggle}>
            {t('providers.models.col.account')}
          </SortableTh>
          <SortableTh sortKey="type" sort={sort} onSort={toggle}>
            {t('providers.models.col.type')}
          </SortableTh>
          <SortableTh sortKey="price" sort={sort} onSort={toggle} className="text-right">
            {t('providers.models.col.price')}
          </SortableTh>
          <SortableTh sortKey="context" sort={sort} onSort={toggle} className="text-right">
            {t('providers.models.col.context')}
          </SortableTh>
        </tr>
      </thead>
      <tbody>
        {sorted.map(({ m, a }) => (
          <tr
            key={`${m.key}@${a.connection_id}`}
            className="msg-row--clickable cursor-pointer"
            onClick={() => onOpen(m)}
          >
            <td className="max-w-[320px]">
              <ModelCell m={m} />
            </td>
            <td>
              <ProviderCell m={m} />
            </td>
            <td>
              <Link
                to={`/providers/connections/${encodeURIComponent(a.connection_id)}`}
                onClick={(e) => e.stopPropagation()}
                className="text-ink"
              >
                {a.label}
              </Link>
              {a.is_active ? null : (
                <span className="ml-1.5 text-xs text-muted">{t('providers.inactive')}</span>
              )}
            </td>
            <td className="whitespace-nowrap">{kindLabel(a.kind)}</td>
            <td className="whitespace-nowrap text-right">{priceCell(a, m.provider)}</td>
            <td className="text-right tabular-nums">{contextCell(m)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type ViewKey = 'model' | 'account';
const VIEWS: Record<
  ViewKey,
  { icon: ReactNode; label: () => string; render: (p: ViewProps) => ReactNode }
> = {
  model: {
    icon: <Rows3 size={14} aria-hidden="true" />,
    label: () => t('providers.models.viewByModel'),
    render: (p) => <ByModel {...p} />,
  },
  account: {
    icon: <List size={14} aria-hidden="true" />,
    label: () => t('providers.models.viewByAccount'),
    render: (p) => <ByAccount {...p} />,
  },
};

export function Details({ m }: { m: ProviderModelEntry }) {
  const row = (k: string, v: ReactNode) => (
    <>
      <dt className="text-muted">{k}</dt>
      <dd className="m-0 text-ink">{v}</dd>
    </>
  );
  const lc = m.long_context_pricing;
  return (
    <div className="flex flex-col gap-4 text-sm">
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        {row(t('providers.models.col.provider'), <ProviderCell m={m} />)}
        {row(t('providers.models.detail.id'), <span className="mono">{m.id}</span>)}
        {row(t('providers.models.col.context'), contextCell(m))}
        {lc?.thresholdTokens
          ? row(
              t('providers.models.detail.longContext'),
              t('providers.models.detail.longContextValue', {
                tokens: formatNumber(lc.thresholdTokens),
                input: lc.inputPricePerToken != null ? perMillion(lc.inputPricePerToken) : '—',
                output: lc.outputPricePerToken != null ? perMillion(lc.outputPricePerToken) : '—',
              }),
            )
          : null}
        {row(
          t('providers.models.detail.input'),
          <ModelModalityBadges modalities={m.input_modalities} direction="input" compact />,
        )}
        {row(
          t('providers.models.detail.output'),
          <ModelModalityBadges modalities={m.output_modalities} direction="output" compact />,
        )}
        {row(t('providers.models.col.capabilities'), <Capabilities m={m} />)}
        {m.supported_endpoints.length
          ? row(
              t('providers.models.detail.endpoints'),
              <span className="mono text-xs">{m.supported_endpoints.join(', ')}</span>,
            )
          : null}
      </dl>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>{t('providers.models.col.account')}</th>
              <th>{t('providers.models.col.type')}</th>
              <th className="text-right">{t('providers.models.col.price')}</th>
              <th>{t('providers.models.detail.discovered')}</th>
            </tr>
          </thead>
          <tbody>
            {m.accounts.map((a) => (
              <tr key={a.connection_id}>
                <td>
                  <Link to={`/providers/connections/${encodeURIComponent(a.connection_id)}`}>
                    {a.label}
                  </Link>
                </td>
                <td>{kindLabel(a.kind)}</td>
                <td className="whitespace-nowrap text-right">{priceCell(a, m.provider)}</td>
                <td className="whitespace-nowrap text-xs text-muted">
                  {a.models_fetched_at ? formatDateTime(a.models_fetched_at) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint m-0">{t('providers.models.detail.priceHint')}</p>
    </div>
  );
}

export default function ProviderModels() {
  const [includeInactive, setIncludeInactive] = useState(false);
  const [view, setView] = useState<ViewKey>('model');
  const [search, setSearch] = useState('');
  const [provider, setProvider] = useState('');
  const [kind, setKind] = useState('');
  const [capability, setCapability] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);
  const [open, setOpen] = useState<ProviderModelEntry | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const data = useResource(() => getProviderModels(includeInactive), [includeInactive]);
  const models = useMemo(() => data.data?.models ?? [], [data.data?.models]);

  const providerOptions: SelectOption[] = useMemo(() => {
    const seen = new Map<string, ProviderModelEntry>();
    for (const m of models) if (!seen.has(m.provider)) seen.set(m.provider, m);
    return [
      { value: '', label: t('providers.models.allProviders') },
      ...[...seen.values()]
        .sort((a, b) => providerName(a).localeCompare(providerName(b)))
        .map((m) => ({ value: m.provider, label: providerName(m) })),
    ];
  }, [models]);
  const kindOptions: SelectOption[] = [
    { value: '', label: t('providers.models.allTypes') },
    ...(['api_key', 'subscription', 'local'] as const).map((k) => ({
      value: k,
      label: kindLabel(k),
    })),
  ];
  const capabilityOptions: SelectOption[] = [
    { value: '', label: t('providers.models.allCapabilities') },
    { value: 'reasoning', label: t('providers.models.reasoning') },
    ...(Object.keys(CAPABILITY_LABELS) as ModelCapability[]).map((c) => ({
      value: c,
      label: CAPABILITY_LABELS[c],
    })),
  ];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return models
      .map((m) => (kind ? { ...m, accounts: m.accounts.filter((a) => a.kind === kind) } : m))
      .map((m) =>
        onlyFree ? { ...m, accounts: m.accounts.filter((a) => isFree(a, m.provider)) } : m,
      )
      .filter((m) => m.accounts.length > 0)
      .filter((m) => !provider || m.provider === provider)
      .filter((m) =>
        !capability
          ? true
          : capability === 'reasoning'
            ? m.capability_reasoning
            : m.capabilities.includes(capability as ModelCapability),
      )
      .filter(
        (m) =>
          !q ||
          m.id.toLowerCase().includes(q) ||
          m.display_name.toLowerCase().includes(q) ||
          providerName(m).toLowerCase().includes(q),
      );
  }, [models, search, provider, kind, capability, onlyFree]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshConnectionModels();
      toast.success(t('providers.models.refreshed'));
      await data.reload();
    } catch {
      // error toast from fetchMutate
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="page full">
      <title>{t('common.pageTitle', { page: t('nav.models') })}</title>
      <div className="page-head">
        <p className="m-0 max-w-2xl text-sm text-muted">{t('providers.models.subtitle')}</p>
        <div className="page-actions">
          <Button variant="ghost" size="sm" busy={refreshing} onClick={() => void refresh()}>
            <RefreshCw aria-hidden="true" />
            {t('providers.models.refresh')}
          </Button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          className="field w-full sm:w-64"
          placeholder={t('providers.models.search')}
          aria-label={t('providers.models.search')}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
        />
        <div className="w-full sm:w-44">
          <Select value={provider} onChange={setProvider} options={providerOptions} />
        </div>
        <div className="w-full sm:w-40">
          <Select value={kind} onChange={setKind} options={kindOptions} />
        </div>
        <div className="w-full sm:w-44">
          <Select value={capability} onChange={setCapability} options={capabilityOptions} />
        </div>
        <label className="check text-sm">
          <input
            type="checkbox"
            checked={onlyFree}
            onChange={(e) => setOnlyFree(e.currentTarget.checked)}
          />
          {t('providers.models.onlyFree')}
        </label>
        <label className="check text-sm">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(e) => setIncludeInactive(e.currentTarget.checked)}
          />
          {t('providers.models.includeInactive')}
        </label>
        <span className="ml-auto text-xs text-muted">
          {t('providers.models.count', {
            shown: formatNumber(filtered.length),
            total: formatNumber(models.length),
          })}
        </span>
        <div className="segmented" role="tablist">
          {(Object.keys(VIEWS) as ViewKey[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              aria-label={VIEWS[key].label()}
              title={VIEWS[key].label()}
              className="inline-flex items-center"
              onClick={() => setView(key)}
            >
              {VIEWS[key].icon}
            </button>
          ))}
        </div>
      </div>

      {data.error ? (
        <ErrorState error={data.error} onRetry={() => void data.reload()} />
      ) : data.loading && !data.data ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skel key={i} height={36} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty">
          <Boxes aria-hidden="true" />
          <h3>{t('providers.models.emptyTitle')}</h3>
          <p className="max-w-md text-sm">{t('providers.models.emptyBody')}</p>
        </div>
      ) : (
        <div className="table-wrap">
          {VIEWS[view].render({ models: filtered, onOpen: setOpen })}
        </div>
      )}

      <FloatingWindow
        open={!!open}
        onClose={() => setOpen(null)}
        className="floating-window--wide floating-window--fit"
        title={open?.display_name ?? ''}
        icon={open && !open.provider.startsWith('custom:') ? providerIcon(open.provider, 16) : null}
      >
        {open ? <Details m={open} /> : null}
      </FloatingWindow>
    </div>
  );
}
