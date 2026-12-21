import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AgentKeyAuthGuard } from './agent-key-auth.guard';
import { hashKey } from '../../common/utils/hash.util';

// Edge-case coverage for AgentKeyAuthGuard that does not fit into the main
// spec file (which is already at the per-file size cap from CLAUDE.md). The
// primary spec is `agent-key-auth.guard.spec.ts`. These tests document
// behavior at the boundary of missing relations and DB failures during the
// dev-loopback seed-tenant lookup.

function makeContext(headers: Record<string, string | undefined>, ip = '203.0.113.1') {
  const request: Record<string, unknown> = { headers, ip, socket: { remoteAddress: ip } };
  return {
    req: request,
    ctx: {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext,
  };
}

function createMockConfig(overrides: Record<string, string> = {}): ConfigService {
  const values: Record<string, string> = {
    'app.nodeEnv': 'test',
    ...overrides,
  };
  return {
    get: (key: string, fallback?: string) => values[key] ?? fallback,
  } as unknown as ConfigService;
}

describe('AgentKeyAuthGuard edge cases', () => {
  let guard: AgentKeyAuthGuard;
  let mockGetMany: jest.Mock;
  let mockGetOne: jest.Mock;
  let mockCreateQueryBuilder: jest.Mock;
  let mockExecute: jest.Mock;
  let mockFindOne: jest.Mock;
  let mockConfig: ConfigService;

  function buildMockRepo() {
    mockGetMany = jest.fn().mockResolvedValue([]);
    mockGetOne = jest.fn().mockResolvedValue(null);
    const mockSelectQb = {
      select: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(0),
      getMany: mockGetMany,
      getOne: mockGetOne,
    };
    mockExecute = jest.fn().mockResolvedValue({});
    const mockUpdateQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockImplementation((setObj) => {
        if (setObj) {
          for (const val of Object.values(setObj)) {
            if (typeof val === 'function') (val as () => unknown)();
          }
        }
        return mockUpdateQb;
      }),
      where: jest.fn().mockReturnThis(),
      execute: mockExecute,
    };
    mockCreateQueryBuilder = jest.fn().mockImplementation((alias?: string) => {
      return alias ? mockSelectQb : mockUpdateQb;
    });
    mockFindOne = jest.fn().mockResolvedValue(null);
    return {
      createQueryBuilder: mockCreateQueryBuilder,
      findOne: mockFindOne,
    } as never;
  }

  function createGuard(configOverrides: Record<string, string> = {}) {
    mockConfig = createMockConfig(configOverrides);
    const repo = buildMockRepo();
    const g = new AgentKeyAuthGuard(repo, mockConfig);
    g.clearCache();
    return g;
  }

  beforeEach(() => {
    guard = createGuard();
  });

  afterEach(() => {
    guard.onModuleDestroy();
  });

  describe('validatePrefixedAgentKey with broken relations', () => {
    // The candidate query left-joins agent + tenant. If either relation fails
    // to hydrate (race during a delete, foreign-key drift, missing JOIN
    // result), the guard now rejects with a clean UnauthorizedException (401)
    // instead of dereferencing null and surfacing a TypeError as a 500. These
    // tests pin that hardened behavior.
    it('rejects with 401 when keyRecord.agent is null', async () => {
      const token = 'thk_missing-agent-key';
      mockGetMany.mockResolvedValue([
        {
          id: 'key-no-agent',
          tenant_id: 'tenant-1',
          agent_id: 'agent-orphan',
          key_hash: hashKey(token),
          expires_at: null,
          agent: null,
          tenant: { owner_user_id: 'user-1' },
        },
      ]);

      const { ctx } = makeContext({ authorization: `Bearer ${token}` });
      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });

    it('rejects with 401 when keyRecord.tenant is null', async () => {
      const token = 'thk_missing-tenant-key';
      mockGetMany.mockResolvedValue([
        {
          id: 'key-no-tenant',
          tenant_id: 'tenant-orphan',
          agent_id: 'agent-1',
          key_hash: hashKey(token),
          expires_at: null,
          agent: { name: 'orphan-agent' },
          tenant: null,
        },
      ]);

      const { ctx } = makeContext({ authorization: `Bearer ${token}` });
      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });

    it('rejects with 401 when both keyRecord.agent and keyRecord.tenant are null', async () => {
      const token = 'thk_both-null-key';
      mockGetMany.mockResolvedValue([
        {
          id: 'key-both-null',
          tenant_id: 'tenant-orphan',
          agent_id: 'agent-orphan',
          key_hash: hashKey(token),
          expires_at: null,
          agent: null,
          tenant: null,
        },
      ]);

      const { ctx } = makeContext({ authorization: `Bearer ${token}` });
      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });

    it('remembers the rejection so an identical retry is served from the negative cache', async () => {
      const token = 'thk_orphan-retry-key';
      mockGetMany.mockResolvedValue([
        {
          id: 'key-orphan-retry',
          tenant_id: 'tenant-1',
          agent_id: 'agent-orphan',
          key_hash: hashKey(token),
          expires_at: null,
          agent: null,
          tenant: { owner_user_id: 'user-1' },
        },
      ]);

      const first = makeContext({ authorization: `Bearer ${token}` });
      await expect(guard.canActivate(first.ctx)).rejects.toThrow(UnauthorizedException);
      const second = makeContext({ authorization: `Bearer ${token}` });
      await expect(guard.canActivate(second.ctx)).rejects.toThrow(UnauthorizedException);

      // The unhydrated-relation path calls rememberInvalid(), so the second
      // attempt short-circuits on the negative cache without a second DB hit.
      expect(mockGetMany).toHaveBeenCalledTimes(1);
    });

    it('does not cache a positive entry when agent is null (rejects before cache.set)', async () => {
      const token = 'thk_no-cache-on-fail-key';
      mockGetMany.mockResolvedValue([
        {
          id: 'key-uncached',
          tenant_id: 'tenant-1',
          agent_id: 'agent-1',
          key_hash: hashKey(token),
          expires_at: null,
          agent: null,
          tenant: { owner_user_id: 'user-1' },
        },
      ]);

      const { ctx } = makeContext({ authorization: `Bearer ${token}` });
      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);

      // The guard rejects on the null relation before reaching cache.set, so
      // no positive entry lands in the cache — a poisoned entry can never be
      // served on a later request.
      const internalCache = (AgentKeyAuthGuard as unknown as { cache: Map<string, unknown> }).cache;
      expect(internalCache.size).toBe(0);
    });
  });

  describe('dev loopback seed-tenant lookup failure', () => {
    const originalNodeEnv = process.env['NODE_ENV'];
    const originalLoopbackFlag = process.env['THINKER_DEV_LOOPBACK_AUTH'];

    beforeEach(() => {
      process.env['NODE_ENV'] = 'development';
      process.env['THINKER_DEV_LOOPBACK_AUTH'] = '1';
      guard.onModuleDestroy();
      guard = createGuard({ 'app.nodeEnv': 'development' });
    });

    afterEach(() => {
      if (originalNodeEnv === undefined) delete process.env['NODE_ENV'];
      else process.env['NODE_ENV'] = originalNodeEnv;
      if (originalLoopbackFlag === undefined) delete process.env['THINKER_DEV_LOOPBACK_AUTH'];
      else process.env['THINKER_DEV_LOOPBACK_AUTH'] = originalLoopbackFlag;
    });

    it('propagates the error when seed-tenant getOne() rejects', async () => {
      const dbError = new Error('Connection lost');
      mockGetOne.mockRejectedValue(dbError);
      mockFindOne.mockResolvedValue({
        tenant_id: 'dev-tenant',
        agent_id: 'dev-agent',
        agent: { name: 'demo-agent' },
        tenant: { owner_user_id: 'dev-user' },
      });

      const { ctx } = makeContext({ authorization: 'Bearer dev-no-auth' }, '127.0.0.1');
      await expect(guard.canActivate(ctx)).rejects.toThrow('Connection lost');
      expect(mockFindOne).not.toHaveBeenCalled();
    });

    it('does not poison the devContext cache when seed-tenant getOne() rejects', async () => {
      mockGetOne.mockRejectedValue(new Error('Connection lost'));

      const { ctx } = makeContext({ authorization: 'Bearer dev-no-auth' }, '127.0.0.1');
      await expect(guard.canActivate(ctx)).rejects.toThrow('Connection lost');

      // devContext must remain unset so a subsequent successful call resolves
      // fresh. A poisoned cache would short-circuit future requests.
      const devContext = (
        guard as unknown as { devContext: { context: unknown; expiresAt: number } | null }
      ).devContext;
      expect(devContext).toBeNull();
    });

    it('does not fall back to findOne when seed-tenant getOne() resolves to null', async () => {
      // Dev loopback auth is strictly scoped to seed-tenant-001 so a real or
      // shared DB never routes unauthenticated loopback traffic to an arbitrary
      // organization's key.
      mockGetOne.mockResolvedValue(null);
      mockFindOne.mockResolvedValue({
        tenant_id: 'first-tenant',
        agent_id: 'first-agent',
        agent: { name: 'first-agent-name' },
        tenant: { owner_user_id: 'first-user' },
      });

      const { ctx } = makeContext({ authorization: 'Bearer dev-no-auth' }, '127.0.0.1');
      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
      expect(mockGetOne).toHaveBeenCalledTimes(1);
      expect(mockFindOne).not.toHaveBeenCalled();
    });
  });
});
