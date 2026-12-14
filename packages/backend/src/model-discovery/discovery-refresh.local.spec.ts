import type { TenantProvider } from '../entities/tenant-provider.entity';
import { DiscoveryRefreshService } from './discovery-refresh.service';

/** The reads of registered local servers; cloud discovery has its own rules. */
describe('DiscoveryRefreshService for local servers', () => {
  const connection = (id: string, provider: string) =>
    ({ id, provider, tenant_id: 't1', is_active: true }) as TenantProvider;
  const signal = (over: object = {}) =>
    ({
      kind: 'attempt',
      tenantId: 't1',
      tenantProviderId: 'c1',
      provider: 'custom:u1',
      ok: true,
      errorCode: null,
      errorMessage: null,
      httpStatus: 200,
      ...over,
    }) as never;

  function setup(connections = [connection('c1', 'custom:u1')]) {
    let clock = 1_000_000;
    const repo = {
      find: jest.fn().mockResolvedValue(connections),
      findOne: jest.fn().mockResolvedValue(connections[0]),
    };
    const local = { refresh: jest.fn().mockResolvedValue(null) };
    const discovery = { discoverModels: jest.fn() };
    class Testable extends DiscoveryRefreshService {
      protected now() {
        return clock;
      }
    }
    const service = new Testable(repo as never, discovery as never, undefined, local as never);
    return { service, repo, local, discovery, advance: (ms: number) => (clock += ms) };
  }

  it('reads each server once per round, even with several keys or a failing one', async () => {
    const { service, local } = setup([
      connection('c1', 'custom:u1'),
      connection('c2', 'custom:u1'),
      connection('c3', 'custom:u2'),
    ]);
    local.refresh.mockRejectedValueOnce(new Error('off'));
    await service.refreshLocalServers();
    expect(local.refresh.mock.calls.map(([c]) => c.id)).toEqual(['c1', 'c3']);
  });

  it('does not start a round while another runs', async () => {
    const { service, local } = setup();
    await Promise.all([service.refreshLocalServers(), service.refreshLocalServers()]);
    expect(local.refresh).toHaveBeenCalledTimes(1);
  });

  it('reads the loaded window after an answer, at most once per cooldown', async () => {
    const { service, local, advance } = setup();
    await service.onAttempt(signal());
    await service.onAttempt(signal());
    expect(local.refresh).toHaveBeenCalledTimes(1);
    expect(local.refresh.mock.calls[0][1]).toEqual({ byUser: false, onlyIfUnloaded: true });
    advance(11 * 60 * 1000);
    await service.onAttempt(signal());
    expect(local.refresh).toHaveBeenCalledTimes(2);
  });

  it('reads the window again when a request overflowed it', async () => {
    const { service, local } = setup();
    const errorMessage = 'Input does not fit in context length of 4096';
    await service.onAttempt(signal({ ok: false, httpStatus: 400, errorMessage }));
    expect(local.refresh).toHaveBeenCalledWith(expect.anything(), {
      byUser: false,
      onlyIfUnloaded: false,
    });
  });

  it('asks nothing after the answer of a cloud provider', async () => {
    const { service, repo } = setup();
    await service.onAttempt(signal({ provider: 'openai' }));
    expect(repo.findOne).not.toHaveBeenCalled();
  });
});
