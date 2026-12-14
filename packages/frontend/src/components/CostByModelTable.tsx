import { useMemo, type ReactNode } from 'react';
import { authBadgeFor, authLabel } from './AuthBadge.js';
import { providerIcon, customProviderLogo } from './ProviderIcon.js';
import InfoTooltip from './InfoTooltip.js';
import { Panel } from './ui.js';
import { customProviderColor, formatCost, formatNumber } from '../services/formatters.js';
import { getModelDisplayName } from '../services/model-display.js';
import {
  inferProviderFromModel,
  inferProviderName,
  resolveProviderId,
  stripCustomPrefix,
} from '../services/routing-utils.js';
import { PROVIDERS } from '../services/providers.js';
import { attemptSuccessRate, type ModelReliabilityRow } from '../services/api/analytics.js';
import { formatRate } from '../services/overview-format.js';
import { intlLocale, t } from '../i18n/index.js';
import { LatencyStatCells } from './LatencyStatCells.js';
import { SortableTh, useTableSort } from '../lib/table-sort.js';

interface CostByModelRow {
  model: string;
  display_name?: string;
  tokens: number;
  share_pct: number;
  estimated_cost: number;
  auth_type: string | null;
  provider?: string | null;
  custom_provider_name?: string | null;
}

interface CostByModelTableProps {
  rows: CostByModelRow[];
  /** Per-model reliability (Total attempts · Success rate). The two columns
      render only when reliability data is provided. */
  reliability?: ModelReliabilityRow[];
}

function resolveRowProvider(row: CostByModelRow): string | undefined {
  if (row.provider) {
    const resolved = resolveProviderId(row.provider);
    if (resolved) return resolved;
  }
  if (row.model) return inferProviderFromModel(row.model);
  return undefined;
}

function resolveRowProviderName(row: CostByModelRow): string | undefined {
  const id = resolveRowProvider(row);
  if (!id) return undefined;
  return (
    PROVIDERS.find((p) => p.id === id)?.name ?? (row.model ? inferProviderName(row.model) : id)
  );
}

/** Name the model column shows. */
function rowModelName(row: CostByModelRow): string {
  if (!row.model) return row.model;
  return row.model.startsWith('custom:')
    ? stripCustomPrefix(row.model)
    : row.display_name || getModelDisplayName(row.model);
}

/** Keeps a header's info icon from also sorting the column when clicked. */
function HeaderTip({ text }: { text: string }) {
  return (
    <span onClick={(e) => e.stopPropagation()}>
      <InfoTooltip text={text} />
    </span>
  );
}

type SortKey = 'model' | 'tokens' | 'share' | 'cost' | 'attempts' | 'success' | 'ttft' | 'tps';

function RowIcon({ row }: { row: CostByModelRow }): ReactNode {
  const provId = resolveRowProvider(row);
  const isCustom = provId === 'custom' || provId?.startsWith('custom:') === true;
  if (row.model && isCustom) {
    const provName = row.custom_provider_name ?? undefined;
    const logo = customProviderLogo(provName ?? '', 16, undefined, row.model ?? undefined);
    if (logo) return logo;
    const letter = (provName ?? stripCustomPrefix(row.model)).charAt(0).toUpperCase();
    return (
      <span
        className="provider-card__logo-letter inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-on-accent"
        title={provName}
        // Custom providers get a generated color derived from their name.
        style={{ background: customProviderColor(provName ?? '') }}
      >
        {letter}
      </span>
    );
  }
  if (provId) {
    const provName = resolveRowProviderName(row);
    return (
      <span
        className="relative inline-flex size-3.5 shrink-0"
        title={`${provName ?? provId} (${authLabel(row.auth_type)})`}
      >
        {providerIcon(provId, 14)}
        {authBadgeFor(row.auth_type, 8)}
      </span>
    );
  }
  return null;
}

export default function CostByModelTable({ rows, reliability }: CostByModelTableProps) {
  const sortedRows = useMemo(
    () => [...rows].sort((a, b) => b.estimated_cost - a.estimated_cost),
    [rows],
  );
  const relFor = (model: string) => reliability?.find((r) => r.model === model);
  const { sorted, sort, toggle } = useTableSort(sortedRows, (row, key: SortKey) => {
    if (key === 'model') return rowModelName(row);
    if (key === 'tokens') return row.tokens;
    if (key === 'share') return row.share_pct;
    if (key === 'cost') return row.estimated_cost;
    const rel = relFor(row.model);
    if (!rel) return null;
    if (key === 'attempts') return rel.attempts;
    if (key === 'success') return attemptSuccessRate(rel);
    if (key === 'ttft') return rel.p50_ttft_ms;
    return rel.p50_tokens_per_second;
  });

  return (
    <Panel
      title={t('overview.modelUsage.title')}
      actions={<span className="panel-hint">{t('overview.modelUsage.subtitle')}</span>}
      bodyClassName="p-0"
    >
      <div className="overflow-x-auto">
        <table className="data">
          <thead>
            <tr>
              <SortableTh sortKey="model" sort={sort} onSort={toggle}>
                {t('overview.modelUsage.model')}
              </SortableTh>
              <SortableTh sortKey="tokens" sort={sort} onSort={toggle}>
                {t('overview.modelUsage.tokens')}
              </SortableTh>
              <SortableTh sortKey="share" sort={sort} onSort={toggle}>
                {t('overview.modelUsage.pctOfTotal')}
              </SortableTh>
              <SortableTh sortKey="cost" sort={sort} onSort={toggle}>
                {t('overview.modelUsage.cost')}
              </SortableTh>
              {reliability ? (
                <>
                  <SortableTh sortKey="attempts" sort={sort} onSort={toggle}>
                    <span className="inline-flex items-center gap-1">
                      {t('overview.totalAttempts')}
                      <HeaderTip text={t('overview.tips.totalAttempts')} />
                    </span>
                  </SortableTh>
                  <SortableTh sortKey="success" sort={sort} onSort={toggle}>
                    <span className="inline-flex items-center gap-1">
                      {t('overview.successRate')}
                      <HeaderTip text={t('overview.tips.modelSuccessRate')} />
                    </span>
                  </SortableTh>
                  <SortableTh sortKey="ttft" sort={sort} onSort={toggle} num>
                    <span className="inline-flex items-center gap-1">
                      {t('overview.latency.ttft')}
                      <HeaderTip text={t('overview.latency.ttftTip')} />
                    </span>
                  </SortableTh>
                  <SortableTh sortKey="tps" sort={sort} onSort={toggle} num>
                    <span className="inline-flex items-center gap-1">
                      {t('overview.latency.tps')}
                      <HeaderTip text={t('overview.latency.tpsTip')} />
                    </span>
                  </SortableTh>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, i) => {
              const rel = reliability ? relFor(row.model) : undefined;
              const rate = rel ? attemptSuccessRate(rel) : null;
              return (
                <tr key={`${row.model}-${i}`}>
                  <td className="font-mono text-xs">
                    <span className="inline-flex items-center gap-1">
                      <RowIcon row={row} />
                      {rowModelName(row)}
                    </span>
                  </td>
                  <td>{formatNumber(row.tokens)}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <div className="h-1 w-10 overflow-hidden rounded-sm bg-s3">
                        <div
                          className="h-full rounded-sm bg-accent"
                          style={{ width: `${row.share_pct}%` }}
                        />
                      </div>
                      <span className="text-xs text-muted">{Math.round(row.share_pct)}%</span>
                    </div>
                  </td>
                  <td
                    title={
                      row.estimated_cost > 0 && row.estimated_cost < 0.01
                        ? new Intl.NumberFormat(intlLocale(), {
                            style: 'currency',
                            currency: 'USD',
                            minimumFractionDigits: 6,
                          }).format(row.estimated_cost)
                        : undefined
                    }
                  >
                    {formatCost(row.estimated_cost) ?? '—'}
                  </td>
                  {reliability ? (
                    <>
                      <td>{rel ? formatNumber(rel.attempts) : '—'}</td>
                      <td>{rate == null ? '—' : formatRate(rate)}</td>
                      <LatencyStatCells stats={rel} />
                    </>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
