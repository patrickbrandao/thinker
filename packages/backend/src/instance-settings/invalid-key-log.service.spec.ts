import { InvalidKeyLogService, OVERFLOW_FINGERPRINT } from './invalid-key-log.service';
import {
  parseInvalidKeyPolicy,
  resolveInvalidKeyPolicy,
  validateInvalidKeySettings,
  type InvalidKeyPolicy,
} from './invalid-key-settings';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 9, 10, 0, 0);

/** The rows of the last upsert, 12 params per row. */
function writtenRows(query: jest.Mock) {
  const [, params] = query.mock.calls.at(-1) as [string, unknown[]];
  const rows = [];
  for (let i = 0; i < params.length; i += 12) {
    rows.push({
      clientIp: params[i + 4],
      fingerprint: params[i + 5],
      kind: params[i + 6],
      code: params[i + 7],
      count: params[i + 8],
    });
  }
  return rows;
}

describe('invalid-key handling', () => {
  describe('settings', () => {
    it('defaults to recording, 24 h and 20 rows per origin per hour', () => {
      expect(parseInvalidKeyPolicy({})).toEqual({
        record: true,
        retentionHours: 24,
        maxRowsPerHour: 20,
      });
    });

    it('reads the THINKER_INVALID_KEY_* variables and ignores bad values', () => {
      expect(
        parseInvalidKeyPolicy({
          THINKER_INVALID_KEY_RECORD: 'false',
          THINKER_INVALID_KEY_RETENTION_HOURS: '6',
          THINKER_INVALID_KEY_MAX_ROWS_PER_HOUR: '99999',
        }),
      ).toEqual({ record: false, retentionHours: 6, maxRowsPerHour: 20 });
    });

    it('lets the instance setting override each field', () => {
      const base = parseInvalidKeyPolicy({});
      expect(resolveInvalidKeyPolicy(base, { retention_hours: 2 })).toEqual({
        ...base,
        retentionHours: 2,
      });
      expect(validateInvalidKeySettings({ retention_hours: 0 }).ok).toBe(false);
      expect(validateInvalidKeySettings({ record: 'yes' }).ok).toBe(false);
      expect(validateInvalidKeySettings({ record: false, max_rows_per_hour: 5 })).toEqual({
        ok: true,
        value: { record: false, max_rows_per_hour: 5 },
      });
    });
  });

  describe('InvalidKeyLogService', () => {
    let policy: InvalidKeyPolicy;
    let query: jest.Mock;
    let service: InvalidKeyLogService;

    beforeEach(() => {
      policy = { record: true, retentionHours: 24, maxRowsPerHour: 2 };
      query = jest.fn().mockResolvedValue([]);
      service = new InvalidKeyLogService(
        { query } as never,
        { invalidKeyPolicy: () => policy } as never,
      );
    });

    it('aggregates repeats of one origin and key into one counted row', async () => {
      for (let i = 0; i < 50; i++) {
        service.note({ clientIp: '10.0.0.1', token: 'thk_wrong', errorCode: 'M005', at: T0 + i });
      }
      await service.flush();
      expect(query).toHaveBeenCalledTimes(1);
      const rows = writtenRows(query);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        clientIp: '10.0.0.1',
        kind: 'thinker',
        code: 'M005',
        count: 50,
      });
      expect(rows[0].fingerprint).toMatch(/^[0-9a-f]{24}$/);
      expect(String(query.mock.calls[0][0])).toContain('ON CONFLICT');
      // Never the token itself.
      expect(JSON.stringify(query.mock.calls[0][1])).not.toContain('thk_wrong');
    });

    it('folds an origin past its row limit into one overflow row', async () => {
      for (let i = 0; i < 6; i++) {
        service.note({ clientIp: '10.0.0.2', token: `sk-${i}`, errorCode: 'M003', at: T0 });
      }
      service.note({ clientIp: '10.0.0.3', errorCode: 'M001', at: T0 });
      await service.flush();
      const rows = writtenRows(query);
      const noisy = rows.filter((r) => r.clientIp === '10.0.0.2');
      expect(noisy).toHaveLength(3);
      expect(noisy.find((r) => r.fingerprint === OVERFLOW_FINGERPRINT)).toMatchObject({
        kind: 'overflow',
        count: 4,
      });
      expect(rows.find((r) => r.clientIp === '10.0.0.3')).toMatchObject({
        kind: 'missing',
        fingerprint: '',
        count: 1,
      });
    });

    it('gives each origin a fresh allowance every hour', async () => {
      for (let i = 0; i < 3; i++) {
        service.note({ clientIp: '10.0.0.2', token: `a${i}`, errorCode: 'M003', at: T0 });
      }
      for (let i = 0; i < 2; i++) {
        service.note({ clientIp: '10.0.0.2', token: `b${i}`, errorCode: 'M003', at: T0 + HOUR });
      }
      await service.flush();
      const rows = writtenRows(query);
      expect(rows.filter((r) => r.fingerprint === OVERFLOW_FINGERPRINT)).toHaveLength(1);
      expect(rows).toHaveLength(5);
    });

    it('records nothing when switched off', async () => {
      policy = { ...policy, record: false };
      service.note({ clientIp: '10.0.0.1', errorCode: 'M001', at: T0 });
      await service.flush();
      expect(query).not.toHaveBeenCalled();
    });
  });
});
