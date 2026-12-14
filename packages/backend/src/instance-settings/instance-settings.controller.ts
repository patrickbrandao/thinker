import { BadRequestException, Body, Controller, Get, Patch, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TenantCtx, TenantContext } from '../common/decorators/tenant-context.decorator';
import { InstanceAdminOnly, MinRole } from '../common/decorators/roles.decorator';
import {
  INVALID_KEY_SETTING,
  InstanceSettingsService,
  UPSTREAM_RETRY_SETTING,
} from './instance-settings.service';
import {
  parseUpstreamRetryPolicy,
  upstreamRetryPolicyView,
  validateUpstreamRetrySettings,
} from '../routing/proxy/upstream-retry';
import {
  invalidKeyPolicyView,
  parseInvalidKeyPolicy,
  validateInvalidKeySettings,
} from './invalid-key-settings';
import { InvalidKeyLogService } from './invalid-key-log.service';

interface SettingBody {
  /** The override to store; null clears it (back to the environment). */
  settings?: Record<string, unknown> | null;
}

/**
 * Instance-wide gateway settings (#764, #769). Any member reads them (the
 * dashboard shows them read-only); only the instance administrator changes
 * them or reads the invalid-key request log, which has no tenant.
 */
@MinRole('viewer')
@Controller('api/v1/settings/instance')
export class InstanceSettingsController {
  constructor(
    private readonly settings: InstanceSettingsService,
    private readonly invalidKeyLog: InvalidKeyLogService,
    private readonly dataSource: DataSource,
  ) {}

  @Get()
  async get(@TenantCtx() ctx: TenantContext) {
    await this.settings.refresh();
    return this.view(ctx);
  }

  @Patch('upstream-retry')
  @InstanceAdminOnly()
  async setUpstreamRetry(@TenantCtx() ctx: TenantContext, @Body() body: SettingBody) {
    const raw = body?.settings ?? null;
    let value: object | null = null;
    if (raw !== null) {
      const parsed = validateUpstreamRetrySettings(raw);
      if (!parsed.ok) throw new BadRequestException(parsed.error);
      value = parsed.value;
    }
    await this.settings.save(UPSTREAM_RETRY_SETTING, value, ctx.userId ?? null);
    return this.view(ctx);
  }

  @Patch('invalid-key')
  @InstanceAdminOnly()
  async setInvalidKey(@TenantCtx() ctx: TenantContext, @Body() body: SettingBody) {
    const raw = body?.settings ?? null;
    let value: object | null = null;
    if (raw !== null) {
      const parsed = validateInvalidKeySettings(raw);
      if (!parsed.ok) throw new BadRequestException(parsed.error);
      value = parsed.value;
    }
    await this.settings.save(INVALID_KEY_SETTING, value, ctx.userId ?? null);
    return this.view(ctx);
  }

  /** Latest aggregated invalid-key rows, newest first. */
  @Get('invalid-key-requests')
  @InstanceAdminOnly()
  async invalidKeyRequests(@Query('limit') limitRaw?: string) {
    const limit = Math.min(Math.max(Number(limitRaw) || 100, 1), 500);
    await this.invalidKeyLog.flush();
    const rows = (await this.dataSource.query(
      `SELECT client_ip, key_kind, key_fingerprint, error_code, request_count,
              first_seen_at, last_seen_at, method, path, user_agent
       FROM invalid_key_requests
       ORDER BY last_seen_at DESC
       LIMIT $1`,
      [limit],
    )) as Array<Record<string, unknown>>;
    const [{ total }] = (await this.dataSource.query(
      `SELECT COALESCE(SUM(request_count), 0)::int AS total FROM invalid_key_requests`,
    )) as Array<{ total: number }>;
    return { rows, total_requests: total };
  }

  private view(ctx: TenantContext) {
    return {
      can_edit: ctx.isInstanceAdmin === true,
      upstream_retry: {
        effective: upstreamRetryPolicyView(this.settings.upstreamRetryPolicy()),
        defaults: upstreamRetryPolicyView(parseUpstreamRetryPolicy()),
        stored: this.settings.upstreamRetry(),
      },
      invalid_key: {
        effective: invalidKeyPolicyView(this.settings.invalidKeyPolicy()),
        defaults: invalidKeyPolicyView(parseInvalidKeyPolicy()),
        stored: this.settings.invalidKey(),
      },
    };
  }
}
