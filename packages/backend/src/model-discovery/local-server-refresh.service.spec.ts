import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultLocalServerConfig } from '../common/constants/local-servers';
import type { TenantProvider } from '../entities/tenant-provider.entity';
import { LocalServerRefreshService } from './local-server-refresh.service';

describe('LocalServerRefreshService', () => {
  let server: Server;
  let port = 0;

  beforeAll(async () => {
    server = createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url !== '/api/v1/models') {
        res.statusCode = 404;
        return res.end('{}');
      }
      return res.end(
        JSON.stringify({
          models: [
            {
              type: 'llm',
              key: 'gemma',
              max_context_length: 262144,
              loaded_instances: [{ config: { context_length: 8192 } }],
              capabilities: {
                vision: false,
                trained_for_tool_use: true,
                reasoning: { allowed_options: ['off', 'on'], default: 'on' },
              },
            },
            { type: 'llm', key: 'not-picked', capabilities: {} },
          ],
        }),
      );
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  function setup(over: Record<string, unknown> = {}) {
    const row = {
      id: 'u1',
      tenant_id: 't1',
      local_type: 'lmstudio',
      local_config: {
        ...defaultLocalServerConfig('lmstudio'),
        scheme: 'http',
        host: '127.0.0.1',
        port,
        path_prefix: '',
      },
      allow_private_destination: true,
      models: [{ model_name: 'gemma', context_window: 262144, capabilities: ['vision'] }],
      ...over,
    };
    const customs = {
      findOne: jest.fn(async () => structuredClone(row)),
      update: jest.fn(async (_where: unknown, patch: object) => Object.assign(row, patch)),
      manager: {
        transaction: (run: (m: object) => unknown) => run({ getRepository: () => customs }),
      } as object,
    };
    const connections = { update: jest.fn() };
    const service = new LocalServerRefreshService(customs as never, connections as never);
    const changed = jest.fn();
    service.onChanged(changed);
    return { row, customs, connections, service, changed };
  }
  const connection = {
    id: 'c1',
    tenant_id: 't1',
    provider: 'custom:u1',
    models_fetched_at: null,
  } as unknown as TenantProvider;

  it('updates the configured models, adds none, and tells routing once', async () => {
    const { row, connections, service, changed } = setup();
    const result = await service.refresh(connection, { byUser: true });
    expect(result).toMatchObject({ ok: true, model_count: 1, error: null });
    expect(row.models).toEqual([
      {
        model_name: 'gemma',
        context_window: 8192,
        context_source: 'loaded',
        capabilities: ['tools', 'reasoning'],
        unsupported: ['vision'],
        reasoning: { efforts: ['none', 'medium'], default: 'medium' },
        manual: [],
      },
    ]);
    expect(connections.update).toHaveBeenCalledTimes(1);
    await service.refresh(connection, { byUser: false });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('keeps everything when the server is off', async () => {
    const closed = { ...defaultLocalServerConfig('lmstudio'), host: '127.0.0.1', port: 9 };
    const { customs, connections, service } = setup({ local_config: closed });
    const result = await service.refresh(connection, { byUser: true });
    expect(result).toMatchObject({ ok: false, model_count: 1 });
    expect(customs.update).not.toHaveBeenCalled();
    expect(connections.update).not.toHaveBeenCalled();
  });

  it('keeps a model the server no longer lists and reports it', async () => {
    const { row, service } = setup({ models: [{ model_name: 'gone' }] });
    const result = await service.refresh(connection, { byUser: true });
    expect(result).toMatchObject({ ok: false, error: 'The server no longer lists: gone' });
    expect(row.models).toEqual([{ model_name: 'gone' }]);
  });

  it('refuses plain http to a public address, where the key would show', async () => {
    const previous = process.env['SKIP_SSRF_VALIDATION'];
    process.env['SKIP_SSRF_VALIDATION'] = 'false';
    try {
      const local_config = { ...defaultLocalServerConfig('lmstudio'), host: '8.8.8.8', port: 80 };
      const { service } = setup({ local_config });
      const result = await service.refresh(connection, { byUser: false });
      expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/private hosts/) });
    } finally {
      if (previous === undefined) delete process.env['SKIP_SSRF_VALIDATION'];
      else process.env['SKIP_SSRF_VALIDATION'] = previous;
    }
  });

  it('skips a server whose running windows are known when only those matter', async () => {
    const { customs, service } = setup();
    const options = { byUser: false, onlyIfUnloaded: true };
    expect(await service.refresh(connection, options)).toBeNull();
    expect(customs.update).not.toHaveBeenCalled();
  });

  it('leaves hand-managed custom endpoints alone', async () => {
    const { service } = setup({ local_type: null });
    expect(await service.refresh(connection, { byUser: true })).toBeNull();
  });
});
