import { clearIpRestrictionCache } from '../../ip-prefixes/ip-restriction-cache';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Like, Repository } from 'typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { Tenant } from '../../entities/tenant.entity';
import { Agent } from '../../entities/agent.entity';
import { AgentApiKey } from '../../entities/agent-api-key.entity';
import { hashKeyFast, keyPrefix, verifyKeyAsync } from '../../common/utils/hash.util';
import {
  encrypt,
  decryptWithAny,
  getEncryptionSecret,
  getDecryptionSecrets,
} from '../../common/utils/crypto.util';
import { API_KEY_PREFIX } from '../../common/constants/api-key.constants';
import { toLocalSqlTimestamp } from '../../common/utils/postgres-sql';
import { TenantCacheService } from '../../common/services/tenant-cache.service';
import { AgentKeyAuthGuard } from '../guards/agent-key-auth.guard';

@Injectable()
export class ApiKeyGeneratorService {
  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepo: Repository<Tenant>,
    @InjectRepository(Agent)
    private readonly agentRepo: Repository<Agent>,
    @InjectRepository(AgentApiKey)
    private readonly keyRepo: Repository<AgentApiKey>,
    private readonly otlpAuthGuard: AgentKeyAuthGuard,
    private readonly tenantCache: TenantCacheService,
  ) {}

  private generateKey(): string {
    return API_KEY_PREFIX + randomBytes(32).toString('base64url');
  }

  async onboardAgent(params: {
    /** Known tenant (e.g. from an API-key context). Skips owner resolution. */
    tenantId?: string | null;
    /** Owner to resolve (and lazily create) the tenant for, when no tenantId is known. */
    ownerUserId?: string | null;
    agentName: string;
    organizationName?: string;
    email?: string;
    agentDescription?: string;
    displayName?: string;
    agentCategory?: string;
    agentPlatform?: string;
    /** Explicit recording choice. Undefined → column default (true for new agents). */
    recordMessages?: boolean;
    /** Harness log retention in days; null/undefined follows the organization. */
    logRetentionDays?: number | null;
  }): Promise<{ tenantId: string; agentId: string; apiKey: string }> {
    let tenantId: string;
    if (params.tenantId) {
      tenantId = params.tenantId;
    } else if (params.ownerUserId) {
      // The user's active organization, or a personal one they own (ADR 0006).
      tenantId = await this.tenantCache.ensureForUser(params.ownerUserId);
    } else {
      throw new NotFoundException('No tenant available for agent onboarding');
    }

    const agentId = randomUUID();
    await this.agentRepo.insert({
      id: agentId,
      name: params.agentName,
      display_name: params.displayName ?? null,
      description: params.agentDescription ?? null,
      agent_category: params.agentCategory ?? null,
      agent_platform: params.agentPlatform ?? null,
      // Only set when the caller made an explicit choice. Leaving it out lets
      // the column default apply (recording ON for new agents).
      ...(params.recordMessages !== undefined ? { record_messages: params.recordMessages } : {}),
      log_retention_days: params.logRetentionDays ?? null,
      is_active: true,
      tenant_id: tenantId,
    });

    const rawKey = this.generateKey();
    const keyId = randomUUID();
    await this.keyRepo.insert({
      id: keyId,
      key: encrypt(rawKey, getEncryptionSecret()),
      key_hash: hashKeyFast(rawKey),
      key_prefix: keyPrefix(rawKey),
      label: `${params.agentName} ingest key`,
      tenant_id: tenantId,
      agent_id: agentId,
      is_active: true,
      is_primary: true,
    });

    return { tenantId, agentId, apiKey: rawKey };
  }

  async getKeyForAgent(
    tenantId: string,
    agentName: string,
  ): Promise<{ keyPrefix: string; fullKey?: string }> {
    const keyRecord = await this.keyRepo
      .createQueryBuilder('k')
      .leftJoin('k.agent', 'a')
      .where('a.tenant_id = :tenantId', { tenantId })
      .andWhere('a.name = :agentName', { agentName })
      .andWhere('a.deleted_at IS NULL')
      .andWhere('k.is_primary = true')
      .andWhere('k.revoked_at IS NULL')
      .getOne();

    if (!keyRecord) {
      throw new NotFoundException('No primary API key found for this agent');
    }

    if (keyRecord.key) {
      try {
        const fullKey = decryptWithAny(keyRecord.key, getDecryptionSecrets()).plaintext;
        return { keyPrefix: keyRecord.key_prefix, fullKey };
      } catch {
        return { keyPrefix: keyRecord.key_prefix };
      }
    }

    return { keyPrefix: keyRecord.key_prefix };
  }

  private async runWithKeyRepo<T>(fn: (repo: Repository<AgentApiKey>) => Promise<T>): Promise<T> {
    const manager = this.keyRepo.manager as EntityManager | undefined;
    if (manager && typeof manager.transaction === 'function') {
      return manager.transaction((tx) => fn(tx.getRepository(AgentApiKey)));
    }
    return fn(this.keyRepo);
  }

  private async readPrimaryIpRestriction(
    repo: Repository<AgentApiKey>,
    agentId: string,
  ): Promise<{
    enabled: boolean;
    links: Array<{ list_id: string; tenant_id: string }>;
  }> {
    const primary = await repo.findOneBy({ agent_id: agentId, is_primary: true });
    if (!primary) return { enabled: false, links: [] };
    const links = (await repo.query(
      `SELECT list_id, tenant_id FROM agent_api_key_ip_prefix_lists WHERE key_id = $1`,
      [primary.id],
    )) as Array<{ list_id: string; tenant_id: string }>;
    return {
      enabled: primary.ip_restriction_enabled ?? false,
      links,
    };
  }

  private async copyIpRestrictionLinks(
    repo: Repository<AgentApiKey>,
    keyId: string,
    links: Array<{ list_id: string; tenant_id: string }>,
  ): Promise<void> {
    for (const l of links) {
      await repo.query(
        `INSERT INTO agent_api_key_ip_prefix_lists (key_id, list_id, tenant_id) VALUES ($1, $2, $3)`,
        [keyId, l.list_id, l.tenant_id],
      );
    }
  }

  private async findPrimaryKeyForUpdate(
    repo: Repository<AgentApiKey>,
    agentId: string,
  ): Promise<AgentApiKey | null> {
    if (
      typeof repo.createQueryBuilder === 'function' &&
      this.keyRepo.manager &&
      typeof this.keyRepo.manager.transaction === 'function'
    ) {
      return repo
        .createQueryBuilder('k')
        .setLock('pessimistic_write')
        .where('k.agent_id = :agentId', { agentId })
        .andWhere('k.is_primary = true')
        .getOne();
    }
    return repo.findOneBy({ agent_id: agentId, is_primary: true });
  }

  /**
   * Replaces the harness's primary key; its other keys are untouched. Runs
   * inside a single transaction with `FOR UPDATE` on the primary row so a
   * failed insert rolls back cleanly, preserving name, status, and source-IP
   * restriction links.
   */
  async rotateKey(tenantId: string, agentName: string): Promise<{ apiKey: string }> {
    const agent = await this.findAgent(tenantId, agentName);
    const rawKey = this.generateKey();
    const keyId = randomUUID();
    const encryptedKey = encrypt(rawKey, getEncryptionSecret());
    const keyHash = hashKeyFast(rawKey);
    const prefix = keyPrefix(rawKey);

    await this.runWithKeyRepo(async (repo) => {
      const primary = await this.findPrimaryKeyForUpdate(repo, agent.id);
      const links = primary
        ? ((await repo.query(
            `SELECT list_id, tenant_id FROM agent_api_key_ip_prefix_lists WHERE key_id = $1`,
            [primary.id],
          )) as Array<{ list_id: string; tenant_id: string }>)
        : [];
      const enabled = primary?.ip_restriction_enabled ?? false;
      const isActive = primary?.is_active ?? true;
      const name = primary?.name ?? null;
      const label = primary?.name ? primary.name : `${agent.name} ingest key (rotated)`;

      await repo.delete({ agent_id: agent.id, is_primary: true });
      await repo.insert({
        id: keyId,
        key: encryptedKey,
        key_hash: keyHash,
        key_prefix: prefix,
        name,
        label,
        tenant_id: agent.tenant_id,
        agent_id: agent.id,
        is_active: isActive,
        is_primary: true,
        ip_restriction_enabled: enabled,
      });
      await this.copyIpRestrictionLinks(repo, keyId, links);
    });

    this.otlpAuthGuard.clearCache();
    clearIpRestrictionCache();

    return { apiKey: rawKey };
  }

  /** Every key of the harness, primary first, then newest first. */
  async listKeys(tenantId: string, agentName: string): Promise<AgentKeyView[]> {
    const agent = await this.findAgent(tenantId, agentName);
    const rows = await this.keyRepo.find({
      where: { agent_id: agent.id },
      order: { is_primary: 'DESC', created_at: 'DESC' },
    });
    const lists = await this.ipListsByKey(rows.map((r) => r.id));
    return rows.map((r) => toKeyView(r, lists.get(r.id)));
  }

  /** IP prefix list ids linked to each key (its source-IP restriction). */
  private async ipListsByKey(keyIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (keyIds.length === 0) return map;
    const rows = (await this.keyRepo.query(
      `SELECT key_id, list_id FROM agent_api_key_ip_prefix_lists
        WHERE key_id = ANY($1::varchar[]) ORDER BY created_at, list_id`,
      [keyIds],
    )) as Array<{ key_id: string; list_id: string }>;
    for (const r of rows) map.set(r.key_id, [...(map.get(r.key_id) ?? []), r.list_id]);
    return map;
  }

  private async viewOf(id: string): Promise<AgentKeyView> {
    const row = await this.keyRepo.findOneByOrFail({ id });
    return toKeyView(row, (await this.ipListsByKey([id])).get(id));
  }

  /**
   * An extra key: named, with a mandatory expiry, shown once. Its plaintext is
   * not stored (only the hash), unlike the primary key.
   */
  async createKey(
    tenantId: string,
    agentName: string,
    input: { name?: unknown; expiresAt?: unknown },
  ): Promise<{ key: AgentKeyView; apiKey: string }> {
    const agent = await this.findAgent(tenantId, agentName);
    const name = parseKeyName(input.name);
    // `expiresAt: null` asks explicitly for a key that never expires.
    const expiresAt = input.expiresAt === null ? null : parseKeyExpiry(input.expiresAt);
    const count = await this.keyRepo.count({ where: { agent_id: agent.id, revoked_at: IsNull() } });
    if (count >= MAX_KEYS_PER_AGENT) {
      throw new ConflictException(
        `A harness can have at most ${MAX_KEYS_PER_AGENT} keys that are not revoked`,
      );
    }

    const rawKey = this.generateKey();
    const keyId = randomUUID();
    const inherited = await this.runWithKeyRepo(async (repo) => {
      const restriction = await this.readPrimaryIpRestriction(repo, agent.id);
      const row: Partial<AgentApiKey> = {
        id: keyId,
        key: encrypt(rawKey, getEncryptionSecret()),
        key_hash: hashKeyFast(rawKey),
        key_prefix: keyPrefix(rawKey),
        label: name,
        name,
        tenant_id: agent.tenant_id,
        agent_id: agent.id,
        is_active: true,
        is_primary: false,
        ip_restriction_enabled: restriction.enabled,
        expires_at: expiresAt ? toLocalSqlTimestamp(expiresAt) : null,
      };
      await repo.insert(row);
      await this.copyIpRestrictionLinks(repo, keyId, restriction.links);
      return restriction;
    });
    this.otlpAuthGuard.clearCache();
    if (inherited.enabled || inherited.links.length > 0) {
      clearIpRestrictionCache();
    }
    return { key: await this.viewOf(keyId), apiKey: rawKey };
  }

  /**
   * The full secret of one key, decrypted. Keys are stored encrypted (besides
   * the hash) so they can be shown again; extra keys created before that only
   * have the hash and return no secret. A revoked key returns none.
   */
  async getKeySecret(
    tenantId: string,
    agentName: string,
    keyId: string,
  ): Promise<{ keyPrefix: string; apiKey?: string }> {
    const key = await this.findKey(tenantId, agentName, keyId);
    if (!key.key || key.revoked_at) return { keyPrefix: key.key_prefix };
    try {
      return {
        keyPrefix: key.key_prefix,
        apiKey: decryptWithAny(key.key, getDecryptionSecrets()).plaintext,
      };
    } catch {
      return { keyPrefix: key.key_prefix };
    }
  }

  /**
   * Rotates one key: a new secret replaces the current one at once, keeping
   * the key's id, name, expiry, status and IP restriction. The primary key is
   * rotated through rotateKey (its secret stays recoverable).
   */
  async rotateOneKey(
    tenantId: string,
    agentName: string,
    keyId: string,
  ): Promise<{ key: AgentKeyView; apiKey: string }> {
    const key = await this.findKey(tenantId, agentName, keyId);
    if (key.revoked_at) throw new ConflictException('This key is revoked');
    if (key.is_primary) {
      const { apiKey } = await this.rotateKey(tenantId, agentName);
      const fresh = await this.keyRepo.findOneByOrFail({
        agent_id: key.agent_id,
        is_primary: true,
      });
      return { key: await this.viewOf(fresh.id), apiKey };
    }
    const rawKey = this.generateKey();
    await this.keyRepo.update(
      { id: key.id },
      {
        key: encrypt(rawKey, getEncryptionSecret()),
        key_hash: hashKeyFast(rawKey),
        key_prefix: keyPrefix(rawKey),
        last_used_at: null,
      },
    );
    this.otlpAuthGuard.clearCache();
    return { key: await this.viewOf(key.id), apiKey: rawKey };
  }

  /**
   * Renames, disables or re-enables a key, or changes an extra key's expiry
   * (`expiresAt: null` = never expires).
   * A revoked key cannot change; the primary key never expires.
   */
  async updateKey(
    tenantId: string,
    agentName: string,
    keyId: string,
    input: { name?: unknown; disabled?: unknown; expiresAt?: unknown },
  ): Promise<AgentKeyView> {
    const key = await this.findKey(tenantId, agentName, keyId);
    if (key.revoked_at) throw new ConflictException('This key is revoked');
    const patch: Partial<AgentApiKey> = {};
    if (input.name !== undefined) {
      patch.name = parseKeyName(input.name);
      patch.label = patch.name;
    }
    if (input.disabled !== undefined) {
      if (typeof input.disabled !== 'boolean') {
        throw new BadRequestException('disabled must be true or false');
      }
      patch.is_active = !input.disabled;
    }
    if (input.expiresAt !== undefined) {
      if (key.is_primary) throw new BadRequestException('The primary key never expires');
      // null clears the expiry: the key never expires (it is created with one).
      patch.expires_at =
        input.expiresAt === null ? null : toLocalSqlTimestamp(parseKeyExpiry(input.expiresAt));
    }
    if (Object.keys(patch).length > 0) {
      await this.keyRepo.update({ id: key.id }, patch);
      this.otlpAuthGuard.clearCache();
    }
    return this.viewOf(key.id);
  }

  /** Revokes an extra key for good. The primary key is rotated or disabled instead. */
  async revokeKey(tenantId: string, agentName: string, keyId: string): Promise<AgentKeyView> {
    const key = await this.findKey(tenantId, agentName, keyId);
    if (key.is_primary) {
      throw new ConflictException('The primary key cannot be revoked; rotate or disable it');
    }
    if (!key.revoked_at) {
      await this.keyRepo.update(
        { id: key.id },
        { is_active: false, revoked_at: toLocalSqlTimestamp(new Date()) },
      );
      this.otlpAuthGuard.clearCache();
    }
    return this.viewOf(key.id);
  }

  /** Ends a harness login (`client-login/`); any other key is left alone. */
  async revokeLoginKey(rawKey: string): Promise<void> {
    const candidates = await this.keyRepo.findBy({
      key_prefix: keyPrefix(rawKey),
      name: Like(`${LOGIN_KEY_PREFIX}%`),
      is_primary: false,
      revoked_at: IsNull(),
    });
    let key: AgentApiKey | undefined;
    for (const row of candidates) {
      if (await verifyKeyAsync(rawKey, row.key_hash)) {
        key = row;
        break;
      }
    }
    if (!key) return;
    await this.keyRepo.update(
      { id: key.id },
      { is_active: false, revoked_at: toLocalSqlTimestamp(new Date()) },
    );
    this.otlpAuthGuard.clearCache();
  }

  private async findAgent(tenantId: string, agentName: string): Promise<Agent> {
    const agent = await this.agentRepo
      .createQueryBuilder('a')
      .where('a.name = :agentName', { agentName })
      .andWhere('a.tenant_id = :tenantId', { tenantId })
      .andWhere('a.deleted_at IS NULL')
      .getOne();
    if (!agent) throw new NotFoundException('Agent not found or access denied');
    return agent;
  }

  private async findKey(tenantId: string, agentName: string, keyId: string): Promise<AgentApiKey> {
    const agent = await this.findAgent(tenantId, agentName);
    const key = await this.keyRepo.findOneBy({ id: keyId, agent_id: agent.id });
    if (!key) throw new NotFoundException('Key not found');
    return key;
  }
}

/** Name of the keys a harness login hands over. */
export const LOGIN_KEY_PREFIX = 'Login: ';
/** Keys a harness may hold at once, primary included (revoked ones do not count). */
export const MAX_KEYS_PER_AGENT = 50;
/** Longest lifetime an extra key may be given. */
export const MAX_KEY_LIFETIME_DAYS = 365;

export type AgentKeyStatus = 'active' | 'disabled' | 'expired' | 'revoked';

export interface AgentKeyView {
  id: string;
  name: string | null;
  keyPrefix: string;
  isPrimary: boolean;
  status: AgentKeyStatus;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
  /** The full key can be shown again (stored encrypted). */
  recoverable: boolean;
  /** Source-IP restriction: when enabled, accepted only from the linked IP prefix lists. */
  ipRestriction: { enabled: boolean; listIds: string[] };
}

function iso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function keyStatus(
  row: Pick<AgentApiKey, 'is_active' | 'revoked_at' | 'expires_at'>,
  now = Date.now(),
): AgentKeyStatus {
  if (row.revoked_at) return 'revoked';
  if (row.expires_at && new Date(row.expires_at).getTime() <= now) return 'expired';
  return row.is_active ? 'active' : 'disabled';
}

export function toKeyView(row: AgentApiKey, ipListIds: string[] = []): AgentKeyView {
  return {
    id: row.id,
    name: row.name ?? (row.is_primary ? 'Primary key' : row.label),
    keyPrefix: row.key_prefix,
    isPrimary: row.is_primary,
    status: keyStatus(row),
    expiresAt: iso(row.expires_at),
    lastUsedAt: iso(row.last_used_at),
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
    revokedAt: iso(row.revoked_at),
    recoverable: !!row.key && !row.revoked_at,
    ipRestriction: { enabled: !!row.ip_restriction_enabled, listIds: ipListIds },
  };
}

export function parseKeyName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) throw new BadRequestException('name is required');
  if (name.length > 100) throw new BadRequestException('name must be at most 100 characters');
  return name;
}

/** ISO date-time in the future, at most MAX_KEY_LIFETIME_DAYS ahead. */
export function parseKeyExpiry(raw: unknown, now = Date.now()): Date {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new BadRequestException('expiresAt is required (null for a key that never expires)');
  }
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) throw new BadRequestException('expiresAt is not a valid date');
  if (at.getTime() <= now + 60_000) {
    throw new BadRequestException('expiresAt must be in the future');
  }
  if (at.getTime() > now + MAX_KEY_LIFETIME_DAYS * 86_400_000 + 86_400_000) {
    throw new BadRequestException(`expiresAt must be at most ${MAX_KEY_LIFETIME_DAYS} days ahead`);
  }
  return at;
}
