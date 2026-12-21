import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { ApiKeyGeneratorService } from './api-key.service';
import { Tenant } from '../../entities/tenant.entity';
import { Agent } from '../../entities/agent.entity';
import { AgentApiKey } from '../../entities/agent-api-key.entity';
import { AgentKeyAuthGuard } from '../guards/agent-key-auth.guard';
import { TenantCacheService } from '../../common/services/tenant-cache.service';
import { keyPrefix, verifyKey } from '../../common/utils/hash.util';
import { decrypt } from '../../common/utils/crypto.util';
import { API_KEY_PREFIX } from '../../common/constants/api-key.constants';

jest.mock('crypto', () => {
  const actual = jest.requireActual('crypto');
  return {
    ...actual,
    randomBytes: jest.fn(),
    randomUUID: jest.fn(),
  };
});

const TEST_SECRET = 'a'.repeat(32);
jest.mock('../../common/utils/crypto.util', () => {
  const actual = jest.requireActual('../../common/utils/crypto.util');
  return {
    ...actual,
    getEncryptionSecret: () => TEST_SECRET,
    getDecryptionSecrets: () => [TEST_SECRET],
  };
});

import { randomBytes, randomUUID } from 'crypto';

const mockedRandomUUID = randomUUID as jest.Mock;
const mockedRandomBytes = randomBytes as jest.Mock;

describe('API_KEY_PREFIX constant', () => {
  it('equals thk_ (catches accidental revert)', () => {
    expect(API_KEY_PREFIX).toBe('thk_');
  });
});

describe('ApiKeyGeneratorService', () => {
  let service: ApiKeyGeneratorService;
  let mockTenantFindOne: jest.Mock;
  let mockTenantInsert: jest.Mock;
  let mockAgentInsert: jest.Mock;
  let mockKeyInsert: jest.Mock;
  let mockKeyUpdate: jest.Mock;
  let mockKeyDelete: jest.Mock;
  let mockKeyCount: jest.Mock;
  let mockKeyFindOneBy: jest.Mock;
  let mockKeyFindOneByOrFail: jest.Mock;
  let mockKeyQuery: jest.Mock;
  let mockKeyGetOne: jest.Mock;
  let mockKeyQb: Record<string, jest.Mock>;
  let mockAgentGetOne: jest.Mock;
  let mockAgentQb: Record<string, jest.Mock>;
  let mockClearCache: jest.Mock;

  beforeEach(async () => {
    mockTenantFindOne = jest.fn();
    mockTenantInsert = jest.fn().mockResolvedValue({});
    mockAgentInsert = jest.fn().mockResolvedValue({});
    mockKeyInsert = jest.fn().mockResolvedValue({});
    mockKeyUpdate = jest.fn().mockResolvedValue({});
    mockKeyDelete = jest.fn().mockResolvedValue({});
    mockKeyCount = jest.fn().mockResolvedValue(1);
    mockKeyFindOneBy = jest.fn().mockResolvedValue(null);
    mockKeyFindOneByOrFail = jest.fn();
    mockKeyQuery = jest.fn().mockResolvedValue([]);
    mockKeyGetOne = jest.fn();
    mockAgentGetOne = jest.fn();

    mockClearCache = jest.fn();

    mockKeyQb = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: mockKeyGetOne,
    };

    mockAgentQb = {
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: mockAgentGetOne,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ApiKeyGeneratorService,
        {
          provide: getRepositoryToken(Tenant),
          useValue: {
            findOne: mockTenantFindOne,
            insert: mockTenantInsert,
          },
        },
        {
          provide: getRepositoryToken(Agent),
          useValue: {
            insert: mockAgentInsert,
            createQueryBuilder: jest.fn().mockReturnValue(mockAgentQb),
          },
        },
        {
          provide: getRepositoryToken(AgentApiKey),
          useValue: {
            insert: mockKeyInsert,
            update: mockKeyUpdate,
            delete: mockKeyDelete,
            count: mockKeyCount,
            findOneBy: mockKeyFindOneBy,
            findOneByOrFail: mockKeyFindOneByOrFail,
            query: mockKeyQuery,
            createQueryBuilder: jest.fn().mockReturnValue(mockKeyQb),
          },
        },
        {
          provide: AgentKeyAuthGuard,
          useValue: { clearCache: mockClearCache },
        },
        {
          // Mirrors TenantCacheService.ensureForUser against the tenant mocks.
          provide: TenantCacheService,
          useValue: {
            ensureForUser: async (userId: string) => {
              const existing = await mockTenantFindOne({ where: { owner_user_id: userId } });
              if (existing) return existing.id;
              const id = randomUUID();
              await mockTenantInsert({ id, name: userId, owner_user_id: userId, is_active: true });
              return id;
            },
          },
        },
      ],
    }).compile();

    service = module.get<ApiKeyGeneratorService>(ApiKeyGeneratorService);

    // Reset module-level mocks before configuring
    mockedRandomUUID.mockReset();
    mockedRandomBytes.mockReset();

    // Default: randomBytes returns a deterministic buffer
    mockedRandomBytes.mockReturnValue(Buffer.from('a'.repeat(32), 'utf8'));
    // Default: sequential UUIDs for the new-tenant path
    // Order: tenantId, agentId, keyId
    mockedRandomUUID
      .mockReturnValueOnce('uuid-tenant-1')
      .mockReturnValueOnce('uuid-agent-1')
      .mockReturnValueOnce('uuid-key-1');
  });

  // ──────────────────────────────────────────────
  // onboardAgent
  // ──────────────────────────────────────────────

  describe('onboardAgent', () => {
    const defaultParams = {
      ownerUserId: 'user-42',
      agentName: 'my-agent',
    };

    it('should create a new tenant when none exists for the owner', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      expect(mockTenantFindOne).toHaveBeenCalledWith({
        where: { owner_user_id: 'user-42' },
      });
      expect(mockTenantInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'uuid-tenant-1',
          name: 'user-42',
          owner_user_id: 'user-42',
          is_active: true,
        }),
      );
    });

    it('should reuse the existing tenant owned by the user', async () => {
      mockTenantFindOne.mockResolvedValue({
        id: 'existing-tenant-id',
        owner_user_id: 'user-42',
      });

      const result = await service.onboardAgent(defaultParams);

      expect(mockTenantInsert).not.toHaveBeenCalled();
      expect(result.tenantId).toBe('existing-tenant-id');
    });

    it('should use a provided tenantId directly without resolving an owner', async () => {
      const result = await service.onboardAgent({
        tenantId: 'known-tenant',
        agentName: 'my-agent',
      });

      expect(mockTenantFindOne).not.toHaveBeenCalled();
      expect(mockTenantInsert).not.toHaveBeenCalled();
      expect(result.tenantId).toBe('known-tenant');
      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({ tenant_id: 'known-tenant' }),
      );
    });

    it('should throw NotFoundException when neither tenantId nor ownerUserId is given', async () => {
      await expect(service.onboardAgent({ agentName: 'my-agent' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should create an agent linked to the tenant', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'uuid-agent-1',
          name: 'my-agent',
          is_active: true,
          tenant_id: 'uuid-tenant-1',
        }),
      );
    });
    it('writes an explicit recording choice when provided', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent({ ...defaultParams, recordMessages: false });

      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({ record_messages: false }),
      );
    });

    it('omits recording when the caller made no choice', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      const inserted = mockAgentInsert.mock.calls[0][0];
      expect(inserted).not.toHaveProperty('record_messages');
      expect(Object.keys(inserted).filter((key) => key.startsWith('auto'))).toEqual([]);
    });

    it('should store encrypted key, key_hash and key_prefix', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      const insertCall = mockKeyInsert.mock.calls[0][0];
      const expectedRawKey = 'thk_' + Buffer.from('a'.repeat(32), 'utf8').toString('base64url');

      expect(insertCall.key).not.toBeNull();
      expect(decrypt(insertCall.key, TEST_SECRET)).toBe(expectedRawKey);
      expect(verifyKey(expectedRawKey, insertCall.key_hash)).toBe(true);
      expect(insertCall.key_prefix).toBe(keyPrefix(expectedRawKey));
    });

    it('should set the key label from agent name', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      expect(mockKeyInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          label: 'my-agent ingest key',
        }),
      );
    });

    it('should return tenantId, agentId, and the raw apiKey', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      const result = await service.onboardAgent(defaultParams);

      expect(result.tenantId).toBe('uuid-tenant-1');
      expect(result.agentId).toBe('uuid-agent-1');
      expect(result.apiKey).toMatch(/^thk_/);
    });

    it('should default agent description to null when omitted', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          description: null,
        }),
      );
    });

    it('should default display_name to null when omitted', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          display_name: null,
        }),
      );
    });

    it('should store displayName when provided', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent({
        ...defaultParams,
        displayName: 'My Cool Agent',
      });

      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          display_name: 'My Cool Agent',
        }),
      );
    });

    it('should pass agent description when provided', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent({
        ...defaultParams,
        agentDescription: 'A helpful bot',
      });

      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'A helpful bot',
        }),
      );
    });

    it('should mark the new key as active', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent(defaultParams);

      expect(mockKeyInsert).toHaveBeenCalledWith(expect.objectContaining({ is_active: true }));
    });

    it('should generate a key starting with thk_ prefix', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      const result = await service.onboardAgent(defaultParams);

      expect(result.apiKey).toMatch(/^thk_/);
      expect(result.apiKey.length).toBeGreaterThan(4);
    });

    it('should use tenant id from existing tenant for agent and key', async () => {
      mockTenantFindOne.mockResolvedValue({
        id: 'pre-existing-tenant',
        name: 'user-42',
      });

      await service.onboardAgent(defaultParams);

      expect(mockAgentInsert).toHaveBeenCalledWith(
        expect.objectContaining({ tenant_id: 'pre-existing-tenant' }),
      );
      expect(mockKeyInsert).toHaveBeenCalledWith(
        expect.objectContaining({ tenant_id: 'pre-existing-tenant' }),
      );
    });
  });

  // ──────────────────────────────────────────────
  // getKeyForAgent
  // ──────────────────────────────────────────────

  describe('getKeyForAgent', () => {
    it('should return keyPrefix when an active key exists', async () => {
      mockKeyGetOne.mockResolvedValue({
        key_prefix: 'thk_abc12345',
        key_hash: 'somehash',
      });

      const result = await service.getKeyForAgent('tenant-1', 'agent-a');

      expect(result).toEqual({ keyPrefix: 'thk_abc12345' });
    });

    it('should throw NotFoundException when no active key is found', async () => {
      mockKeyGetOne.mockResolvedValue(null);

      await expect(service.getKeyForAgent('tenant-1', 'agent-a')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.getKeyForAgent('tenant-1', 'agent-a')).rejects.toThrow(
        'No primary API key found for this agent',
      );
    });

    it('should query by tenantId and agentName with is_active filter', async () => {
      mockKeyGetOne.mockResolvedValue({ key_prefix: 'thk_xxx' });

      await service.getKeyForAgent('tenant-99', 'bot-x');

      expect(mockKeyQb.leftJoin).toHaveBeenCalledWith('k.agent', 'a');
      expect(mockKeyQb.where).toHaveBeenCalledWith('a.tenant_id = :tenantId', {
        tenantId: 'tenant-99',
      });
      expect(mockKeyQb.andWhere).toHaveBeenCalledWith('a.name = :agentName', {
        agentName: 'bot-x',
      });
      expect(mockKeyQb.andWhere).toHaveBeenCalledWith('a.deleted_at IS NULL');
      expect(mockKeyQb.andWhere).toHaveBeenCalledWith('k.is_primary = true');
    });

    it('should return fullKey when encrypted key is stored', async () => {
      const { encrypt } = jest.requireActual('../../common/utils/crypto.util');
      const encryptedKey = encrypt('thk_decrypted_key', TEST_SECRET);
      mockKeyGetOne.mockResolvedValue({
        key_prefix: 'thk_partia',
        key_hash: 'secret-hash',
        key: encryptedKey,
      });

      const result = await service.getKeyForAgent('tenant-1', 'agent-a');

      expect(result).toEqual({ keyPrefix: 'thk_partia', fullKey: 'thk_decrypted_key' });
      expect(result).not.toHaveProperty('key');
      expect(result).not.toHaveProperty('key_hash');
    });

    it('should return only keyPrefix when key is null (legacy)', async () => {
      mockKeyGetOne.mockResolvedValue({
        key_prefix: 'thk_legacy_',
        key_hash: 'secret-hash',
        key: null,
      });

      const result = await service.getKeyForAgent('tenant-1', 'agent-a');

      expect(result).toEqual({ keyPrefix: 'thk_legacy_' });
      expect(result).not.toHaveProperty('fullKey');
    });

    it('should fall back to keyPrefix when decryption fails', async () => {
      mockKeyGetOne.mockResolvedValue({
        key_prefix: 'thk_broken_',
        key_hash: 'secret-hash',
        key: 'invalid-encrypted-data',
      });

      const result = await service.getKeyForAgent('tenant-1', 'agent-a');

      expect(result).toEqual({ keyPrefix: 'thk_broken_' });
      expect(result).not.toHaveProperty('fullKey');
    });
  });

  // ──────────────────────────────────────────────
  // rotateKey
  // ──────────────────────────────────────────────

  describe('rotateKey', () => {
    const existingAgent = {
      id: 'agent-id-1',
      name: 'my-agent',
      tenant_id: 'tenant-id-1',
    };

    it('should throw NotFoundException when agent is not found', async () => {
      mockAgentGetOne.mockResolvedValue(null);

      await expect(service.rotateKey('tenant-1', 'nonexistent-agent')).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.rotateKey('tenant-1', 'nonexistent-agent')).rejects.toThrow(
        'Agent not found or access denied',
      );
    });

    it('should delete existing keys for the agent before creating a new one', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      await service.rotateKey('tenant-1', 'my-agent');

      expect(mockKeyDelete).toHaveBeenCalledWith({ agent_id: 'agent-id-1', is_primary: true });
    });

    it('should create a new key with encrypted key, hash and prefix', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      await service.rotateKey('tenant-1', 'my-agent');

      const insertCall = mockKeyInsert.mock.calls[0][0];
      const expectedRawKey = 'thk_' + Buffer.from('a'.repeat(32), 'utf8').toString('base64url');

      expect(insertCall.key).not.toBeNull();
      expect(decrypt(insertCall.key, TEST_SECRET)).toBe(expectedRawKey);
      expect(verifyKey(expectedRawKey, insertCall.key_hash)).toBe(true);
      expect(insertCall.key_prefix).toBe(keyPrefix(expectedRawKey));
      expect(insertCall.is_active).toBe(true);
      expect(insertCall.tenant_id).toBe('tenant-id-1');
      expect(insertCall.agent_id).toBe('agent-id-1');
    });

    it('should label the rotated key with "(rotated)" suffix', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      await service.rotateKey('tenant-1', 'my-agent');

      expect(mockKeyInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          label: 'my-agent ingest key (rotated)',
        }),
      );
    });

    it('should return the new raw apiKey', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      const result = await service.rotateKey('tenant-1', 'my-agent');

      expect(result.apiKey).toMatch(/^thk_/);
      expect(result.apiKey.length).toBeGreaterThan(4);
    });

    it('should look up agent by name and tenantId via query builder', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      await service.rotateKey('tenant-7', 'bot-z');

      expect(mockAgentQb.where).toHaveBeenCalledWith('a.name = :agentName', { agentName: 'bot-z' });
      expect(mockAgentQb.andWhere).toHaveBeenCalledWith('a.tenant_id = :tenantId', {
        tenantId: 'tenant-7',
      });
      expect(mockAgentQb.andWhere).toHaveBeenCalledWith('a.deleted_at IS NULL');
    });

    it('should delete old keys before inserting the new one', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      const callOrder: string[] = [];
      mockKeyDelete.mockImplementation(() => {
        callOrder.push('delete');
        return Promise.resolve({});
      });
      mockKeyInsert.mockImplementation(() => {
        callOrder.push('insert');
        return Promise.resolve({});
      });

      await service.rotateKey('tenant-1', 'my-agent');

      expect(callOrder).toEqual(['delete', 'insert']);
    });

    it('should call clearCache after deleting the old key', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      await service.rotateKey('tenant-1', 'my-agent');

      expect(mockClearCache).toHaveBeenCalledTimes(1);
    });

    it('preserves name, disabled status, and IP restriction links when rotating primary key', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);
      mockKeyFindOneBy.mockResolvedValueOnce({
        id: 'old-primary',
        name: 'Primary prod',
        is_active: false,
        ip_restriction_enabled: true,
      });
      mockKeyQuery
        .mockResolvedValueOnce([{ list_id: 'list-a', tenant_id: 'tenant-id-1' }])
        .mockResolvedValueOnce([]);

      await service.rotateKey('tenant-1', 'my-agent');

      expect(mockKeyInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Primary prod',
          label: 'Primary prod',
          is_active: false,
          is_primary: true,
          ip_restriction_enabled: true,
        }),
      );
      expect(mockKeyQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO agent_api_key_ip_prefix_lists'),
        [expect.any(String), 'list-a', 'tenant-id-1'],
      );
    });

    it('runs rotation inside a transaction with FOR UPDATE and leaves old key intact when insert fails', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);

      let committedRows = [
        {
          id: 'old-primary',
          agent_id: 'agent-id-1',
          is_primary: true,
          is_active: false,
          name: 'Keep me',
          ip_restriction_enabled: true,
        },
      ];
      const setLock = jest.fn().mockReturnThis();
      const txQb = {
        setLock,
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockImplementation(async () => committedRows[0] ?? null),
      };

      const txManager = {
        transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
          const snapshot = [...committedRows];
          const txRepo = {
            createQueryBuilder: jest.fn().mockReturnValue(txQb),
            query: jest.fn().mockResolvedValue([{ list_id: 'list-1', tenant_id: 'tenant-id-1' }]),
            delete: jest.fn().mockImplementation(async () => {
              committedRows = [];
            }),
            insert: jest.fn().mockRejectedValue(new Error('insert boom')),
          };
          try {
            return await cb({ getRepository: () => txRepo });
          } catch (err) {
            committedRows = snapshot;
            throw err;
          }
        }),
      };

      const txService = new ApiKeyGeneratorService(
        { findOne: mockTenantFindOne, insert: mockTenantInsert } as never,
        {
          insert: mockAgentInsert,
          createQueryBuilder: jest.fn().mockReturnValue(mockAgentQb),
        } as never,
        { manager: txManager } as never,
        { clearCache: mockClearCache } as never,
        { invalidate: jest.fn() } as never,
      );

      await expect(txService.rotateKey('tenant-1', 'my-agent')).rejects.toThrow('insert boom');
      expect(txManager.transaction).toHaveBeenCalledTimes(1);
      expect(setLock).toHaveBeenCalledWith('pessimistic_write');
      expect(committedRows).toHaveLength(1);
      expect(committedRows[0].id).toBe('old-primary');
      expect(committedRows[0].ip_restriction_enabled).toBe(true);
      expect(mockClearCache).not.toHaveBeenCalled();
    });
  });

  describe('createKey IP ACL inheritance', () => {
    const existingAgent = { id: 'agent-id-1', name: 'my-agent', tenant_id: 'tenant-id-1' };

    it('inherits ip_restriction_enabled and prefix list links from the primary key', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);
      mockedRandomUUID.mockReset().mockReturnValueOnce('new-extra-key-id');
      mockKeyFindOneBy.mockResolvedValueOnce({
        id: 'primary-key-id',
        ip_restriction_enabled: true,
      });
      mockKeyQuery
        .mockResolvedValueOnce([
          { list_id: 'list-1', tenant_id: 'tenant-id-1' },
          { list_id: 'list-2', tenant_id: 'tenant-id-1' },
        ])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          { key_id: 'new-extra-key-id', list_id: 'list-1' },
          { key_id: 'new-extra-key-id', list_id: 'list-2' },
        ]);
      mockKeyFindOneByOrFail.mockResolvedValueOnce({
        id: 'new-extra-key-id',
        name: 'ci-runner',
        label: 'ci-runner',
        key_prefix: 'thk_YWFh',
        is_primary: false,
        is_active: true,
        ip_restriction_enabled: true,
        created_at: '2026-12-16 00:00:00',
        expires_at: null,
        last_used_at: null,
        revoked_at: null,
      });

      const result = await service.createKey('tenant-id-1', 'my-agent', {
        name: 'ci-runner',
        expiresAt: null,
      });

      expect(mockKeyInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'new-extra-key-id',
          is_primary: false,
          ip_restriction_enabled: true,
        }),
      );
      expect(mockKeyQuery).toHaveBeenCalledWith(
        `INSERT INTO agent_api_key_ip_prefix_lists (key_id, list_id, tenant_id) VALUES ($1, $2, $3)`,
        ['new-extra-key-id', 'list-1', 'tenant-id-1'],
      );
      expect(mockKeyQuery).toHaveBeenCalledWith(
        `INSERT INTO agent_api_key_ip_prefix_lists (key_id, list_id, tenant_id) VALUES ($1, $2, $3)`,
        ['new-extra-key-id', 'list-2', 'tenant-id-1'],
      );
      expect(result.key.ipRestriction).toEqual({
        enabled: true,
        listIds: ['list-1', 'list-2'],
      });
    });

    it('defaults ip_restriction_enabled to false when the primary key has no restriction', async () => {
      mockAgentGetOne.mockResolvedValue(existingAgent);
      mockedRandomUUID.mockReset().mockReturnValueOnce('new-extra-key-id');
      mockKeyFindOneBy.mockResolvedValueOnce({
        id: 'primary-key-id',
        ip_restriction_enabled: false,
      });
      mockKeyQuery.mockResolvedValue([]);
      mockKeyFindOneByOrFail.mockResolvedValueOnce({
        id: 'new-extra-key-id',
        name: 'local-dev',
        label: 'local-dev',
        key_prefix: 'thk_YWFh',
        is_primary: false,
        is_active: true,
        ip_restriction_enabled: false,
        created_at: '2026-12-16 00:00:00',
        expires_at: null,
        last_used_at: null,
        revoked_at: null,
      });

      const result = await service.createKey('tenant-id-1', 'my-agent', {
        name: 'local-dev',
        expiresAt: null,
      });

      expect(mockKeyInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'new-extra-key-id',
          ip_restriction_enabled: false,
        }),
      );
      expect(result.key.ipRestriction).toEqual({ enabled: false, listIds: [] });
    });
  });

  describe('onboardAgent does not clear cache', () => {
    it('should not call clearCache during onboarding', async () => {
      mockTenantFindOne.mockResolvedValue(null);

      await service.onboardAgent({ ownerUserId: 'user-42', agentName: 'my-agent' });

      expect(mockClearCache).not.toHaveBeenCalled();
    });
  });
});
