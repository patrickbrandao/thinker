import { NotificationCronService } from './notification-cron.service';
import type { NotificationRulesService } from './notification-rules.service';
import type { NotificationLogService } from './notification-log.service';
import type { TriggerSignalService } from '../../common/services/trigger-signal.service';

/** Percent warnings (#765): each level fires once per rule and period. */
describe('NotificationCronService percent warnings', () => {
  const rule = {
    id: 'rule-1',
    tenant_id: 'tenant-1',
    agent_name: 'my-agent',
    metric_type: 'cost' as const,
    threshold: 10,
    period: 'day' as const,
    action: 'block' as const,
    warning_thresholds: [50, 80, 100],
  };

  function setup(rules: unknown[]) {
    let consumption = 0;
    // In-memory notification_logs keyed like the unique index.
    const sent = new Set<string>();
    const log = {
      hasAlreadySent: jest.fn(async (ruleId: string, periodStart: string, type: string) =>
        sent.has(`${ruleId}|${periodStart}|${type}`),
      ),
      insertLog: jest.fn(async (p: { ruleId: string; periodStart: string; alertType: string }) => {
        sent.add(`${p.ruleId}|${p.periodStart}|${p.alertType}`);
      }),
    };
    const emit = jest.fn();
    const rulesService = {
      getAllActiveRules: jest.fn().mockResolvedValue(rules),
      getActiveRulesForTenant: jest.fn().mockResolvedValue(rules),
      getConsumption: jest.fn(async () => consumption),
    };
    const service = new NotificationCronService(
      rulesService as unknown as NotificationRulesService,
      log as unknown as NotificationLogService,
      { emit } as unknown as TriggerSignalService,
    );
    return {
      service,
      emit,
      log,
      use: (value: number) => {
        consumption = value;
      },
    };
  }

  it('fires each level once per period, as it is crossed', async () => {
    const { service, emit, use } = setup([rule]);

    use(4);
    expect(await service.checkThresholds()).toBe(0);

    use(5);
    expect(await service.checkThresholds()).toBe(1);
    expect(emit).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'limit', alertType: 'soft', warningPercent: 50 }),
    );

    // Same level again in the same period: nothing new.
    use(6);
    expect(await service.checkThresholds()).toBe(0);

    use(8.5);
    expect(await service.checkThresholds()).toBe(1);
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ warningPercent: 80 }));

    // A block-only rule has no overflow alert, so 100% is a warning of its own.
    use(10);
    expect(await service.checkThresholds()).toBe(1);
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ warningPercent: 100 }));

    use(12);
    expect(await service.checkThresholds()).toBe(0);
    expect(emit).toHaveBeenCalledTimes(3);
  });

  it('sends only the highest level when several are crossed at once', async () => {
    const { service, emit, log, use } = setup([rule]);
    use(9);
    expect(await service.checkThresholds()).toBe(1);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ warningPercent: 80 }));
    // 50% is logged as sent so it never fires later in the period.
    expect(log.insertLog.mock.calls.map((c) => c[0].alertType)).toEqual(['warn50', 'warn80']);
  });

  it('leaves 100% to the overflow alert on a notify rule', async () => {
    const { service, emit, use } = setup([{ ...rule, action: 'notify' }]);
    use(10);
    await service.checkThresholds();
    const signals = emit.mock.calls.map((c) => c[0]);
    expect(signals.filter((s) => s.warningPercent === 100)).toHaveLength(0);
    expect(signals.filter((s) => s.warningPercent === undefined)).toHaveLength(1);
    expect(signals.filter((s) => s.warningPercent === 80)).toHaveLength(1);
  });

  it('a rule without warnings behaves as before', async () => {
    const { service, emit, use } = setup([{ ...rule, warning_thresholds: [] }]);
    use(9.9);
    expect(await service.checkThresholds()).toBe(0);
    expect(emit).not.toHaveBeenCalled();
  });
});
