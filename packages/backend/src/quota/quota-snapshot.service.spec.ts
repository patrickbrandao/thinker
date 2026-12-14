import { QuotaSnapshotService } from './quota-snapshot.service';

function makeRepo() {
  return {
    upsert: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue([]),
  };
}

const REF = {
  connectionId: 'conn-1',
  tenantId: 'tenant-1',
  provider: 'anthropic',
  authType: 'subscription',
  model: 'claude-sonnet-4-5',
};

function claudeHeaders(utilization: string): Headers {
  return new Headers({
    'anthropic-ratelimit-unified-5h-utilization': utilization,
    'anthropic-ratelimit-unified-5h-reset': '1893456000',
    'anthropic-ratelimit-unified-5h-status': 'allowed',
  });
}

describe('QuotaSnapshotService', () => {
  let repo: ReturnType<typeof makeRepo>;
  let service: QuotaSnapshotService;

  beforeEach(() => {
    repo = makeRepo();
    service = new QuotaSnapshotService(repo as never);
  });

  afterEach(() => service.onModuleDestroy());

  it('folds response headers into the snapshot without touching the database', async () => {
    service.observeHeaders(REF, claudeHeaders('0.42'));
    expect(repo.upsert).not.toHaveBeenCalled();
    const snapshot = await service.get('tenant-1', 'conn-1');
    expect(snapshot?.windows).toHaveLength(1);
    expect(snapshot?.windows[0].usedPercent).toBeCloseTo(42);
    expect(snapshot?.windows[0].source).toBe('headers');
    expect(repo.findOne).not.toHaveBeenCalled();
  });

  it('ignores responses without quota headers and incomplete refs', async () => {
    service.observeHeaders(REF, new Headers({ 'content-type': 'application/json' }));
    service.observeHeaders({ ...REF, connectionId: undefined }, claudeHeaders('0.5'));
    service.observeHeaders({ ...REF, tenantId: undefined }, claudeHeaders('0.5'));
    await service.flush(true);
    expect(repo.upsert).not.toHaveBeenCalled();
  });

  it('never returns a snapshot to another tenant', async () => {
    service.observeHeaders(REF, claudeHeaders('0.42'));
    expect(await service.get('tenant-2', 'conn-1')).toBeNull();
  });

  it('persists a changed snapshot once per flush', async () => {
    service.observeHeaders(REF, claudeHeaders('0.42'));
    service.observeHeaders(REF, claudeHeaders('0.43'));
    await service.flush(true);
    await service.flush(true);
    expect(repo.upsert).toHaveBeenCalledTimes(1);
    expect(repo.upsert.mock.calls[0][0]).toMatchObject({
      tenant_provider_id: 'conn-1',
      tenant_id: 'tenant-1',
    });
  });

  it('throttles writes: a second change right after a write waits', async () => {
    service.observeHeaders(REF, claudeHeaders('0.42'));
    await service.flush(true);
    service.observeHeaders(REF, claudeHeaders('0.50'));
    await service.flush();
    expect(repo.upsert).toHaveBeenCalledTimes(1);
  });

  it('drops a snapshot whose connection no longer exists', async () => {
    repo.upsert.mockRejectedValueOnce(new Error('foreign key'));
    service.observeHeaders(REF, claudeHeaders('0.42'));
    await service.flush(true);
    expect(await service.get('tenant-1', 'conn-1')).toBeNull();
  });

  it('loads a stored snapshot from the database on first read', async () => {
    const stored = { connectionId: 'conn-9', windows: [] };
    repo.findOne.mockResolvedValueOnce({ tenant_provider_id: 'conn-9', snapshot: stored });
    expect(await service.get('tenant-1', 'conn-9')).toBe(stored);
    await service.get('tenant-1', 'conn-9');
    expect(repo.findOne).toHaveBeenCalledTimes(1);
  });
});
