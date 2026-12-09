import { useState } from 'react';
import {
  getConnectionQuota,
  type QuotaBalance,
  type QuotaSnapshot,
  type QuotaSpend,
  type QuotaUsage,
  type QuotaWindow,
} from '../services/api/quota.js';
import { formatDateTime, formatNumber, formatTimeAgo } from '../services/formatters.js';
import { useResource } from '../lib/use-resource.js';
import { t } from '../i18n/index.js';
import { Button, Panel } from './ui.js';

/** Per-minute rate-limit buckets are noise next to plan windows: shown collapsed. */
function isRateBucket(window: QuotaWindow): boolean {
  return window.source === 'headers' && window.scope !== undefined && window.limit !== undefined;
}

function percentOf(window: QuotaWindow): number | null {
  if (typeof window.usedPercent === 'number') {
    return Math.max(0, Math.min(100, window.usedPercent));
  }
  return null;
}

function barClass(window: Pick<QuotaWindow, 'status'>): string {
  if (window.status === 'exhausted') return 'h-full bg-danger';
  if (window.status === 'warning') return 'h-full bg-warn';
  return 'h-full bg-accent';
}

function formatAmount(balance: { amount: number; currency: string }): string {
  const currency = balance.currency.toUpperCase();
  if (currency === 'USD') return `$${balance.amount.toFixed(2)}`;
  if (currency === 'CREDITS') {
    return `${formatNumber(balance.amount)} ${t('providers.quota.credits')}`;
  }
  return `${balance.amount.toFixed(2)} ${currency}`;
}

const SOURCE_KEYS = {
  poll: 'providers.quota.source.poll',
  headers: 'providers.quota.source.headers',
  error: 'providers.quota.source.error',
  local: 'providers.quota.source.local',
} as const;

const BALANCE_KIND_KEYS = {
  prepaid: 'providers.quota.balanceKind.prepaid',
  included: 'providers.quota.balanceKind.included',
  purchased: 'providers.quota.balanceKind.purchased',
  granted: 'providers.quota.balanceKind.granted',
  credit_line: 'providers.quota.balanceKind.credit_line',
  total: 'providers.quota.balanceKind.total',
} as const;

function sourceLabel(source: string): string {
  return t(SOURCE_KEYS[source as keyof typeof SOURCE_KEYS] ?? SOURCE_KEYS.headers);
}

function balanceKindLabel(kind: string | undefined): string {
  return t(
    BALANCE_KIND_KEYS[(kind ?? 'total') as keyof typeof BALANCE_KIND_KEYS] ??
      BALANCE_KIND_KEYS.total,
  );
}

function WindowRow({ window }: { window: QuotaWindow }) {
  const percent = percentOf(window);
  const name = window.scope ? `${window.label} · ${window.scope}` : window.label;
  const detail =
    window.limit !== undefined && window.used !== undefined
      ? `${formatNumber(window.used)} / ${formatNumber(window.limit)}`
      : null;
  return (
    <li className="text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate" title={name}>
          {name}
        </span>
        <span className={window.status === 'exhausted' ? 'text-danger' : 'text-dim'}>
          {window.status === 'exhausted' && percent === null
            ? t('providers.quota.exhausted')
            : percent !== null
              ? `${Math.round(percent)}%`
              : (detail ?? '')}
        </span>
      </div>
      {percent !== null ? (
        <div
          role="progressbar"
          aria-label={name}
          aria-valuenow={Math.round(percent)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-s3"
        >
          <div className={barClass(window)} style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      <p className="hint">
        {[
          percent !== null && detail ? detail : null,
          window.resetsAt
            ? t('providers.quota.resetsAt', { time: formatDateTime(window.resetsAt) })
            : null,
          t('providers.quota.origin', {
            source: sourceLabel(window.source),
            age: formatTimeAgo(window.observedAt) ?? '',
          }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </li>
  );
}

function BalanceRow({ balance }: { balance: QuotaBalance }) {
  return (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="text-dim">{balance.label ?? balanceKindLabel(balance.kind)}</span>
      <span>{formatAmount(balance)}</span>
    </li>
  );
}

/** Spend against its limit: amount / limit, a bar, and the enforcement notice. */
function SpendBlock({ spend, limitKnown }: { spend: QuotaSpend; limitKnown: boolean }) {
  const limit = spend.limit !== undefined && spend.limit > 0 ? spend.limit : null;
  const percent = limit !== null ? Math.max(0, Math.min(100, (spend.amount / limit) * 100)) : null;
  const status =
    spend.enforcing || (percent ?? 0) >= 100
      ? 'exhausted'
      : (percent ?? 0) >= 80
        ? 'warning'
        : 'ok';
  const label = spend.label ?? t('providers.quota.spend');
  return (
    <div className="text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-dim">{label}</span>
        <span>
          {formatAmount(spend)}
          {spend.limit !== undefined
            ? ` / ${formatAmount({ amount: spend.limit, currency: spend.currency })}`
            : ''}
        </span>
      </div>
      {percent !== null ? (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuenow={Math.round(percent)}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-s3"
        >
          <div className={barClass({ status })} style={{ width: `${percent}%` }} />
        </div>
      ) : null}
      {spend.enforcing ? (
        <p className="mt-1 text-sm text-danger" role="alert">
          {t('providers.quota.spendEnforcing')}
        </p>
      ) : null}
      <p className="hint">
        {[
          percent !== null
            ? t('providers.quota.spendOfLimit', { percent: String(Math.round(percent)) })
            : limitKnown
              ? t('providers.quota.noSpendLimit')
              : null,
          spend.resetsAt
            ? t('providers.quota.resetsAt', { time: formatDateTime(spend.resetsAt) })
            : null,
          t('providers.quota.origin', {
            source: sourceLabel(spend.source),
            age: formatTimeAgo(spend.observedAt) ?? '',
          }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  );
}

function UsageBlock({ usage }: { usage: QuotaUsage }) {
  const total = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
  return (
    <div className="text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-dim">{t('providers.quota.usageTokens')}</span>
        <span>{formatNumber(total)}</span>
      </div>
      <p className="hint">
        {t('providers.quota.usageDetail', {
          input: formatNumber(usage.inputTokens ?? 0),
          cached: formatNumber(usage.cachedInputTokens ?? 0),
          output: formatNumber(usage.outputTokens ?? 0),
          requests: formatNumber(usage.requests ?? 0),
        })}
      </p>
    </div>
  );
}

function hasContent(quota: QuotaSnapshot | null | undefined): quota is QuotaSnapshot {
  return (
    !!quota &&
    (quota.windows.length > 0 ||
      (quota.balance?.length ?? 0) > 0 ||
      !!quota.spend ||
      !!quota.usage ||
      !!quota.plan ||
      quota.available === false)
  );
}

/**
 * Quota of one connection: a bar per plan window with its reset time, the
 * balance, and where each number came from and how old it is. Hidden when
 * the provider reports nothing and has nothing to poll.
 */
export default function ConnectionQuotaPanel({ connectionId }: { connectionId: string }) {
  const [refreshing, setRefreshing] = useState(false);
  const [showRates, setShowRates] = useState(false);
  const quota = useResource(() => getConnectionQuota(connectionId), [connectionId]);

  const data = quota.data;
  const snapshot = data?.quota ?? null;
  const canRefresh = !!data?.pollable && data.pollingEnabled;
  const adminKeyMissing = !!data?.adminKey?.supported && !data.adminKey.configured;
  if (!hasContent(snapshot) && !canRefresh && !adminKeyMissing) return null;

  const refresh = async () => {
    setRefreshing(true);
    try {
      const fresh = await getConnectionQuota(connectionId, true);
      quota.setData(fresh);
    } catch {
      // Informational: a failed refresh keeps the last reading.
    } finally {
      setRefreshing(false);
    }
  };

  const planWindows = snapshot?.windows.filter((w) => !isRateBucket(w)) ?? [];
  const rateWindows = snapshot?.windows.filter(isRateBucket) ?? [];
  const firstBalance = snapshot?.balance?.[0];

  return (
    <Panel
      title={t('providers.quota.title')}
      className="mb-4"
      actions={
        canRefresh ? (
          <Button variant="ghost" size="sm" onClick={() => void refresh()} busy={refreshing}>
            {refreshing ? t('providers.quota.refreshing') : t('providers.quota.refresh')}
          </Button>
        ) : undefined
      }
    >
      {adminKeyMissing ? <p className="hint mb-2">{t('providers.quota.adminKeyHint')}</p> : null}
      {!hasContent(snapshot) ? (
        adminKeyMissing ? null : (
          <p className="hint">{t('providers.quota.empty')}</p>
        )
      ) : (
        <div className="flex flex-col gap-3">
          {snapshot.available === false ? (
            <p className="text-sm text-danger">{t('providers.quota.unavailable')}</p>
          ) : null}
          {snapshot.plan ? (
            <p className="text-sm">
              <span className="text-dim">{t('providers.quota.plan')}</span> {snapshot.plan}
            </p>
          ) : null}
          {planWindows.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {planWindows.map((w) => (
                <WindowRow key={`${w.scope ?? ''}:${w.id}`} window={w} />
              ))}
            </ul>
          ) : null}
          {snapshot.balance?.length ? (
            <div>
              <p className="label">{t('providers.quota.balance')}</p>
              <ul className="flex flex-col gap-1">
                {snapshot.balance.map((b, i) => (
                  <BalanceRow key={`${b.kind ?? ''}:${b.label ?? ''}:${i}`} balance={b} />
                ))}
              </ul>
              {firstBalance ? (
                <p className="hint">
                  {t('providers.quota.origin', {
                    source: sourceLabel(firstBalance.source),
                    age: formatTimeAgo(firstBalance.observedAt) ?? '',
                  })}
                </p>
              ) : null}
            </div>
          ) : null}
          {snapshot.spend ? (
            <SpendBlock spend={snapshot.spend} limitKnown={!!data?.adminKey?.configured} />
          ) : null}
          {snapshot.usage ? <UsageBlock usage={snapshot.usage} /> : null}
          {rateWindows.length > 0 ? (
            <div>
              <button
                type="button"
                className="text-sm text-dim underline"
                onClick={() => setShowRates((v) => !v)}
                aria-expanded={showRates}
              >
                {showRates
                  ? t('providers.quota.hideRates')
                  : t('providers.quota.showRates', { count: String(rateWindows.length) })}
              </button>
              {showRates ? (
                <ul className="mt-2 flex flex-col gap-2">
                  {rateWindows.map((w) => (
                    <WindowRow key={`${w.scope ?? ''}:${w.id}`} window={w} />
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {snapshot.poll && !snapshot.poll.ok ? (
            <p className="hint">
              {snapshot.poll.status === 'unavailable'
                ? t('providers.quota.pollUnavailable')
                : t('providers.quota.pollFailed')}
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}
