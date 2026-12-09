import type { MouseEvent } from 'react';
import { MoreVertical, TriangleAlert } from 'lucide-react';
import AlertIcon from './AlertIcon.js';
import LimitIcon from './LimitIcon.js';
import { EmptyState, IconButton, Panel, Skel, cx } from './ui.js';
import type { NotificationRule } from '../services/api.js';
import { intlLocale, t, tMaybe } from '../i18n/index.js';
import { usd } from '../services/formatters.js';

function formatValue(rule: NotificationRule, value: number): string {
  if (rule.metric_type === 'cost') return usd(Number(value), 2);
  return t('limits.tokensValue', { value: Math.round(Number(value)).toLocaleString(intlLocale()) });
}

function formatThreshold(rule: NotificationRule): string {
  return formatValue(rule, rule.threshold);
}

/** Budget summary of one rule: used / limit, the percentage and a bar. */
function Budget({ rule }: { rule: NotificationRule }) {
  if (rule.current_value == null || rule.percent_used == null) {
    return <span className="text-muted">—</span>;
  }
  const percent = rule.percent_used;
  const bar = percent >= 100 ? 'bg-danger' : percent >= 80 ? 'bg-warn' : 'bg-accent';
  return (
    <div className="min-w-[140px]">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-dim">
          {t('limits.table.budgetOf', {
            used: formatValue(rule, rule.current_value),
            limit: formatThreshold(rule),
          })}
        </span>
        <span className="font-mono text-ink">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={t('limits.table.budget')}
        aria-valuenow={Math.min(percent, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-s3"
      >
        <div className={cx('h-full', bar)} style={{ width: `${Math.min(percent, 100)}%` }} />
      </div>
    </div>
  );
}

/** Localized period label ("Per day"), or undefined for an unknown period. */
function periodLabel(period: string): string | undefined {
  return tMaybe(`limits.period.${period}`);
}

interface LimitRuleTableProps {
  rules: NotificationRule[] | undefined;
  loading: boolean;
  hasProvider: boolean;
  onToggleMenu: (ruleId: string, e: MouseEvent<HTMLButtonElement>) => void;
}

const hasEmailAction = (action: string) => action === 'notify' || action === 'both';
const hasBlockAction = (action: string) => action === 'block' || action === 'both';

function Head() {
  return (
    <thead>
      <tr>
        <th>{t('limits.table.type')}</th>
        <th>{t('limits.table.threshold')}</th>
        <th>{t('limits.table.budget')}</th>
        <th className="num">{t('limits.table.triggered')}</th>
        <th className="text-right">{t('limits.table.actions')}</th>
      </tr>
    </thead>
  );
}

export default function LimitRuleTable({
  rules,
  loading,
  hasProvider,
  onToggleMenu,
}: LimitRuleTableProps) {
  const list = rules ?? [];
  return (
    <Panel title={t('limits.table.title')} bodyClassName="p-0">
      {loading ? (
        <div className="overflow-x-auto">
          <table className="data">
            <Head />
            <tbody>
              {[1, 2, 3].map((i) => (
                <tr key={i}>
                  <td>
                    <Skel width={28} height={12} />
                  </td>
                  <td>
                    <Skel width={80} height={12} />
                  </td>
                  <td>
                    <Skel width={120} height={12} />
                  </td>
                  <td className="num">
                    <Skel width={20} height={12} />
                  </td>
                  <td className="text-right">
                    <Skel width={16} height={12} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          title={t('limits.table.emptyTitle')}
          description={t('limits.table.emptyBody')}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="data">
            <Head />
            <tbody>
              {list.map((rule) => {
                const action = rule.action ?? 'notify';
                return (
                  <tr key={rule.id} className={cx(!rule.is_active && 'is-off')}>
                    <td>
                      <div className="flex items-center gap-1.5">
                        {hasEmailAction(action) ? (
                          <span
                            className="limit-type-icon inline-flex text-muted"
                            title={t('limits.table.emailAlert')}
                          >
                            <AlertIcon size={14} />
                          </span>
                        ) : null}
                        {hasBlockAction(action) ? (
                          <span
                            className="limit-type-icon inline-flex text-muted"
                            title={t('limits.table.hardLimit')}
                          >
                            <LimitIcon size={14} />
                          </span>
                        ) : null}
                        {hasEmailAction(action) && !hasProvider ? (
                          <span className="badge is-warn">
                            <TriangleAlert className="size-3" aria-hidden="true" />
                            {t('limits.table.noProvider')}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <span className="font-mono text-ink">{formatThreshold(rule)}</span>{' '}
                      <span className="text-muted">
                        {(periodLabel(rule.period) ?? rule.period).toLowerCase()}
                      </span>
                      {rule.warning_thresholds?.length ? (
                        <div className="hint">
                          {t('limits.table.warningsAt', {
                            list: rule.warning_thresholds.map((p) => `${p}%`).join(', '),
                          })}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <Budget rule={rule} />
                    </td>
                    <td className="num">{rule.trigger_count ?? 0}</td>
                    <td>
                      <div className="row-actions">
                        <IconButton
                          label={t('limits.table.ruleOptions')}
                          onClick={(e) => onToggleMenu(rule.id, e)}
                        >
                          <MoreVertical aria-hidden="true" />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export { formatThreshold, periodLabel };
