import { Logger } from '@nestjs/common';
import { LEGACY_RECORDING_PREFIX } from '../config/recording-retention';
import { RequestRecordingRetentionService } from './request-recording-retention.service';

describe('RequestRecordingRetentionService', () => {
  const query = jest.fn();
  const connect = jest.fn();
  const release = jest.fn();
  const queryRunner = { query, connect, release };
  const createQueryRunner = jest.fn(() => queryRunner);
  const get = jest.fn();
  const storage: { delete: jest.Mock; backend: 'filesystem' | 's3' | null } = {
    delete: jest.fn(),
    backend: 'filesystem',
  };
  let service: RequestRecordingRetentionService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    get.mockReturnValue(null);
    connect.mockResolvedValue(undefined);
    release.mockResolvedValue(undefined);
    storage.delete.mockResolvedValue(undefined);
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) return [{ acquired: true }];
      if (sql.includes('pg_advisory_unlock')) return [{ unlocked: true }];
      if (sql.includes('UPDATE agent_messages')) {
        return [[{ id: 'attempt-1' }], 1];
      }
      return [];
    });
    service = new RequestRecordingRetentionService(
      { createQueryRunner } as never,
      { get } as never,
      storage as never,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('deletes recordings older than the 30-day default, storage object first', async () => {
    const expired = {
      attempt_id: 'attempt-1',
      storage_key: 'request-recordings/v1/attempt-1.json.gz',
    };
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) return [{ acquired: true }];
      if (sql.includes('FROM agent_messages')) return [expired];
      if (sql.includes('UPDATE agent_messages')) {
        return [[{ id: 'attempt-1' }], 1];
      }
      return [];
    });

    await expect(service.deleteExpiredRecordings()).resolves.toBe(1);

    const select = query.mock.calls.find(([sql]) => String(sql).includes('FROM agent_messages'));
    expect(select).toBeDefined();
    expect(select![0]).toContain('COALESCE(a.log_retention_days, t.log_retention_days, $1)');
    expect(select![0]).toContain("m.timestamp < CURRENT_TIMESTAMP - ($2 * INTERVAL '1 day')");
    expect(select![0]).toContain('(m.timestamp, m.id) > ($4::timestamp, $5::varchar)');
    expect(select![1]).toEqual([30, 30, 1000, null, null]);
    expect(storage.delete).toHaveBeenCalledWith(expired.storage_key);
    const deleteCall = query.mock.calls.findIndex(([sql]) =>
      String(sql).includes('UPDATE agent_messages'),
    );
    expect(storage.delete.mock.invocationCallOrder[0]).toBeLessThan(
      query.mock.invocationCallOrder[deleteCall]!,
    );
  });

  it('uses the global retention override when configured', async () => {
    get.mockReturnValue(7);
    service = new RequestRecordingRetentionService(
      { createQueryRunner } as never,
      { get } as never,
      storage as never,
    );

    await expect(service.deleteExpiredRecordings()).resolves.toBe(0);

    expect(query).toHaveBeenCalledWith(expect.stringContaining('FROM agent_messages'), [7, 7]);
  });

  it('logs the effective retention and storage backend at boot', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    get.mockReturnValue(7);
    storage.backend = 's3';
    service = new RequestRecordingRetentionService(
      { createQueryRunner } as never,
      { get } as never,
      storage as never,
    );

    service.onApplicationBootstrap();

    expect(log).toHaveBeenCalledWith('Request recordings: retention 7 days, storage s3');
    storage.backend = 'filesystem';
  });

  it('logs an unavailable backend and warns about legacy variable names', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const legacyName = `${LEGACY_RECORDING_PREFIX}STORAGE`;
    process.env[legacyName] = 's3';
    storage.backend = null;
    try {
      service.onApplicationBootstrap();
    } finally {
      delete process.env[legacyName];
      storage.backend = 'filesystem';
    }

    expect(log).toHaveBeenCalledWith('Request recordings: retention 30 days, storage unavailable');
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`${legacyName} -> THINKER_RECORDING_STORAGE`),
    );
  });

  it('strips expired request and attempt logs in batches, keeping the rows', async () => {
    let requestBatches = 0;
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) return [{ acquired: true }];
      if (sql.includes('UPDATE requests')) {
        requestBatches++;
        const size = requestBatches === 1 ? 5000 : 3;
        return [Array.from({ length: size }, (_, i) => ({ id: `r${i}` })), size];
      }
      return [];
    });

    await service.deleteExpiredRecordings();

    expect(requestBatches).toBe(2);
    const strip = query.mock.calls.find(([sql]) => String(sql).includes('UPDATE requests'));
    expect(strip![0]).toContain(
      'SET request_headers = NULL, request_params = NULL, timeline = NULL, caller_attribution =',
    );
    for (const key of ['clientIp', 'clientIpSource', 'peerIp', 'peerPort', 'userAgent']) {
      expect(strip![0]).toContain(`'${key}'`);
    }
    expect(strip![0]).not.toMatch(/DELETE/);
    expect(strip![0]).toContain('ORDER BY r.timestamp ASC');
    expect(strip![0]).toContain("r.timestamp < CURRENT_TIMESTAMP - ($2 * INTERVAL '1 day')");
    expect(strip![1]).toEqual([30, 30]);
    const attemptStrip = query.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE agent_messages SET request_headers = NULL'),
    );
    expect(attemptStrip).toBeDefined();
    expect(attemptStrip![0]).toContain('ORDER BY m.timestamp ASC');
    expect(attemptStrip![0]).toContain("m.timestamp < CURRENT_TIMESTAMP - ($2 * INTERVAL '1 day')");
    expect(attemptStrip![0]).toContain('caller_attribution =');
    for (const key of ['clientIp', 'clientIpSource', 'peerIp', 'peerPort', 'userAgent']) {
      expect(attemptStrip![0]).toContain(`'${key}'`);
    }
  });

  it('does no work when another replica owns the advisory lock', async () => {
    query.mockResolvedValueOnce([{ acquired: false }]);

    await expect(service.deleteExpiredRecordings()).resolves.toBe(0);

    expect(storage.delete).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalled();
  });

  it('keeps metadata when object deletion fails so cleanup can retry', async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) return [{ acquired: true }];
      if (sql.includes('FROM agent_messages')) {
        return [
          {
            attempt_id: 'attempt-1',
            storage_key: 'request-recordings/v1/attempt-1.json.gz',
          },
        ];
      }
      return [];
    });
    storage.delete.mockRejectedValue(new Error('bucket offline'));

    await expect(service.deleteExpiredRecordings()).resolves.toBe(0);

    expect(query.mock.calls.some(([sql]) => String(sql).includes('SET recording_key = NULL'))).toBe(
      false,
    );
  });

  it('advances the keyset cursor past 1000 failing recordings so newer expired recordings are still deleted (082)', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const firstBatch = Array.from({ length: 1000 }, (_, i) => ({
      attempt_id: `fail-${String(i).padStart(4, '0')}`,
      storage_key: `key-fail-${i}`,
      attempt_timestamp: '2025-01-01T00:00:00.000Z',
    }));
    const secondBatch = [
      {
        attempt_id: 'ok-1',
        storage_key: 'key-ok-1',
        attempt_timestamp: '2025-01-02T00:00:00.000Z',
      },
    ];
    let selectCalls = 0;
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) return [{ acquired: true }];
      if (sql.includes('SELECT m.id AS attempt_id')) {
        selectCalls++;
        return selectCalls === 1 ? firstBatch : secondBatch;
      }
      if (sql.includes('SET recording_key = NULL')) return [[{ id: 'ok-1' }], 1];
      return [];
    });
    storage.delete.mockImplementation(async (key: string) => {
      if (key.startsWith('key-fail-')) throw new Error('legacy s3 error');
    });

    await expect(service.deleteExpiredRecordings()).resolves.toBe(1);

    const selectQueries = query.mock.calls.filter(([sql]) =>
      String(sql).includes('SELECT m.id AS attempt_id'),
    );
    expect(selectQueries).toHaveLength(2);
    expect(selectQueries[0]![1]).toEqual([30, 30, 1000, null, null]);
    expect(selectQueries[1]![1]).toEqual([30, 30, 1000, '2025-01-01T00:00:00.000Z', 'fail-0999']);
    const deleteWarnings = warn.mock.calls.filter(([msg]) =>
      String(msg).includes('Could not delete Provider Attempt recording'),
    );
    expect(deleteWarnings).toHaveLength(1000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 stalled batch(es)'));
  });

  it('logs and swallows cleanup failures', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    query.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(service.deleteExpiredRecordings()).resolves.toBe(0);

    expect(error).toHaveBeenCalledWith('Request recording retention failed: database unavailable');
    expect(release).toHaveBeenCalled();
  });

  it('logs non-Error cleanup failures', async () => {
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    query.mockRejectedValueOnce('offline');

    await expect(service.deleteExpiredRecordings()).resolves.toBe(0);

    expect(error).toHaveBeenCalledWith('Request recording retention failed: offline');
  });

  it('purges invalid-key requests past their own retention in hours', async () => {
    const settings = {
      invalidKeyPolicy: () => ({ record: true, retentionHours: 6, maxRowsPerHour: 20 }),
    };
    service = new RequestRecordingRetentionService(
      { createQueryRunner } as never,
      { get } as never,
      storage as never,
      settings as never,
    );
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) return [{ acquired: true }];
      if (sql.includes('DELETE FROM invalid_key_requests')) return [[{ id: 'a' }, { id: 'b' }], 2];
      return [];
    });

    await expect(service.deleteExpiredInvalidKeyRequests()).resolves.toBe(2);

    const purge = query.mock.calls.find(([sql]) =>
      String(sql).includes('DELETE FROM invalid_key_requests'),
    );
    expect(purge![0]).toContain("$1 * INTERVAL '1 hour'");
    expect(purge![1]).toEqual([6]);
    expect(query.mock.calls.some(([sql]) => String(sql).includes('pg_advisory_unlock'))).toBe(true);
  });

  it('logs batch counts and duration and raises a maintenance.stalled alert when a batch makes no progress', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const alerts = { record: jest.fn() };
    service = new RequestRecordingRetentionService(
      { createQueryRunner } as never,
      { get } as never,
      storage as never,
      undefined,
      alerts as never,
    );
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_try_advisory_lock')) return [{ acquired: true }];
      if (sql.includes('SELECT m.id AS attempt_id')) {
        return [
          {
            attempt_id: 'stuck-1',
            storage_key: 'key-stuck-1',
            attempt_timestamp: '2025-01-01T00:00:00.000Z',
          },
        ];
      }
      return [];
    });
    storage.delete.mockRejectedValue(new Error('storage offline'));

    await expect(service.deleteExpiredRecordings()).resolves.toBe(0);

    expect(alerts.record).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: null,
        level: 'warning',
        type: 'maintenance.stalled',
        dedupeKey: 'maintenance.stalled:recording-retention',
      }),
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('stalled batch(es)'));
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/Retention run finished in \d+ms/));
  });
});
