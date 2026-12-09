import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { InstanceSetting } from '../entities/instance-setting.entity';
import {
  parseUpstreamRetryPolicy,
  resolveUpstreamRetryPolicy,
  validateUpstreamRetrySettings,
  type UpstreamRetryPolicy,
  type UpstreamRetrySettings,
} from '../routing/proxy/upstream-retry';
import {
  parseInvalidKeyPolicy,
  resolveInvalidKeyPolicy,
  validateInvalidKeySettings,
  type InvalidKeyPolicy,
  type InvalidKeySettings,
} from './invalid-key-settings';

export const UPSTREAM_RETRY_SETTING = 'upstream_retry';
export const INVALID_KEY_SETTING = 'invalid_key';

/** How often a replica re-reads the table, so another replica's save lands. */
const REFRESH_MS = 30_000;

/**
 * Instance-wide settings (#764, #769), read on the proxy hot path from
 * memory. Loaded at boot, re-read every 30 s and right after a save; a read
 * failure keeps the last values. A stored value that no longer validates is
 * ignored (the env default applies).
 */
@Injectable()
export class InstanceSettingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(InstanceSettingsService.name);
  private values = new Map<string, unknown>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectRepository(InstanceSetting)
    private readonly repo: Repository<InstanceSetting>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), REFRESH_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async refresh(): Promise<void> {
    try {
      const rows = await this.repo.find();
      this.values = new Map(rows.map((r) => [r.key, r.value]));
    } catch (err) {
      this.logger.debug(`Instance settings not loaded: ${(err as Error).message}`);
    }
  }

  /** The stored same-route retry override, or null. */
  upstreamRetry(): UpstreamRetrySettings | null {
    const raw = this.values.get(UPSTREAM_RETRY_SETTING);
    if (raw === undefined || raw === null) return null;
    const parsed = validateUpstreamRetrySettings(raw);
    return parsed.ok ? parsed.value : null;
  }

  /** The stored invalid-key override, or null. */
  invalidKey(): InvalidKeySettings | null {
    const raw = this.values.get(INVALID_KEY_SETTING);
    if (raw === undefined || raw === null) return null;
    const parsed = validateInvalidKeySettings(raw);
    return parsed.ok ? parsed.value : null;
  }

  upstreamRetryPolicy(env: NodeJS.ProcessEnv = process.env): UpstreamRetryPolicy {
    return resolveUpstreamRetryPolicy(parseUpstreamRetryPolicy(env), this.upstreamRetry());
  }

  invalidKeyPolicy(env: NodeJS.ProcessEnv = process.env): InvalidKeyPolicy {
    return resolveInvalidKeyPolicy(parseInvalidKeyPolicy(env), this.invalidKey());
  }

  /** Store (object) or clear (null) one setting, then reload. */
  async save(key: string, value: object | null, userId: string | null): Promise<void> {
    if (value === null) {
      await this.repo.delete({ key });
    } else {
      await this.repo.upsert(
        { key, value, updated_by: userId, updated_at: new Date().toISOString() },
        ['key'],
      );
    }
    await this.refresh();
  }
}
