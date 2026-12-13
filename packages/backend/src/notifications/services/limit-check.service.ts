import { Injectable, Logger } from '@nestjs/common';
import { NotificationRulesService } from './notification-rules.service';
import { NotificationLogService, formatNotificationTimestamp } from './notification-log.service';
import { TriggerSignalService } from '../../common/services/trigger-signal.service';
import {
  computePeriodBoundaries,
  computePeriodResetDate,
  PeriodBoundaries,
} from '../../common/utils/period.util';

interface BlockRule {
  id: string;
  tenant_id: string;
  agent_name: string;
  metric_type: 'tokens' | 'cost';
  threshold: number;
  period: 'hour' | 'day' | 'week' | 'month';
}

/** One hard limit of a harness and what it has consumed in the current period. */
export interface LimitWindow {
  metricType: 'tokens' | 'cost';
  period: 'hour' | 'day' | 'week' | 'month';
  threshold: number;
  actual: number;
  /** Local-time instant the period resets. */
  resetAt: Date;
}

const PERIOD_MINUTES: Record<LimitWindow['period'], number> = {
  hour: 60,
  day: 1440,
  week: 10080,
  month: 43200,
};

export const limitWindowMinutes = (period: LimitWindow['period']): number =>
  PERIOD_MINUTES[period] ?? 60;

const LIMIT_WINDOW_TTL_MS = 30_000;

export interface LimitExceeded {
  ruleId: string;
  metricType: 'tokens' | 'cost';
  threshold: number;
  actual: number;
  period: string;
}

@Injectable()
export class LimitCheckService {
  private readonly logger = new Logger(LimitCheckService.name);

  constructor(
    private readonly rulesService: NotificationRulesService,
    private readonly notificationLog: NotificationLogService,
    private readonly triggerSignals: TriggerSignalService,
  ) {}

  /**
   * The hard limit the harness is over, or null. A `cost` result lets the
   * caller still serve zero-cost routes; any `tokens` result blocks.
   */
  async checkLimits(tenantId: string, agentName: string): Promise<LimitExceeded | null> {
    // Hard limits are an enforcement boundary. Read both the rules and their
    // current consumption for every provider request so changes made through a
    // different backend replica take effect on the next request.
    const rules = await this.rulesService.getActiveBlockRules(tenantId, agentName);
    if (rules.length === 0) return null;

    // Fix each period's window once per request. periodEnd is "now" with
    // millisecond precision, so recomputing it after an awaited query would
    // give every rule a different window and defeat the consumption reuse.
    const boundariesByPeriod = new Map<string, PeriodBoundaries>();
    for (const rule of rules) {
      if (!boundariesByPeriod.has(rule.period)) {
        boundariesByPeriod.set(rule.period, computePeriodBoundaries(rule.period));
      }
    }

    // A token limit blocks everything, so it wins over a cost limit; a cost
    // limit only narrows the chain to zero-cost routes (#761), so every rule
    // is checked before settling on one.
    let costExceeded: LimitExceeded | null = null;
    const consumptionByMetricAndPeriod = new Map<string, number>();
    for (const rule of rules) {
      if (costExceeded && rule.metric_type === 'cost') continue;
      const { periodStart, periodEnd } = boundariesByPeriod.get(rule.period)!;
      const consumptionKey = `${rule.metric_type}:${rule.period}`;
      let actual = consumptionByMetricAndPeriod.get(consumptionKey);
      if (actual === undefined) {
        actual = await this.rulesService.getConsumption(
          tenantId,
          agentName,
          rule.metric_type,
          periodStart,
          periodEnd,
        );
        consumptionByMetricAndPeriod.set(consumptionKey, actual);
      }

      if (actual >= rule.threshold) {
        this.notifyLimitExceeded(rule, actual, periodStart, periodEnd).catch((err) => {
          this.logger.error(`Failed to send block notification for rule ${rule.id}: ${err}`);
        });

        const exceeded: LimitExceeded = {
          ruleId: rule.id,
          metricType: rule.metric_type,
          threshold: rule.threshold,
          actual,
          period: rule.period,
        };
        if (rule.metric_type !== 'cost') return exceeded;
        costExceeded = exceeded;
      }
    }

    return costExceeded;
  }

  private readonly windowCache = new Map<string, { at: number; windows: LimitWindow[] }>();

  /**
   * Every hard limit of the harness with its current consumption, the most
   * consumed first. Informational (status headers), so it is cached for a
   * short time; enforcement always goes through `checkLimits`.
   */
  async limitWindows(tenantId: string, agentName: string): Promise<LimitWindow[]> {
    const key = `${tenantId}:${agentName}`;
    const cached = this.windowCache.get(key);
    if (cached && Date.now() - cached.at < LIMIT_WINDOW_TTL_MS) return cached.windows;
    const rules = (await this.rulesService.getActiveBlockRules(tenantId, agentName)) as BlockRule[];
    const consumption = new Map<string, number>();
    const windows: LimitWindow[] = [];
    for (const rule of rules) {
      const { periodStart, periodEnd } = computePeriodBoundaries(rule.period);
      const consumptionKey = `${rule.metric_type}:${rule.period}`;
      let actual = consumption.get(consumptionKey);
      if (actual === undefined) {
        actual = await this.rulesService.getConsumption(
          tenantId,
          agentName,
          rule.metric_type,
          periodStart,
          periodEnd,
        );
        consumption.set(consumptionKey, actual);
      }
      windows.push({
        metricType: rule.metric_type,
        period: rule.period,
        threshold: Number(rule.threshold),
        actual,
        resetAt: new Date(computePeriodResetDate(rule.period).replace(' ', 'T')),
      });
    }
    const used = (w: LimitWindow) => (w.threshold > 0 ? w.actual / w.threshold : 0);
    windows.sort((a, b) => used(b) - used(a));
    if (this.windowCache.size > 2000) this.windowCache.clear();
    this.windowCache.set(key, { at: Date.now(), windows });
    return windows;
  }

  /** What the harness spent this calendar month and its monthly cost limit (null: none). */
  async monthlyCost(
    tenantId: string,
    agentName: string,
  ): Promise<{ used: number; limit: number | null; periodStart: Date; periodEnd: Date }> {
    const now = new Date();
    const { periodStart, periodEnd } = computePeriodBoundaries('month');
    const rules = (await this.rulesService.getActiveBlockRules(tenantId, agentName)) as BlockRule[];
    const limits = rules
      .filter((r) => r.metric_type === 'cost' && r.period === 'month')
      .map((r) => Number(r.threshold))
      .filter((n) => Number.isFinite(n) && n > 0);
    const used = await this.rulesService.getConsumption(
      tenantId,
      agentName,
      'cost',
      periodStart,
      periodEnd,
    );
    return {
      used: Number(used) || 0,
      limit: limits.length > 0 ? Math.min(...limits) : null,
      periodStart: new Date(now.getFullYear(), now.getMonth(), 1),
      periodEnd: new Date(now.getFullYear(), now.getMonth() + 1, 1),
    };
  }

  private async notifyLimitExceeded(
    rule: BlockRule,
    actual: number,
    periodStart: string,
    periodEnd: string,
  ): Promise<void> {
    if (await this.notificationLog.hasAlreadySent(rule.id, periodStart, 'hard')) return;

    const now = formatNotificationTimestamp();
    await this.notificationLog.insertLog({
      ruleId: rule.id,
      alertType: 'hard',
      periodStart,
      periodEnd,
      actualValue: actual,
      thresholdValue: rule.threshold,
      metricType: rule.metric_type,
      agentName: rule.agent_name,
      sentAt: now,
    });

    // Delivery goes through the harness's event triggers (limit.block).
    this.triggerSignals.emit({
      kind: 'limit',
      tenantId: rule.tenant_id,
      agentName: rule.agent_name,
      alertType: 'hard',
      ruleId: rule.id,
      metric: rule.metric_type,
      threshold: Number(rule.threshold),
      actual,
      period: rule.period,
      periodStart,
      periodEnd,
      periodReset: computePeriodResetDate(rule.period),
    });
  }
}
